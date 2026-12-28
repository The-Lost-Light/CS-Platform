// @vitest-environment happy-dom

import { I18nProvider } from "@modules/i18n";
import { clearCommitDetailsCache } from "@modules/repository";
import { emptyModel, type PersonalWorkspace } from "@modules/workspace-model";
import { createAnalysisAnonymizer } from "@shared/analysisApi";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, assert, test, vi } from "vite-plus/test";

import { shouldAutoSyncRepo } from "../../../src/modules/workspace/hooks/useProjectWorkspace";
import {
  buildEvolutionArchitecture,
  projectEvolutionStage,
} from "../../../src/modules/workspace/model/architectureEvolution";
import {
  buildEvidence,
  collectCommitIdentities,
  commitTimeline,
  getInitialDiagramCandidateVersions,
  parseReport,
  restoreSavedReport,
  sampleRange,
  summarizeC4Baseline,
} from "../../../src/modules/workspace/model/commitAnalysis";
import { buildRadarGeometry } from "../../../src/modules/workspace/model/radarChart";
import {
  analyzeTimeline,
  loadTimelineBatch,
} from "../../../src/modules/workspace/services/commitAnalysis";
import { clearDesignVersionCache } from "../../../src/modules/workspace/services/workspaceApi";
import type { DesignHistoryTab } from "../../../src/modules/workspace/ui/DesignHistory";
import { ProjectWorkspace } from "../../../src/modules/workspace/ui/ProjectWorkspace";
import { sampleC4Nodes } from "../../fixtures/c4Model";
import { sampleProjects } from "../../fixtures/projects";
import { createRepoFixture } from "../../fixtures/repository";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const draft: PersonalWorkspace = {
  repoUrl: "owner/repo",
  designDoc: "Enrollment plan",
  model: {
    ...emptyModel(),
    nodes: sampleC4Nodes,
    relationships: [
      { id: "edge", source: "node-api", target: "node-db", label: "write", technology: "SQL" },
    ],
  },
};
const stage = {
  end: 2,
  title: "Storage",
  work: "Added enrollment",
  concepts: ["SQL Schema", "MySQL Trigger"],
};
const architectureGraph = {
  nodes: [
    {
      id: "node-root",
      parentId: null,
      kind: "system" as const,
      label: "node-root",
      technology: "",
      description: "Core enrollment system",
      status: "matched" as const,
      stage: 1,
    },
    {
      id: "node-api",
      parentId: "node-root",
      kind: "container" as const,
      label: "API Service",
      technology: "Node.js",
      description: "Updated with trigger handling",
      status: "modified" as const,
      stage: 1,
    },
    {
      id: "node-cache",
      parentId: null,
      kind: "container" as const,
      label: "Query Cache",
      technology: "Redis",
      description: "Added during optimization",
      status: "added" as const,
      stage: 2,
    },
  ],
  relationships: [
    {
      source: "node-root",
      target: "node-cache",
      label: "Reads cache",
      technology: "TCP",
      status: "added" as const,
      stage: 2,
    },
  ],
};
const report = {
  effort: "Incremental development effort",
  knowledge: "Applied relational modeling and triggers",
  dimensions: {
    agency: { score: 5, note: "Proactive schema refinement by [STUDENT_1]" },
    thinking: { score: 4, note: "Considered trigger edge cases" },
    problemSolving: { score: 4, note: "Iteratively debugged enrollment flow" },
    architecture: { score: 4, note: "Clear layered C4 separation" },
    knowledge: { score: 5, note: "Applied relational constraints and triggers" },
  },
  stages: [
    { end: 1, title: "Foundation", work: "Built initial services", concepts: ["SQL Schema"] },
    { ...stage, end: 2 },
  ],
  architectureGraph,
};
const previousReportWithoutGraph = {
  effort: report.effort,
  knowledge: report.knowledge,
  dimensions: report.dimensions,
  stages: report.stages,
};
const previousReportWithoutDimensions = {
  effort: report.effort,
  knowledge: report.knowledge,
  stages: report.stages,
  architectureGraph,
};
const legacyReport = {
  designDoc: "Old doc comparison",
  c4: "Old c4 comparison",
  stages: [
    {
      end: 2,
      title: "Storage",
      work: "Added enrollment",
      designDoc: "Old",
      c4: "Old",
    },
  ],
};
const fixture = createRepoFixture();
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  clearCommitDetailsCache();
  clearDesignVersionCache();
  vi.restoreAllMocks();
});

