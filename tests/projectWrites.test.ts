import type { DatabaseSync, SQLInputValue } from "node:sqlite";

import {
  deleteProject,
  getProjectById,
  listProjects,
  reorderProjects,
  saveProject,
} from "@server/projects";
import { afterEach, assert, beforeEach, test, vi } from "vite-plus/test";

import { createMigratedDb } from "./fixtures/migratedDb";

let sqlite: DatabaseSync;

// Execute the application's generated D1 statements against the migrated database.
// D1 applies the parameter limit per statement and rolls a failed batch back as a unit.
vi.mock("void/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("void/db")>();
  const session = {
    prepare(query: string) {
      return {
        bind(...params: SQLInputValue[]) {
          assert.isAtMost(params.length, 100, "D1 bound parameter limit");
          const rows = () => sqlite.prepare(query).all(...params);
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

beforeEach(() => {
  sqlite = createMigratedDb();
});
afterEach(() => sqlite.close());

function seedProjects(count: number) {
  const insert = sqlite.prepare(
    "INSERT INTO course_project (id, project_index, data, created_by, created_at, deleted) VALUES (?, ?, ?, 'teacher', 1, 0)",
  );
  return Array.from({ length: count }, (_, i) => {
    const id = "p" + (i + 1);
    insert.run(
      id,
      i + 1,
      JSON.stringify({ id, mode: "personal", title: id, dueDate: "", points: 1, content: "" }),
    );
    return id;
  });
}

test("concurrent project edits preserve the winning fields, attachments and chunks, including legacy revisions", async () => {
  const [id] = seedProjects(1);
  const original = await getProjectById(id);
  assert.ok(original);
  assert.strictEqual(original.revision, 0);
  const edits = ["first", "second"].map((title) => ({
    project: { ...original, title },
    retained: [],
    uploads: [new File([title], title + ".txt")],
  }));
  const results = await Promise.all(edits.map((input) => saveProject(input, "teacher", original)));
  assert.strictEqual(results.filter((result) => result === "conflict").length, 1);
  const winner = results.find((result) => result && result !== "conflict");
  assert.ok(winner && typeof winner === "object");
  assert.strictEqual(winner.revision, 1);
  assert.deepEqual(await getProjectById(id), winner);
  assert.deepEqual((await listProjects())[0], winner);
  assert.strictEqual(winner.attachments.length, 1);
  assert.strictEqual(winner.attachments[0].name, winner.title + ".txt");
  assert.strictEqual(sqlite.prepare("SELECT count(*) AS n FROM project_attachment").get()?.n, 1);
  assert.strictEqual(
    sqlite.prepare("SELECT count(*) AS n FROM project_attachment_part").get()?.n,
    1,
  );
  const next = await saveProject(
    { project: { ...winner, title: "corrected" }, retained: winner.attachments, uploads: [] },
    "teacher",
    winner,
  );
  assert.ok(next && next !== "conflict");
  assert.strictEqual(next.revision, 2);
  assert.deepEqual(next.attachments, winner.attachments);
  assert.strictEqual(
    await saveProject(
      { project: { ...next, mode: "group" }, retained: next.attachments, uploads: [] },
      "teacher",
      next,
    ),
    "conflict",
  );
  assert.strictEqual((await getProjectById(id))?.mode, "personal");
  assert.isTrue(await deleteProject(id));
  assert.isUndefined(await saveProject(edits[0], "teacher", next));
  assert.strictEqual(sqlite.prepare("SELECT count(*) AS n FROM project_attachment").get()?.n, 1);
});

for (const count of [33, 34, 1000]) {
  test(`reorder and delete keep ${count} projects within D1's parameter limit`, async () => {
    const ids = seedProjects(count).reverse();
    assert.strictEqual(await reorderProjects({ orderedIds: [] }), "conflict");
    assert.strictEqual(await reorderProjects({ orderedIds: ids.slice(1) }), "conflict");
    assert.strictEqual(
      await reorderProjects({ orderedIds: ["missing", ...ids.slice(1)] }),
      "conflict",
    );
    assert.deepEqual(
      (await listProjects()).map((p) => p.id),
      [...ids].reverse(),
    );
    const ordered = await reorderProjects({ orderedIds: ids });
    assert.ok(Array.isArray(ordered));
    assert.deepEqual(
      ordered.map((p) => p.id),
      ids,
    );
    const [removed] = ids.splice(Math.floor(count / 2), 1);
    assert.isTrue(await deleteProject(removed));
    assert.isFalse(await deleteProject(removed));
    assert.strictEqual(await reorderProjects({ orderedIds: [...ids, removed] }), "conflict");
    // Check persisted indices directly: catalog reads normalize them for display.
    assert.deepEqual(
      sqlite
        .prepare(
          "SELECT id, project_index FROM course_project WHERE deleted = 0 ORDER BY project_index",
        )
        .all()
        .map((r) => [r.id, r.project_index]),
      ids.map((id, i) => [id, i + 1]),
    );
    assert.deepEqual(
      sqlite.prepare("SELECT deleted, project_index FROM course_project WHERE id = ?").get(removed),
      { deleted: 1, project_index: 0 },
    );
  });
}
