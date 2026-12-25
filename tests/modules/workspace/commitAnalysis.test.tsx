// @vitest-environment happy-dom

import { I18nProvider } from "@modules/i18n";
import { clearCommitDetailsCache } from "@modules/repository";
import { emptyModel, type PersonalWorkspace } from "@modules/workspace-model";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, assert, test, vi } from "vite-plus/test";

import { shouldAutoSyncRepo } from "../../../src/modules/workspace/hooks/useProjectWorkspace";
import {
  buildEvidence,
  commitTimeline,
  parseReport,
  sampleRange,
} from "../../../src/modules/workspace/model/commitAnalysis";
import {
  analyzeTimeline,
  loadTimelineBatch,
} from "../../../src/modules/workspace/services/commitAnalysis";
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
  designDoc: "Matches enrollment",
  c4: "Check database",
};
const report = { designDoc: "Plan comparison", c4: "Structure comparison", stages: [stage] };
const fixture = createRepoFixture();
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  clearCommitDetailsCache();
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

test("evidence limits long inputs and excludes identities, repository URLs, canvas layout and patches", () => {
  const rows = commitTimeline(fixture.commits);
  const data = buildEvidence(
    rows,
    { ...draft, designDoc: "a".repeat(20000) },
    new Map(fixture.commits.map((commit) => [commit.sha, commit])),
    rows.length,
  );
  assert.isTrue(data.shortened);
  assert.lengthOf(data.designDoc, 14001);
  assert.equal(data.commits[0].files?.[0].filename, "index.ts");
  assert.equal(data.c4.nodes[1].parentId, "node-root");
  assert.equal(data.c4.relationships[0].technology, "SQL");
  assert.notMatch(
    JSON.stringify(data),
    /"x":|patch|Test Author|example.com|owner\/repo|avatar|tester/,
  );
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
      }),
      rows,
      samples,
      draft,
    );
  assert.deepEqual(
    parse([36, 120]).stages.flatMap((s) => s.entries),
    rows,
  );
  for (const ends of [[0], [1], [121], [20, 20, 120], [20, 3, 120], [1.2, 120]]) {
    assert.throws(() => parse(ends), "format");
  }
  assert.throws(() => parseReport("not JSON", rows, samples, draft), "format");
});

test("absent design references suppress fabricated comparisons while keeping the stage summary", () => {
  const rows = commitTimeline(fixture.commits);
  const result = parseReport(JSON.stringify(report), rows, rows, {
    ...draft,
    designDoc: " ",
    model: emptyModel(),
  });
  assert.equal(result.designDoc, "");
  assert.equal(result.stages[0].c4, "");
  assert.equal(result.stages[0].work, stage.work);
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
  assert.equal(result.designDoc, report.designDoc);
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
  const transport = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (isDesignHistoryUrl(url)) return Response.json({ sessions: [], next: null });
    if (isAnalysisUrl(url)) {
      if (init?.method !== "POST") return Response.json({ provider: configured ? provider : null });
      return Response.json({ content: JSON.stringify({ ...report, designDoc: "<img src=x>" }) });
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
  assert.isTrue(
    transport.mock.calls.every(([url]) => typeof url === "string" && url.startsWith("/api/")),
  );
  const outbound = transport.mock.calls.find(([, init]) => init?.method === "POST")!;
  assert.equal(outbound[0], "/api/admin/analysis");
  assert.isFalse(new Headers(outbound[1]?.headers).has("authorization"));
  assert.ok(typeof outbound[1]?.body === "string");
  assert.notMatch(outbound[1].body, /apiKey|endpoint|test@example.com|patch/);
  assert.equal(JSON.parse(outbound[1].body).model, provider.model);
  const panel = document.querySelector("#design-history-panel")!;
  assert.include(panel.textContent, report.c4);
  assert.include(panel.textContent, "Includes commits after the deadline");
  assert.include(panel.querySelector("li > div.flex")?.textContent, "Test Author");
  assert.include(panel.textContent, "<img src=x>");
  assert.isNull(panel.querySelector("img"));
  assert.equal(
    panel.querySelectorAll("details a[href*='github.com/owner/repo/commit/']").length,
    2,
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
  const updatedReport = { ...report, designDoc: "Freshly re-analyzed comparison" };
  let repoData = fixture;
  const transport = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (isDesignHistoryUrl(url)) return Response.json({ sessions: [], next: null });
    if (isAnalysisUrl(url)) {
      if (init?.method === "POST") {
        return Response.json({
          content: JSON.stringify(updatedReport),
          analyzedAt: analyzedAt + 60_000,
        });
      }
      return Response.json({ provider, analyses: [saved] });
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
  assert.include(panel.textContent, report.designDoc);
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
  assert.include(panel.textContent, updatedReport.designDoc);

  await renderWorkspace(true, "student", "rev-2");
  assert.ok(button("Start AI analysis"));
  const invalidatedByRev = document.querySelector("#design-history-panel")!;
  assert.notInclude(invalidatedByRev.textContent, report.designDoc);
  assert.isNull(invalidatedByRev.querySelector("ol"));

  const movedFixture = createRepoFixture();
  movedFixture.commits[0] = { ...movedFixture.commits[0], sha: "d".repeat(64) };
  repoData = movedFixture;
  await renderWorkspace(true, "student", "rev-1", "moved");
  assert.ok(button("Start AI analysis"));
  const invalidatedByHead = document.querySelector("#design-history-panel")!;
  assert.notInclude(invalidatedByHead.textContent, report.designDoc);
  assert.isNull(invalidatedByHead.querySelector("ol"));
});