test("timeline sorts by commit instant, falls back to author time and deduplicates SHA", () => {
  const [one, two] = createRepoFixture().commits;
  one.commit.committer = { ...one.commit.committer, date: "2026-01-01T16:01:00Z" };
  two.commit.committer = { ...two.commit.committer, date: "invalid" };
  const sha256 = {
    ...one,
    sha: "d".repeat(64),
    commit: {
      ...one.commit,
      committer: { ...one.commit.committer, date: "2026-01-01T16:00:00Z" },
    },
  };
  const missing = {
    ...two,
    sha: "c".repeat(40),
    commit: { ...two.commit, author: two.commit.committer },
  };
  const invalidShas = ["../", "e".repeat(39), "e".repeat(41), "e".repeat(63), "e".repeat(65)].map(
    (sha) => ({ ...one, sha }),
  );
  const rows = commitTimeline([missing, two, sha256, one, two, ...invalidShas]);
  assert.deepEqual(
    rows.map((r) => r.sha),
    [two.sha, sha256.sha, one.sha, missing.sha],
  );
  assert.deepEqual(
    rows.map((r) => r.time),
    ["2026-01-01 08:00", "2026-01-02 00:00", "2026-01-02 00:01", ""],
  );
});

test("evidence includes assignment and repo files, limits long inputs, and anonymizes identities without corrupting course codes", () => {
  const rows = commitTimeline(fixture.commits);
  const identities = collectCommitIdentities(fixture.commits, {
    groupName: "第 16 組（貢獻模擬）",
    repoFullName: "owner/repo",
    repoOwner: "owner",
    people: [
      {
        displayName: "小安（模擬）",
        aliases: ["小安（模擬）", "b11902016@ntu.edu.tw"],
      },
    ],
  });
  const data = buildEvidence(
    rows,
    {
      ...draft,
      designDoc:
        "第 16 組的小安與 Test Author (tester) 在 https://github.com/owner/repo/pull/1 記錄 B11902016 與 0912-345-678。\nCo-authored-by: Alice <alice@school.edu.tw>\n" +
        "a".repeat(20000),
    },
    new Map(fixture.commits.map((commit) => [commit.sha, commit])),
    rows.length,
    {
      assignment: {
        title: "學生選課系統",
        content: "讓 D01 選修 C01，建立 STUDENT 資料表。",
      },
      repoFiles: ["HW4/homework.py", "第16組說明.md"],
      identities,
    },
  );
  assert.isTrue(data.shortened);
  assert.lengthOf(data.designDoc, 14001);
  assert.equal(data.assignment?.title, "學生選課系統");
  assert.include(data.assignment?.description, "D01");
  assert.include(data.assignment?.description, "C01");
  assert.include(data.assignment?.description, "STUDENT");
  assert.equal(data.repoFiles?.[0], "HW4/homework.py");
  assert.equal(data.repoFiles?.[1], "[GROUP]說明.md");
  assert.equal(data.commits[0].files?.[0].filename, "index.ts");
  assert.equal(data.c4.nodes[1].parentId, "node-root");
  assert.equal(data.c4.relationships[0].technology, "SQL");
  assert.notMatch(
    JSON.stringify(data),
    /"x":|patch|Test Author|example\.com|owner\/repo|avatar|tester|第\s*16\s*組|小安|alice@school\.edu\.tw|b11902016|B11902016|0912-345-678/,
  );
  const anonymizer = createAnalysisAnonymizer(identities);
  assert.equal(
    anonymizer.restore("由 [GROUP] 的 [STUDENT_1] 在 [REPO] 完成"),
    "由 第 16 組（貢獻模擬） 的 小安（模擬） 在 owner/repo 完成",
  );
  const initialModel = {
    ...emptyModel(),
    nodes: [
      { ...sampleC4Nodes[0], label: "Renamed Root" },
      {
        ...sampleC4Nodes[1],
        id: "node-old",
        label: "小安的舊模組",
        description: "Legacy contact xiaoan@school.edu.tw",
      },
    ],
    relationships: [],
  };
  const twoSessions = [
    { firstVersion: 1, version: 1, count: 1, startedAt: 1000, endedAt: 1000 },
    { firstVersion: 2, version: 3, count: 2, startedAt: 2000, endedAt: 3000 },
  ];
  assert.deepEqual(getInitialDiagramCandidateVersions([]), []);
  assert.deepEqual(
    getInitialDiagramCandidateVersions([
      { firstVersion: 1, version: 1, count: 1, startedAt: 1000, endedAt: 1000 },
    ]),
    [],
  );
  assert.deepEqual(
    getInitialDiagramCandidateVersions([
      { firstVersion: 1, version: 4, count: 4, startedAt: 1000, endedAt: 4000 },
    ]),
    [1],
  );
  assert.deepEqual(getInitialDiagramCandidateVersions(twoSessions), [1]);

  const initialSnapshot = {
    version: 1,
    editedAt: Date.UTC(2026, 0, 1, 0, 0),
    model: initialModel,
  };
  const layoutOnlyModel = {
    ...draft.model,
    nodes: draft.model.nodes.map((node, index) =>
      index === 0 ? { ...node, x: node.x + 50 } : node,
    ),
  };
  assert.isFalse(
    summarizeC4Baseline({ version: 1, editedAt: 1000, model: layoutOnlyModel }, draft.model)
      .hasDistinctInitial,
  );
  const summary = summarizeC4Baseline(initialSnapshot, draft.model);
  assert.isTrue(summary.hasDistinctInitial);
  assert.equal(summary.initialVersion, 1);
  assert.equal(summary.initialNodes, 2);
  assert.equal(summary.currentNodes, draft.model.nodes.length);
  assert.isAbove(summary.added, 0);
  assert.isAbove(summary.modified, 0);
  assert.equal(summary.removed, 1);

  const c4Evidence = buildEvidence(rows, draft, new Map(), rows.length, {
    identities: {
      people: [{ displayName: "小安（模擬）", aliases: ["小安（模擬）", "xiaoan@school.edu.tw"] }],
    },
    c4History: {
      initialSnapshot,
      diagramSessions: twoSessions,
    },
  });
  const evolution = (c4Evidence as { c4Evolution?: Record<string, unknown> }).c4Evolution as {
    hasDistinctInitial: boolean;
    changes: { addedNodes: string[]; removedNodes: string[]; modifiedNodes: string[] };
  };
  assert.isTrue(evolution.hasDistinctInitial);
  assert.isAbove(evolution.changes.addedNodes.length, 0);
  assert.equal(evolution.changes.removedNodes.length, 1);
  assert.isAbove(evolution.changes.modifiedNodes.length, 0);
  assert.notMatch(JSON.stringify(c4Evidence), /小安|xiaoan@school\.edu\.tw/);
});

