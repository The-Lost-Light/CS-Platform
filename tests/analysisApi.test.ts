import type { DatabaseSync, SQLInputValue } from "node:sqlite";

import { afterEach, assert, beforeEach, expect, test, vi } from "vite-plus/test";
import type { CloudContext } from "void";

import { GET, POST } from "../routes/api/admin/analysis";
import { GET as github } from "../routes/api/github/repository";
import { createMigratedDb } from "./fixtures/migratedDb";

let sqlite: DatabaseSync;

vi.mock("void/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("void/db")>();
  const session = {
    prepare(query: string) {
      return {
        bind(...params: SQLInputValue[]) {
          const normalized = params.map((param) =>
            typeof param === "boolean" ? Number(param) : param,
          );
          assert.isAtMost(normalized.length, 100, "D1 bound parameter limit");
          const rows = () => sqlite.prepare(query).all(...normalized);
          return {
            all: async () => ({ results: rows() }),
            raw: async () => rows().map((row) => Object.values(row)),
            execute: () => ({ results: rows() }),
          };
        },
      };
    },
    batch(statements: { execute: () => unknown }[]) {
      sqlite.exec("BEGIN");
      try {
        const result = statements.map((statement) => statement.execute());
        sqlite.exec("COMMIT");
        return result;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const binding = { withSession: () => session } as unknown as Parameters<
    typeof actual.createDb
  >[0];
  return { ...actual, db: actual.createDb(binding) };
});

const env = vi.hoisted(() => ({
  AI_API_URL: "https://ai.example/v1/chat/completions",
  AI_MODEL: "course-model",
  AI_API_KEY: "server-only",
  GITHUB_TOKEN: "github-only",
}));
vi.mock("void/env", () => ({ env }));
beforeEach(() => {
  sqlite = createMigratedDb();
});
afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

const site = "https://course.example";
const payload = {
  locale: "zh-TW",
  origin: "https://ai.example",
  model: env.AI_MODEL,
  evidence: { commits: [{ number: 1, message: "Write tests" }], designDoc: "Students", c4: {} },
};

async function call(
  handler: typeof GET,
  { role = "admin", banned = false, origin = site, body = payload as unknown, query = "" } = {},
) {
  const headers = new Headers();
  const raw = new Request(site + "/api/admin/analysis", {
    method: "POST",
    headers: { origin },
    body: JSON.stringify(body),
  });
  const result = await handler({
    get: (key: string) => (key === "user" ? { id: "test", role, banned } : null),
    req: { raw, query: (key: string) => new URLSearchParams(query).get(key) ?? undefined },
    header: (key: string, value: string) => headers.set(key, value),
    json: (data: unknown, status = 200) => Response.json(data, { status, headers }),
  } as unknown as CloudContext);
  assert.instanceOf(result, Response);
  return result;
}

test("analysis rejects inactive accounts, students, foreign origins and invalid evidence before fetch", async () => {
  const outbound = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error());
  assert.equal((await call(GET, { role: "user" })).status, 403);
  assert.equal((await call(POST, { banned: true })).status, 401);
  assert.equal((await call(POST, { role: "user" })).status, 403);
  assert.equal((await call(POST, { origin: "https://other.example" })).status, 403);
  assert.equal((await call(POST, { body: {} })).status, 400);
  assert.equal(
    (
      await call(POST, {
        body: {
          ...payload,
          evidence: {
            ...payload.evidence,
            assignment: { title: "ok", description: 123 },
          },
        },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(POST, {
        body: {
          ...payload,
          evidence: {
            ...payload.evidence,
            repoFiles: Array.from({ length: 81 }, (_, i) => `f${i}.ts`),
          },
        },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(POST, {
        body: {
          ...payload,
          evidence: {
            ...payload.evidence,
            c4Evolution: "bad",
          },
        },
      })
    ).status,
    400,
  );
  assert.equal((await call(POST, { body: "a".repeat(524288) })).status, 413);
  assert.equal((await call(POST, { body: { ...payload, model: "changed" } })).status, 409);
  assert.equal(
    (await call(POST, { body: { ...payload, origin: "https://other.example" } })).status,
    409,
  );
  expect(outbound).not.toHaveBeenCalled();
});

test("platform review exposes only origin and model and pins the server credential to its configured endpoint", async () => {
  const config = await call(GET);
  assert.equal(config.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await config.json(), {
    provider: { origin: payload.origin, model: env.AI_MODEL },
  });
  const outbound = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      Response.json({ choices: [{ message: { content: "report" } }], debug: env.AI_API_KEY }),
    );
  const result = await call(POST, {
    body: { ...payload, endpoint: "https://other.example", apiKey: "browser-key" },
  });
  assert.deepEqual(await result.json(), { content: "report" });
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  const [url, options] = outbound.mock.calls[0];
  assert.equal(url, env.AI_API_URL);
  assert.equal(new Headers(options?.headers).get("authorization"), "Bearer server-only");
  assert.equal(options?.redirect, "manual");
  assert.isUndefined(options?.credentials);
  assert.isUndefined(options?.referrerPolicy);
  assert.ok(typeof options?.body === "string");
  const data = JSON.parse(options.body);
  assert.equal(data.model, env.AI_MODEL);
  assert.include(data.messages[0].content, "Traditional Chinese");
  assert.deepEqual(JSON.parse(data.messages[1].content), payload.evidence);
});

test("AI errors hide provider bodies and distinguish quota, credentials and malformed responses", async () => {
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response(env.AI_API_KEY, { status: 429 }))
    .mockResolvedValueOnce(new Response(env.AI_API_KEY, { status: 401 }))
    .mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: "https://other.example/leak" } }),
    )
    .mockResolvedValueOnce(Response.json({ message: env.AI_API_KEY }));
  const limited = await call(POST);
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: "limited" });
  assert.deepEqual(await (await call(POST)).json(), { error: "credentials" });
  const redirected = await call(POST);
  assert.equal(redirected.status, 502);
  assert.deepEqual(await redirected.json(), { error: "connection" });
  assert.deepEqual(await (await call(POST)).json(), { error: "format" });
});