test("sampled stage boundaries cover all real commits and reject invented or incomplete ranges", () => {
  const rows = Array.from({ length: 300 }, (_, i) => ({
    ...commitTimeline(fixture.commits)[0],
    sha: String(i),
  }));
  const samples = sampleRange(rows, 120);
  assert.equal(samples[0], rows[0]);
  assert.equal(samples.at(-1), rows.at(-1));
  const parse = (ends: number[]) =>
    parseReport(
      JSON.stringify({
        ...report,
        stages: ends.map((end) => ({ ...stage, end })),
        architectureGraph: {
          ...architectureGraph,
          nodes: architectureGraph.nodes.map((node) => ({
            ...node,
            stage: Math.min(node.stage ?? 1, ends.length),
          })),
          relationships: architectureGraph.relationships.map((rel) => ({
            ...rel,
            stage: Math.min(rel.stage ?? 1, ends.length),
          })),
        },
      }),
      rows,
      samples,
    );
  assert.deepEqual(
    parse([36, 120]).stages.flatMap((s) => s.entries),
    rows,
  );
  for (const ends of [[0], [1], [121], [20, 20, 120], [20, 3, 120], [1.2, 120]]) {
    assert.throws(() => parse(ends), "format");
  }
  assert.throws(
    () =>
      parseReport(
        JSON.stringify({ ...report, stages: [{ ...stage, end: 120, concepts: "SQL" }] }),
        rows,
        samples,
      ),
    "format",
  );
  assert.throws(() => parseReport("not JSON", rows, samples), "format");
});

test("legacy comparison-only reports are rejected and anonymization scrubs before clipping", () => {
  const rows = commitTimeline(fixture.commits);
  assert.throws(() => parseReport(JSON.stringify(legacyReport), rows, rows), "format");
  assert.isNull(
    restoreSavedReport(
      {
        workspaceRevision: "rev-1",
        repo: "owner/repo",
        branch: "main",
        headSha: fixture.commits[0].sha,
        commitCount: rows.length,
        fileCount: 0,
        shortened: false,
        model: "old-model",
        content: JSON.stringify(legacyReport),
        analyzedAt: 1,
      },
      rows,
    ),
  );
  assert.isNull(
    restoreSavedReport(
      {
        workspaceRevision: "rev-1",
        repo: "owner/repo",
        branch: "main",
        headSha: fixture.commits[0].sha,
        commitCount: rows.length,
        fileCount: 0,
        shortened: false,
        model: "old-model",
        content: JSON.stringify(previousReportWithoutGraph),
        analyzedAt: 1,
      },
      rows,
    ),
  );
  assert.isNull(
    restoreSavedReport(
      {
        workspaceRevision: "rev-1",
        repo: "owner/repo",
        branch: "main",
        headSha: fixture.commits[0].sha,
        commitCount: rows.length,
        fileCount: 0,
        shortened: false,
        model: "old-model",
        content: JSON.stringify(previousReportWithoutDimensions),
        analyzedAt: 1,
      },
      rows,
    ),
  );
  const geometry = buildRadarGeometry(report.dimensions);
  assert.equal(geometry.rings.length, 5);
  assert.equal(geometry.vertices.length, 5);
  assert.equal(geometry.vertices[0].point.x, geometry.cx);
  assert.isBelow(geometry.vertices[0].point.y, geometry.cy);
  assert.deepEqual(geometry.vertices[0].point, geometry.vertices[0].axisEnd);
  const distFromCenter = (point: { x: number; y: number }) =>
    Math.hypot(point.x - geometry.cx, point.y - geometry.cy);
  assert.isBelow(
    distFromCenter(geometry.vertices[1].point),
    distFromCenter(geometry.vertices[1].axisEnd),
  );
  assert.equal(geometry.dataPolygonPoints.split(" ").length, 5);
  const boundaryDoc = "x".repeat(13990) + " " + "b11902016@ntu.edu.tw" + " end";
  const data = buildEvidence(rows, { ...draft, designDoc: boundaryDoc }, new Map(), rows.length);
  assert.notMatch(data.designDoc, /b11902016|ntu\.edu/);
  assert.include(data.designDoc, "[EMAIL]");
  assert.isTrue(data.shortened);

  const baselineForEvo = {
    ...emptyModel(),
    nodes: [
      sampleC4Nodes[0],
      {
        ...sampleC4Nodes[1],
        id: "node-unbuilt",
        parentId: null,
        label: "Legacy Portal",
        x: 500,
        y: 0,
      },
      sampleC4Nodes[3],
    ],
    relationships: [],
  };
  const evo = buildEvolutionArchitecture(baselineForEvo, architectureGraph, 2);
  const rootEvo = evo.nodes.find((item) => item.node.id === "node-root")!;
  const cacheEvo = evo.nodes.find((item) => item.node.id === "node-cache")!;
  const unbuiltEvo = evo.nodes.find((item) => item.node.id === "node-unbuilt")!;
  assert.equal(rootEvo.node.x, 0);
  assert.equal(rootEvo.node.y, 0);
  assert.equal(cacheEvo.status, "added");
  assert.isTrue(cacheEvo.node.y > 0 || cacheEvo.node.x !== 0);
  assert.equal(unbuiltEvo.status, "unimplemented");

  const stage1View = projectEvolutionStage(evo, 1, {
    showBaseline: true,
    formatStageBadge: (s) => `Stage ${s}`,
    pendingLabel: "Initial blueprint",
  });
  assert.isFalse(stage1View.model.nodes.some((n) => n.id === "node-cache"));
  assert.isTrue(stage1View.highlights.ghostNodeIds?.has("node-unbuilt"));
  assert.equal(stage1View.highlights.subtrees?.get("node-root")?.modified, 1);

  const stage2View = projectEvolutionStage(evo, 2, {
    showBaseline: true,
    formatStageBadge: (s) => `Stage ${s}`,
    pendingLabel: "Initial blueprint",
  });
  assert.isTrue(stage2View.model.nodes.some((n) => n.id === "node-cache"));
  assert.equal(stage2View.highlights.nodes.get("node-cache")?.kind, "added");
  assert.equal(stage2View.highlights.nodes.get("node-unbuilt")?.kind, "removed");
});

test("timeline sync is deferred, paginates by immutable head and resumes after three pages", async () => {
  assert.isTrue(shouldAutoSyncRepo("design", true, draft.repoUrl, false, "dashboard"));
  assert.isFalse(shouldAutoSyncRepo("design", true, draft.repoUrl, false, "readme"));
  assert.isFalse(shouldAutoSyncRepo("design", false, draft.repoUrl, false, "dashboard"));
  assert.isFalse(shouldAutoSyncRepo("design", true, draft.repoUrl, true, "dashboard"));
  const head = fixture.commits[0].sha;
  const sha256Head = "d".repeat(64);
  let expectedHead = head;
  const pages: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const query = new URL(url instanceof Request ? url.url : url, "https://course.example")
      .searchParams;
    assert.equal(query.get("branch"), expectedHead);
    assert.equal(query.get("scope"), "timeline");
    pages.push(query.get("page")!);
    return Response.json({
      commits: fixture.commits,
      hasMore: expectedHead === head && pages.length < 4,
    });
  });
  const signal = new AbortController().signal;
  const first = await loadTimelineBatch(draft.repoUrl, head, 1, signal);
  assert.equal(first.next, 4);
  assert.isNull((await loadTimelineBatch(draft.repoUrl, head, first.next!, signal)).next);
  assert.deepEqual(pages, ["1", "2", "3", "4"]);
  expectedHead = sha256Head;
  pages.length = 0;
  assert.isNull((await loadTimelineBatch(draft.repoUrl, sha256Head, 1, signal)).next);
  assert.deepEqual(pages, ["1"]);
});