test("server env controls availability and permits keyless HTTP only on loopback", async () => {
  const initial = { ...env };
  const outbound = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ choices: [{ message: { content: "ok" } }] }));
  try {
    for (const endpoint of [
      "",
      "file:///a",
      "http://ai.example",
      "https://key@ai.example",
      "https://ai.example/?key=x",
      "https://ai.example/#key",
    ]) {
      env.AI_API_URL = endpoint;
      assert.deepEqual(await (await call(GET)).json(), { provider: null });
      assert.equal((await call(POST)).status, 503);
    }
    env.AI_API_URL = "http://127.0.0.1:8080/v1/chat/completions";
    env.AI_MODEL = " ";
    assert.equal((await call(POST)).status, 503);
    expect(outbound).not.toHaveBeenCalled();
    env.AI_MODEL = "local";
    env.AI_API_KEY = "";
    const provider = { origin: "http://127.0.0.1:8080", model: "local" };
    assert.deepEqual(await (await call(GET)).json(), { provider });
    const result = await call(POST, { body: { ...payload, ...provider } });
    assert.deepEqual(await result.json(), { content: "ok" });
    assert.equal(outbound.mock.calls[0][0], env.AI_API_URL);
    assert.isFalse(new Headers(outbound.mock.calls[0][1]?.headers).has("authorization"));
  } finally {
    Object.assign(env, initial);
  }
});

test("timeline pages require an admin and a fixed SHA and use GitHub pagination links", async () => {
  const head = "a".repeat(40);
  const sha256 = "b".repeat(64);
  const base = "scope=timeline&repo=owner/repo&page=2&branch=";
  const query = base + head;
  const outbound = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json([{ sha: head }], {
      headers: { link: '<https://api.github.com/next>; rel="next"' },
    }),
  );
  assert.equal((await call(github, { query, role: "user" })).status, 403);
  for (const invalid of ["main", "a".repeat(39), "a".repeat(50), "a".repeat(65)]) {
    assert.equal((await call(github, { query: base + invalid })).status, 400);
  }
  assert.deepEqual(await (await call(github, { query })).json(), {
    commits: [{ sha: head }],
    hasMore: true,
  });
  assert.equal(
    outbound.mock.calls[0][0],
    "https://api.github.com/repos/owner/repo/commits?sha=" + head + "&per_page=100&page=2",
  );
  outbound.mockResolvedValueOnce(
    Response.json([{ sha: sha256 }], {
      headers: { link: '<https://api.github.com/next>; rel="next"' },
    }),
  );
  assert.deepEqual(await (await call(github, { query: base + sha256 })).json(), {
    commits: [{ sha: sha256 }],
    hasMore: true,
  });
  assert.equal(
    outbound.mock.calls[1][0],
    "https://api.github.com/repos/owner/repo/commits?sha=" + sha256 + "&per_page=100&page=2",
  );
});