test("platform analysis tolerates missing file details and sends both design references without keys", async () => {
  const outgoing = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url) =>
      typeof url === "string" && url.includes("github")
        ? new Response(null, { status: 429 })
        : Response.json({ content: JSON.stringify(report) }),
    );
  const result = await analyzeTimeline(
    draft.repoUrl,
    commitTimeline(fixture.commits),
    draft,
    { origin: "https://ai.example", model: "server" },
    "en",
    new AbortController().signal,
  );
  assert.equal(result.fileCount, 0);
  assert.equal(result.effort, report.effort);
  assert.equal(result.knowledge, report.knowledge);
  const [url, init] = outgoing.mock.calls.at(-1)!;
  assert.equal(url, "/api/admin/analysis");
  assert.isFalse(new Headers(init?.headers).has("authorization"));
  assert.ok(typeof init?.body === "string");
  const { evidence } = JSON.parse(init.body);
  assert.equal(evidence.designDoc, draft.designDoc);
  assert.equal(evidence.c4.nodes.length, draft.model.nodes.length);
});

function button(label: string) {
  const element = [...document.querySelectorAll("button")].find(
    (item) => item.textContent === label,
  );
  assert.ok(element, label + " " + document.querySelector("#design-history-panel")?.textContent);
  return element;
}

async function renderWorkspace(
  readOnly: boolean,
  subject: string,
  revision = "v1",
  keySuffix = "",
  showHistory = readOnly,
  historyTab: DesignHistoryTab = "dashboard",
) {
  root ??= createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => {
    root!.render(
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          key={subject + ":" + revision + ":" + keySuffix}
          project={{ ...sampleProjects[1], dueDate: "2026-01-01 07:59" }}
          snapshot={{ accountId: subject, updatedAt: 1, revision, draft }}
          groupName={readOnly ? "Alice Student" : undefined}
          subjectEmail={readOnly ? "alice@school.edu.tw" : undefined}
          initialActiveTab="design"
          initialShowHistory={showHistory}
          initialHistoryTab={historyTab}
          readOnly={readOnly}
        />
      </I18nProvider>,
    );
  });
  if (readOnly && showHistory)
    await act(async () => {
      await vi.dynamicImportSettled();
    });
}

function isAnalysisUrl(url: string | URL | Request) {
  return (
    new URL(url instanceof Request ? url.url : url, "https://course.example").pathname ===
    "/api/admin/analysis"
  );
}

function isDesignHistoryUrl(url: string | URL | Request) {
  return new URL(
    url instanceof Request ? url.url : url,
    "https://course.example",
  ).pathname.endsWith("/design-history");
}

test("teacher timeline works without AI and sends reviews only to the configured platform API", async () => {
  const provider = { origin: "https://model.example", model: "my-model" };
  let configured = false;
  const initialSnapshotModel = {
    ...emptyModel(),
    nodes: [
      sampleC4Nodes[0],
      {
        ...sampleC4Nodes[1],
        id: "node-unbuilt",
        parentId: null,
        label: "Legacy Portal",
        x: 500,
        y: 0,
      },
      sampleC4Nodes[3],
    ],
  };
  const transport = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (isDesignHistoryUrl(url)) {
      const parsedUrl = new URL(url instanceof Request ? url.url : url, "https://course.example");
      if (!configured) return Response.json({ sessions: [], next: null });
      const versionParam = parsedUrl.searchParams.get("version");
      if (versionParam === "1") {
        return Response.json({
          version: 1,
          editedAt: Date.UTC(2026, 0, 1, 0, 0),
          designDoc: "",
          model: initialSnapshotModel,
        });
      }
      if (versionParam === "2") {
        return Response.json({
          version: 2,
          editedAt: Date.UTC(2026, 0, 1, 1, 0),
          designDoc: draft.designDoc,
          model: draft.model,
        });
      }
      return Response.json({
        sessions: [
          {
            editingSession: "s1",
            startedAt: Date.UTC(2026, 0, 1, 0, 0),
            endedAt: Date.UTC(2026, 0, 1, 0, 0),
            readme: null,
            diagram: {
              firstVersion: 1,
              version: 1,
              count: 1,
              startedAt: Date.UTC(2026, 0, 1, 0, 0),
              endedAt: Date.UTC(2026, 0, 1, 0, 0),
            },
          },
          {
            editingSession: "s2",
            startedAt: Date.UTC(2026, 0, 1, 1, 0),
            endedAt: Date.UTC(2026, 0, 1, 1, 0),
            readme: null,
            diagram: {
              firstVersion: 2,
              version: 2,
              count: 1,
              startedAt: Date.UTC(2026, 0, 1, 1, 0),
              endedAt: Date.UTC(2026, 0, 1, 1, 0),
            },
          },
        ],
        next: null,
      });
    }
    if (isAnalysisUrl(url)) {
      if (init?.method !== "POST") return Response.json({ provider: configured ? provider : null });
      return Response.json({
        content: JSON.stringify({
          ...report,
          effort: "Work by [STUDENT_1] on [REPO] <img src=x>",
        }),
      });
    }
    const sha = new URL(
      url instanceof Request ? url.url : url,
      "https://course.example",
    ).searchParams.get("commit");
    return Response.json(sha ? fixture.commits.find((entry) => entry.sha === sha) : fixture);
  });
  await renderWorkspace(false, "self", "v1", "", true, "dashboard");
  assert.isNull(document.querySelector("#workspace-tab-analysis"));
  assert.isNull(document.querySelector("#design-tab-analysis"));
  assert.isNull(document.querySelector("#design-history-panel"));

  await renderWorkspace(true, "student", "v1", "", false, "dashboard");
  assert.isNull(document.querySelector("#workspace-tab-analysis"));
  assert.equal(transport.mock.calls.length, 0);
  await act(async () => button("Open design history").click());
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  assert.equal(
    document.querySelector("#design-tab-dashboard")?.getAttribute("aria-selected"),
    "true",
  );
  assert.isNull(document.querySelector("#design-tab-analysis"));
  assert.isTrue(button("Start AI analysis").disabled);
  const initialPanel = document.querySelector("#design-history-panel")!;
  assert.include(
    initialPanel.textContent,
    "No design history has been recorded for this student yet.",
  );
  assert.include(initialPanel.textContent, "AI_API_URL");
  assert.include(initialPanel.textContent, "2 Commits");
  assert.isNull(initialPanel.querySelector("input"));
  assert.isNull(initialPanel.querySelector("ol"));
  assert.notInclude(initialPanel.textContent, "After deadline");
  assert.notInclude(initialPanel.textContent, "Test Author");
  assert.isNull(initialPanel.querySelector("a[href*='github.com/owner/repo/commit/']"));

  configured = true;
  await renderWorkspace(true, "next");
  assert.include(document.body.textContent, provider.origin);
  assert.isFalse(transport.mock.calls.some(([, init]) => init?.method === "POST"));
  assert.isNull(document.querySelector("#design-history-panel ol"));
  await act(async () => button("Start AI analysis").click());
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  assert.isTrue(
    transport.mock.calls.every(([url]) => typeof url === "string" && url.startsWith("/api/")),
  );
  const outbound = transport.mock.calls.find(([, init]) => init?.method === "POST")!;
  assert.equal(outbound[0], "/api/admin/analysis");
  assert.isFalse(new Headers(outbound[1]?.headers).has("authorization"));
  assert.ok(typeof outbound[1]?.body === "string");
  const posted = JSON.parse(outbound[1].body);
  assert.equal(posted.model, provider.model);
  assert.equal(posted.evidence.assignment.title, sampleProjects[1].title);
  assert.deepEqual(posted.evidence.repoFiles, ["index.ts"]);
  assert.isTrue(posted.evidence.c4Evolution.hasDistinctInitial);
  assert.equal(posted.evidence.c4Evolution.initial.version, 1);
  assert.notMatch(
    JSON.stringify(posted.evidence),
    /apiKey|endpoint|test@example\.com|alice@school\.edu\.tw|Alice Student|Test Author|tester|owner\/repo|patch/,
  );
  assert.notMatch(outbound[1].body, /apiKey|endpoint|patch/);
  const panel = document.querySelector("#design-history-panel")!;
  assert.include(panel.textContent, report.knowledge);
  assert.include(panel.textContent, "Architecture & initial C4 comparison");
  assert.include(panel.textContent, "Initial v1 (3 nodes · 0 links) → Current (7 nodes · 1 links)");
  assert.include(panel.textContent, "Work by Alice Student on owner/repo <img src=x>");
  const radarPanel = panel.querySelector("#analysis-learning-radar")!;
  assert.ok(radarPanel);
  assert.ok(radarPanel.querySelector("svg[data-radar-chart='true']"));
  assert.ok(radarPanel.querySelector("polygon[data-radar-polygon='true']"));
  assert.equal(radarPanel.querySelectorAll("[data-radar-dimension]").length, 5);
  assert.include(radarPanel.textContent, "Agency & initiative");
  assert.include(radarPanel.textContent, "Depth of thinking");
  assert.include(radarPanel.textContent, "Problem-solving & iteration");
  assert.include(radarPanel.textContent, "Architecture & design");
  assert.include(radarPanel.textContent, "Knowledge application");
  assert.include(radarPanel.textContent, "5 / 5");
  assert.include(radarPanel.textContent, "4 / 5");
  assert.include(radarPanel.textContent, "Proactive schema refinement by Alice Student");
  const agencyCard = radarPanel.querySelector<HTMLElement>("[data-radar-dimension='agency']")!;
  await act(async () => agencyCard.focus());
  assert.equal(agencyCard.getAttribute("data-active"), "true");
  assert.equal(
    radarPanel.querySelector("[data-radar-axis='agency']")?.getAttribute("data-active"),
    "true",
  );
  assert.include(panel.textContent, "SQL Schema");
  assert.include(panel.textContent, "MySQL Trigger");
  assert.include(panel.textContent, "Includes commits after the deadline");
  assert.include(panel.querySelector("li > div.flex")?.textContent, "Test Author");
  assert.isNull(panel.querySelector("img"));
  assert.equal(
    panel.querySelectorAll("details a[href*='github.com/owner/repo/commit/']").length,
    2,
  );

  const canvas = panel.querySelector("#analysis-architecture-canvas")!;
  assert.ok(canvas);
  assert.include(canvas.textContent, "Query Cache");
  assert.include(canvas.textContent, "Legacy Portal");
  assert.equal(
    canvas.querySelector("[data-change='added']")?.getAttribute("aria-label"),
    "Query Cache",
  );
  assert.equal(
    canvas.querySelector("[data-change='removed']")?.getAttribute("aria-label"),
    "Legacy Portal",
  );

  const stage1Button = [...panel.querySelectorAll("button")].find(
    (item) => item.getAttribute("aria-label") === "Stage 1",
  )!;
  await act(async () => stage1Button.click());
  const canvasStage1 = panel.querySelector("#analysis-architecture-canvas")!;
  assert.notInclude(canvasStage1.textContent, "Query Cache");
  assert.equal(
    canvasStage1.querySelector("[data-ghost='true']")?.getAttribute("aria-label"),
    "Legacy Portal",
  );

  const stage2Button = [...panel.querySelectorAll("button")].find(
    (item) => item.getAttribute("aria-label") === "Stage 2",
  )!;
  await act(async () => stage2Button.click());
  assert.include(panel.querySelector("#analysis-architecture-canvas")!.textContent, "Query Cache");

  const overlayToggle = button("Initial C4 overlay");
  await act(async () => overlayToggle.click());
  assert.notInclude(
    panel.querySelector("#analysis-architecture-canvas")!.textContent,
    "Legacy Portal",
  );

  clearCommitDetailsCache();
  const commitTrigger = panel.querySelector<HTMLButtonElement>("[data-commit-diff-trigger]")!;
  assert.ok(commitTrigger);
  await act(async () => commitTrigger.click());
  const diffDialog = panel.querySelector("dialog")!;
  assert.ok(diffDialog);
  assert.include(diffDialog.textContent, "Update test files");
  assert.include(diffDialog.textContent, "Test Author");
  assert.include(diffDialog.textContent, "+2");
  assert.include(diffDialog.textContent, "-2");
  assert.include(diffDialog.textContent, "index.ts");
  assert.include(diffDialog.textContent, "utils.ts");
  assert.include(diffDialog.textContent, "-old");
  assert.include(diffDialog.textContent, "+new");
  assert.include(diffDialog.textContent, "View on GitHub");
  assert.ok(diffDialog.querySelector('[data-diff-mode="unified"]'));
  assert.equal(diffDialog.querySelectorAll("details[open]").length, 2);

  const splitButton = [...diffDialog.querySelectorAll("button")].find(
    (item) => item.textContent === "Split",
  )!;
  assert.ok(splitButton);
  await act(async () => splitButton.click());
  assert.ok(diffDialog.querySelector('[data-diff-mode="split"]'));
  assert.ok(diffDialog.querySelector("table"));

  const closeDiffButton = diffDialog.querySelector<HTMLButtonElement>(
    'button[aria-label="Close"]',
  )!;
  assert.ok(closeDiffButton);
  await act(async () => closeDiffButton.click());
  assert.isNull(panel.querySelector("dialog"));

  const archHeading = [...panel.querySelectorAll("h3")].find(
    (heading) => heading.textContent === "Architecture & initial C4 comparison",
  )!;
  const viewDiffButton = [...archHeading.parentElement!.querySelectorAll("button")].find(
    (item) => item.textContent === "Compare versions",
  )!;
  await act(async () => viewDiffButton.click());
  assert.equal(
    document.querySelector("#design-tab-diagram")?.getAttribute("aria-selected"),
    "true",
  );
});