test("saved analyses persist per branch for matching workspace revisions and auto-expire on new saves", async () => {
  sqlite.exec(`
    INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, deleted)
      VALUES ('s1', 'Student', 's1@example.test', 0, 1, 1, 0);
    INSERT INTO course_project (id, project_index, data, created_by, created_at, deleted)
      VALUES ('p1', 1, '{"mode":"personal","title":"P1"}', 'admin', 1, 0);
    INSERT INTO personal_workspace (revision, project_id, user_id, updated_at, history_version)
      VALUES ('rev-1', 'p1', 's1', 100, 0);
  `);
  const validReport = {
    effort: "Incremental progress across setup and testing",
    knowledge: "Applied unit testing and structured workflow",
    dimensions: {
      agency: { score: 4, note: "Initiated structured testing early." },
      thinking: { score: 4, note: "Considered boundary cases clearly." },
      problemSolving: { score: 4, note: "Iterated cleanly through setup issues." },
      architecture: { score: 4, note: "Kept system roles clearly separated." },
      knowledge: { score: 4, note: "Applied unit testing fundamentals." },
    },
    stages: [
      {
        end: 1,
        title: "Init",
        work: "Wrote tests",
        concepts: ["Unit Testing"],
      },
    ],
    architectureGraph: {
      nodes: [
        {
          id: "sys",
          parentId: null,
          kind: "system",
          label: "Course System",
          technology: "",
          description: "Core assignment system",
          status: "matched",
          stage: 1,
        },
      ],
      relationships: [],
    },
  };
  const missingGraphReport = {
    effort: validReport.effort,
    knowledge: validReport.knowledge,
    dimensions: validReport.dimensions,
    stages: validReport.stages,
  };
  const missingDimensionsReport = {
    effort: validReport.effort,
    knowledge: validReport.knowledge,
    stages: validReport.stages,
    architectureGraph: validReport.architectureGraph,
  };
  const invalidDimensionScoreReport = {
    ...validReport,
    dimensions: {
      ...validReport.dimensions,
      agency: { score: 6, note: "Out of range score." },
    },
  };
  const invalidStageGraphReport = {
    ...validReport,
    architectureGraph: {
      nodes: [{ ...validReport.architectureGraph.nodes[0], stage: 2 }],
      relationships: [],
    },
  };
  const legacyReport = {
    designDoc: "Matches design",
    c4: "",
    stages: [{ end: 1, title: "Init", work: "Wrote tests", designDoc: "Aligned", c4: "" }],
  };
  const target = {
    projectId: "p1",
    subjectId: "s1",
    workspaceRevision: "rev-1",
    repo: "owner/repo",
    branch: "main",
    headSha: "a".repeat(64),
    commitCount: 1,
    fileCount: 0,
    shortened: false,
  };
  const outbound = vi.spyOn(globalThis, "fetch");

  assert.equal((await call(GET, { query: "projectId=p1" })).status, 400);
  assert.equal((await call(GET, { query: "subjectId=s1" })).status, 400);
  assert.deepEqual(await (await call(GET, { query: "projectId=p1&subjectId=s1" })).json(), {
    provider: { origin: payload.origin, model: env.AI_MODEL },
    analyses: [],
  });

  assert.equal(
    (
      await call(POST, {
        body: { ...payload, target: { ...target, headSha: "short", commitCount: 0 } },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(POST, {
        body: { ...payload, target: { ...target, subjectId: "missing" } },
      })
    ).status,
    404,
  );
  expect(outbound).not.toHaveBeenCalled();

  outbound.mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: "not json" } }] }),
  );
  const badFormat = await call(POST, { body: { ...payload, target } });
  assert.equal(badFormat.status, 502);
  assert.deepEqual(await badFormat.json(), { error: "format" });
  const rawAiBody = outbound.mock.calls[0][1]?.body;
  assert.ok(typeof rawAiBody === "string");
  const aiBody = JSON.parse(rawAiBody);
  assert.notInclude(JSON.stringify(aiBody), "workspaceRevision");
  assert.deepEqual(await (await call(GET, { query: "projectId=p1&subjectId=s1" })).json(), {
    provider: { origin: payload.origin, model: env.AI_MODEL },
    analyses: [],
  });

  outbound.mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: JSON.stringify(legacyReport) } }] }),
  );
  const legacyFormat = await call(POST, { body: { ...payload, target } });
  assert.equal(legacyFormat.status, 502);
  assert.deepEqual(await legacyFormat.json(), { error: "format" });

  outbound.mockResolvedValueOnce(
    Response.json({
      choices: [{ message: { content: JSON.stringify(missingGraphReport) } }],
    }),
  );
  const missingGraph = await call(POST, { body: { ...payload, target } });
  assert.equal(missingGraph.status, 502);
  assert.deepEqual(await missingGraph.json(), { error: "format" });

  outbound.mockResolvedValueOnce(
    Response.json({
      choices: [{ message: { content: JSON.stringify(invalidStageGraphReport) } }],
    }),
  );
  const badGraphStage = await call(POST, { body: { ...payload, target } });
  assert.equal(badGraphStage.status, 502);
  assert.deepEqual(await badGraphStage.json(), { error: "format" });

  outbound.mockResolvedValueOnce(
    Response.json({
      choices: [{ message: { content: JSON.stringify(missingDimensionsReport) } }],
    }),
  );
  const missingDimensions = await call(POST, { body: { ...payload, target } });
  assert.equal(missingDimensions.status, 502);
  assert.deepEqual(await missingDimensions.json(), { error: "format" });

  outbound.mockResolvedValueOnce(
    Response.json({
      choices: [{ message: { content: JSON.stringify(invalidDimensionScoreReport) } }],
    }),
  );
  const badDimensionScore = await call(POST, { body: { ...payload, target } });
  assert.equal(badDimensionScore.status, 502);
  assert.deepEqual(await badDimensionScore.json(), { error: "format" });

  outbound.mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: JSON.stringify(validReport) } }] }),
  );
  const mainSaved = await call(POST, { body: { ...payload, target } });
  assert.equal(mainSaved.status, 200);
  const mainJson = (await mainSaved.json()) as { content: string; analyzedAt?: number };
  assert.equal(typeof mainJson.analyzedAt, "number");
  assert.deepEqual(JSON.parse(mainJson.content), validReport);

  const featureTarget = { ...target, branch: "feat/ui", headSha: "b".repeat(64) };
  outbound.mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: JSON.stringify(validReport) } }] }),
  );
  const featureSaved = await call(POST, { body: { ...payload, target: featureTarget } });
  assert.equal(featureSaved.status, 200);

  const updatedReport = { ...validReport, effort: "Updated learning journey" };
  outbound.mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: JSON.stringify(updatedReport) } }] }),
  );
  const overwritten = await call(POST, { body: { ...payload, target } });
  assert.equal(overwritten.status, 200);

  const listed = (await (await call(GET, { query: "projectId=p1&subjectId=s1" })).json()) as {
    analyses: Array<{ branch: string; content: string; headSha: string }>;
  };
  assert.equal(listed.analyses.length, 2);
  assert.equal(
    listed.analyses.find((a) => a.branch === "main")?.content,
    JSON.stringify(updatedReport),
  );
  assert.equal(listed.analyses.find((a) => a.branch === "feat/ui")?.headSha, "b".repeat(64));

  sqlite.exec(
    "UPDATE personal_workspace SET revision = 'rev-2' WHERE project_id = 'p1' AND user_id = 's1'",
  );
  assert.deepEqual(await (await call(GET, { query: "projectId=p1&subjectId=s1" })).json(), {
    provider: { origin: payload.origin, model: env.AI_MODEL },
    analyses: [],
  });

  outbound.mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: JSON.stringify(validReport) } }] }),
  );
  const stalePost = await call(POST, { body: { ...payload, target } });
  assert.equal(stalePost.status, 200);
  assert.isUndefined(((await stalePost.json()) as { analyzedAt?: number }).analyzedAt);
  assert.deepEqual(await (await call(GET, { query: "projectId=p1&subjectId=s1" })).json(), {
    provider: { origin: payload.origin, model: env.AI_MODEL },
    analyses: [],
  });

  sqlite.exec("UPDATE course_project SET deleted = 1 WHERE id = 'p1'");
  assert.equal((await call(POST, { body: { ...payload, target } })).status, 404);
});