test("switching submissions aborts an in-flight review and discards the previous report", async () => {
  let pending: AbortSignal | undefined;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (isDesignHistoryUrl(url)) return Response.json({ sessions: [], next: null });
    if (isAnalysisUrl(url)) {
      if (init?.method === "POST") {
        pending = init.signal!;
        return new Promise<Response>((_, reject) =>
          pending!.addEventListener("abort", () => reject(new Error("aborted"))),
        );
      }
      return Response.json({ provider: { origin: "https://platform.example", model: "m" } });
    }
    return Response.json(fixture);
  });
  await renderWorkspace(true, "first");
  await act(async () => button("Start AI analysis").click());
  assert.ok(pending);
  await renderWorkspace(true, "next");
  assert.isTrue(pending.aborted);
  assert.isFalse(button("Start AI analysis").disabled);
});

test("saved analysis renders without calling AI when unchanged and invalidates on new commits or workspace edits", async () => {
  const provider = { origin: "https://platform.example", model: "saved-model" };
  const analyzedAt = Date.UTC(2026, 0, 2, 0, 30);
  const saved = {
    workspaceRevision: "rev-1",
    repo: "owner/repo",
    branch: "main",
    headSha: fixture.commits[0].sha,
    commitCount: fixture.commits.length,
    fileCount: 2,
    shortened: false,
    model: provider.model,
    content: JSON.stringify(report),
    analyzedAt,
  };
  const updatedReport = { ...report, effort: "Freshly re-analyzed learning journey" };
  let repoData = fixture;
  let currentSaved = saved;
  const transport = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (isDesignHistoryUrl(url)) return Response.json({ sessions: [], next: null });
    if (isAnalysisUrl(url)) {
      if (init?.method === "POST") {
        return Response.json({
          content: JSON.stringify(updatedReport),
          analyzedAt: analyzedAt + 60_000,
        });
      }
      return Response.json({ provider, analyses: [currentSaved] });
    }
    const sha = new URL(
      url instanceof Request ? url.url : url,
      "https://course.example",
    ).searchParams.get("commit");
    return Response.json(sha ? repoData.commits.find((entry) => entry.sha === sha) : repoData);
  });

  await renderWorkspace(true, "student", "rev-1");
  assert.isFalse(transport.mock.calls.some(([, init]) => init?.method === "POST"));
  const panel = document.querySelector("#design-history-panel")!;
  assert.include(panel.textContent, report.effort);
  assert.include(panel.textContent, "Saved 2026-01-02 08:30.");
  assert.ok(button("Analyze again"));

  await act(async () => button("Analyze again").click());
  const postCall = transport.mock.calls.find(([, init]) => init?.method === "POST")!;
  assert.ok(typeof postCall[1]?.body === "string");
  const body = JSON.parse(postCall[1].body);
  assert.deepEqual(body.target, {
    projectId: sampleProjects[1].id,
    subjectId: "student",
    workspaceRevision: "rev-1",
    repo: "owner/repo",
    branch: "main",
    headSha: fixture.commits[0].sha,
    commitCount: 2,
    fileCount: 2,
    shortened: false,
  });
  assert.include(panel.textContent, updatedReport.effort);

  await renderWorkspace(true, "student", "rev-2");
  assert.ok(button("Start AI analysis"));
  const invalidatedByRev = document.querySelector("#design-history-panel")!;
  assert.notInclude(invalidatedByRev.textContent, report.effort);
  assert.isNull(invalidatedByRev.querySelector("ol"));

  const movedFixture = createRepoFixture();
  movedFixture.commits[0] = { ...movedFixture.commits[0], sha: "d".repeat(64) };
  repoData = movedFixture;
  await renderWorkspace(true, "student", "rev-1", "moved");
  assert.ok(button("Start AI analysis"));
  const invalidatedByHead = document.querySelector("#design-history-panel")!;
  assert.notInclude(invalidatedByHead.textContent, report.effort);
  assert.isNull(invalidatedByHead.querySelector("ol"));

  repoData = fixture;
  currentSaved = { ...saved, content: JSON.stringify(legacyReport) };
  await renderWorkspace(true, "student", "rev-1", "legacy");
  assert.ok(button("Start AI analysis"));
  assert.notInclude(document.querySelector("#design-history-panel")!.textContent, "Old doc");
});