test("server anonymizes group, member, former editor, repo, email, phone, and student ID before calling AI", async () => {
  sqlite.exec(`
    INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, deleted)
      VALUES
        ('u1', '小安（模擬）', 'xiaoan@school.edu.tw', 0, 1, 1, 0),
        ('u2', '阿哲', 'azhe@school.edu.tw', 0, 1, 1, 0);
    INSERT INTO course_group (id, name)
      VALUES ('g16', '第 16 組（貢獻模擬）');
    INSERT INTO group_member (user_id, group_id)
      VALUES ('u1', 'g16');
    INSERT INTO course_project (id, project_index, data, created_by, created_at, deleted)
      VALUES ('pg', 1, '{"mode":"group","title":"P"}', 'admin', 1, 0);
    INSERT INTO design_version (id, project_id, user_id, version, edited_at, checkpoint, editor_id)
      VALUES ('dv1', 'pg', 'g16', 1, 100, 1, 'u2');
    INSERT INTO personal_workspace (revision, project_id, user_id, updated_at, history_version)
      VALUES ('rev-g', 'pg', 'g16', 100, 1);
  `);
  const validReport = {
    effort: "Team effort summary",
    knowledge: "Applied SQL and Docker",
    dimensions: {
      agency: { score: 5, note: "Proactively iterated on setup and documentation." },
      thinking: { score: 4, note: "Weighed schema constraints thoughtfully." },
      problemSolving: { score: 4, note: "Worked through container wiring step by step." },
      architecture: { score: 4, note: "Structured system responsibilities clearly." },
      knowledge: { score: 5, note: "Applied SQL and Docker Compose effectively." },
    },
    stages: [
      {
        end: 1,
        title: "Setup",
        work: "Built schema",
        concepts: ["Docker Compose"],
      },
    ],
    architectureGraph: {
      nodes: [
        {
          id: "sys",
          parentId: null,
          kind: "system",
          label: "Course System",
          technology: "Docker",
          description: "Main system",
          status: "matched",
          stage: 1,
        },
      ],
      relationships: [],
    },
  };
  const outbound = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: JSON.stringify(validReport) } }] }),
    );
  const res = await call(POST, {
    body: {
      ...payload,
      evidence: {
        assignment: {
          title: "選課系統",
          description: "讓 D01 選修 C01，建立 STUDENT 表。",
        },
        repoFiles: ["HW4/homework.py", "第16組說明.md"],
        c4Evolution: {
          hasDistinctInitial: true,
          sessions: [
            { order: 1, startedAt: "2026-01-01 08:00", endedAt: "2026-01-01 09:00", edits: 2 },
          ],
          initial: {
            version: 1,
            capturedAt: "2026-01-01 08:00",
            nodes: [
              {
                id: "old",
                parentId: null,
                kind: "component",
                category: "component",
                label: "小安的舊元件",
                technology: "",
                description: "聯絡 xiaoan@school.edu.tw",
              },
            ],
            relationships: [],
          },
          changes: {
            counts: {
              initialNodes: 1,
              currentNodes: 0,
              initialRelationships: 0,
              currentRelationships: 0,
              added: 0,
              modified: 0,
              removed: 1,
            },
            addedNodes: [],
            removedNodes: ["小安的舊元件 (component)"],
            modifiedNodes: [],
            addedRelationships: [],
            removedRelationships: [],
          },
        },
        commits: [
          {
            number: 1,
            message:
              "第 16 組由小安與阿哲實作 owner/repo\nCo-authored-by: Alice <alice@school.edu.tw>",
          },
        ],
        designDoc:
          "參考 https://github.com/owner/repo/pull/1 聯絡 xiaoan@school.edu.tw、azhe@school.edu.tw、0912-345-678、學號 B11902016。",
        c4: { nodes: [], relationships: [] },
      },
      target: {
        projectId: "pg",
        subjectId: "g16",
        workspaceRevision: "rev-g",
        repo: "owner/repo",
        branch: "main",
        headSha: "a".repeat(64),
        commitCount: 1,
        fileCount: 0,
        shortened: false,
      },
    },
  });
  assert.equal(res.status, 200);
  const sentBody = outbound.mock.calls[0][1]?.body;
  assert.ok(typeof sentBody === "string");
  const sentUser = JSON.parse(sentBody).messages[1].content as string;
  assert.include(sentUser, "[GROUP]");
  assert.include(sentUser, "[STUDENT_1]");
  assert.include(sentUser, "[STUDENT_2]");
  assert.include(sentUser, "[REPO]");
  assert.include(sentUser, "[REPO_URL]");
  assert.include(sentUser, "[EMAIL]");
  assert.include(sentUser, "[CO_AUTHOR]");
  assert.include(sentUser, "[PHONE]");
  assert.include(sentUser, "[STUDENT_ID]");
  assert.include(sentUser, "D01");
  assert.include(sentUser, "C01");
  assert.include(sentUser, "STUDENT");
  assert.include(sentUser, "HW4/homework.py");
  assert.notMatch(
    sentUser,
    /第\s*16\s*組|小安|阿哲|xiaoan@school\.edu\.tw|azhe@school\.edu\.tw|owner\/repo|Alice|alice@school\.edu\.tw|0912-345-678|B11902016/,
  );
});
