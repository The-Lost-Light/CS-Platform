import type { SQLInputValue } from "node:sqlite";

import type { StoredProjectData } from "@db/schema";
import { cleanupExpiredAuthRecords, listAccounts } from "@server/accounts";
import { listProjects } from "@server/projects";
import { assert, beforeEach, test, vi } from "vite-plus/test";

import { sessionTable, verificationTable } from "../.void/better-auth-schema";
import { createMigratedDb } from "./fixtures/migratedDb";

type SqlQuery = { sql: string; params: SQLInputValue[] };
type SelectStatement = { toSQL: () => SqlQuery };
type PlanRow = { detail: string };
type IndexListRow = { name: string; unique: number };
type IndexInfoRow = { seqno: number; name: string };

const dbState = vi.hoisted(() => ({
  batch: vi.fn<(statements: unknown[]) => Promise<unknown[]>>(),
  select: vi.fn<(statement: SelectStatement) => Promise<unknown[]>>(),
}));

function wrapSelectable<T extends object>(target: T): T {
  return new Proxy(target, {
    get(obj, prop, receiver) {
      if (prop === "then" && "toSQL" in obj && typeof obj.toSQL === "function") {
        const selectStmt = obj as unknown as SelectStatement;
        return (
          onFulfilled?: (rows: unknown[]) => unknown,
          onRejected?: (err: unknown) => unknown,
        ) => dbState.select(selectStmt).then(onFulfilled, onRejected);
      }
      const value = Reflect.get(obj, prop, receiver);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        const next = (value as (...inner: unknown[]) => unknown).apply(obj, args);
        return typeof next === "object" && next !== null && "toSQL" in next
          ? wrapSelectable(next)
          : next;
      };
    },
  });
}

vi.mock("void/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("void/db")>();
  const { QueryBuilder } = await import("void/schema-d1");
  const qb = new QueryBuilder();
  return {
    ...actual,
    db: {
      select: (fields?: Record<string, unknown>) =>
        wrapSelectable(fields ? qb.select(fields as never) : qb.select()),
      delete: (table: unknown) => ({
        where: (condition: unknown) => ({ kind: "delete" as const, table, condition }),
      }),
      batch: (statements: unknown[]) => dbState.batch(statements),
    },
  };
});

function isSelectStatement(statement: unknown): statement is SelectStatement {
  return (
    typeof statement === "object" &&
    statement !== null &&
    "toSQL" in statement &&
    typeof statement.toSQL === "function"
  );
}

function getIndexColumns(
  sqlite: ReturnType<typeof createMigratedDb>,
  tableName: string,
  indexName: string,
) {
  const indexes = sqlite.prepare(`PRAGMA index_list(${tableName})`).all() as Array<
    IndexListRow & { partial: number }
  >;
  const found = indexes.find((idx) => idx.name === indexName);
  assert.ok(found, `Expected index ${indexName} on table ${tableName}`);
  const columns = sqlite.prepare(`PRAGMA index_info(${indexName})`).all() as IndexInfoRow[];
  return {
    unique: found.unique === 1,
    partial: found.partial === 1,
    columns: columns.sort((a, b) => a.seqno - b.seqno).map((col) => col.name),
  };
}

beforeEach(() => {
  dbState.batch.mockReset();
  dbState.select.mockReset();
});

function toSqliteParams(params: SQLInputValue[]): SQLInputValue[] {
  return params.map((param) => (typeof param === "boolean" ? Number(param) : param));
}

test("migrations create expected FK and sort/filter indexes cleanly", () => {
  const sqlite = createMigratedDb();
  try {
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);

    assert.deepEqual(
      getIndexColumns(sqlite, "personal_workspace", "personal_workspace_user_id_idx"),
      { unique: false, partial: false, columns: ["user_id"] },
    );
    assert.deepEqual(
      getIndexColumns(sqlite, "course_project", "course_project_active_index_unique"),
      {
        unique: true,
        partial: true,
        columns: ["project_index"],
      },
    );
    const projectIndexes = sqlite
      .prepare("PRAGMA index_list(course_project)")
      .all() as IndexListRow[];
    assert.ok(!projectIndexes.some((idx) => idx.name === "course_project_project_index_unique"));
    assert.deepEqual(
      getIndexColumns(sqlite, "course_project", "course_project_deleted_index_idx"),
      {
        unique: false,
        partial: false,
        columns: ["deleted", "project_index", "id"],
      },
    );
    assert.deepEqual(
      getIndexColumns(sqlite, "project_attachment", "project_attachment_order_idx"),
      {
        unique: false,
        partial: false,
        columns: ["deleted", "project_id", "name", "attachment_id", "size"],
      },
    );
    assert.deepEqual(getIndexColumns(sqlite, "user", "user_deleted_createdAt_idx"), {
      unique: false,
      partial: false,
      columns: ["deleted", "createdAt"],
    });
    assert.deepEqual(getIndexColumns(sqlite, "user", "user_role_banned_deleted_idx"), {
      unique: false,
      partial: false,
      columns: ["deleted", "role", "banned"],
    });
    assert.deepEqual(getIndexColumns(sqlite, "design_version", "design_version_user_id_idx"), {
      unique: false,
      partial: false,
      columns: ["user_id"],
    });
    assert.deepEqual(getIndexColumns(sqlite, "session", "session_expiresAt_idx"), {
      unique: false,
      partial: false,
      columns: ["expiresAt"],
    });
    assert.deepEqual(getIndexColumns(sqlite, "verification", "verification_expiresAt_idx"), {
      unique: false,
      partial: false,
      columns: ["expiresAt"],
    });
    assert.deepEqual(getIndexColumns(sqlite, "commit_analysis", "commit_analysis_user_id_idx"), {
      unique: false,
      partial: false,
      columns: ["user_id"],
    });
  } finally {
    sqlite.close();
  }
});

test("group history migration leaves legacy editors unknown and preserves versions after an account is removed", () => {
  const sqlite = createMigratedDb((database, tag) => {
    if (!tag.startsWith("20261214132020_")) return;
    database.exec(`
      INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,deleted) VALUES ('s','Student','s@example.test',0,1,1,0);
      INSERT INTO course_project VALUES ('p',1,'{"mode":"group"}','a',1,0);
      INSERT INTO course_group VALUES ('group-a','Team A');
      INSERT INTO group_member VALUES ('s','group-a');
      INSERT INTO design_version (id,project_id,user_id,version,edited_at,checkpoint) VALUES ('old','p','group-a',1,42,1);
    `);
  });
  try {
    assert.deepEqual(getIndexColumns(sqlite, "design_version", "design_version_editor_id_idx"), {
      unique: false,
      partial: false,
      columns: ["editor_id"],
    });
    const editors = () =>
      sqlite
        .prepare("SELECT editor_id FROM design_version ORDER BY version")
        .all()
        .map((row) => row.editor_id);
    assert.deepEqual(editors(), [null]);
    sqlite.exec(`
      INSERT INTO design_version (id,project_id,user_id,version,edited_at,checkpoint,editor_id)
        VALUES ('new','p','group-a',2,43,1,'s');
      INSERT INTO design_version_part VALUES ('new',0,'saved');
      DELETE FROM group_member WHERE user_id='s';
    `);
    assert.deepEqual(editors(), [null, "s"]);
    sqlite.exec("DELETE FROM user WHERE id='s'");
    assert.deepEqual(editors(), [null, null]);
    assert.equal(
      sqlite.prepare("SELECT content FROM design_version_part WHERE id='new'").get()?.content,
      "saved",
    );
    sqlite.exec("DELETE FROM course_group WHERE id='group-a'");
    assert.deepEqual(editors(), []);
    assert.deepEqual(sqlite.prepare("SELECT * FROM design_version_part").all(), []);
  } finally {
    sqlite.close();
  }
});

test("design history migration keeps the original time and ordered parts when the workspace is replaced", () => {
  const sqlite = createMigratedDb((database, tag) => {
    if (!tag.startsWith("20261126111819_")) return;
    database.exec(`
      INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,deleted) VALUES ('s','Student','s@example.test',0,1,1,0);
      INSERT INTO course_project VALUES ('p',1,'{}','a',1,0);
      INSERT INTO personal_workspace VALUES ('old','p','s',42);
      INSERT INTO personal_workspace_part VALUES ('old',1,'稿📚"}'), ('old',0,'{"designDoc":"初');
    `);
  });
  try {
    sqlite.exec("DELETE FROM personal_workspace WHERE revision = 'old'");
    const row = sqlite
      .prepare(
        "SELECT user_id, project_id, version, edited_at, checkpoint FROM design_version WHERE id='old'",
      )
      .get();
    assert.deepEqual(
      { ...row },
      { user_id: "s", project_id: "p", version: 1, edited_at: 42, checkpoint: 1 },
    );
    const parts = sqlite
      .prepare("SELECT content FROM design_version_part WHERE id='old' ORDER BY part")
      .all();
    assert.equal(parts.map((row) => row.content).join(""), '{"designDoc":"初稿📚"}');
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    sqlite.close();
  }
});

test("history migration classifies legacy deltas and leaves full snapshots for comparison", () => {
  const sqlite = createMigratedDb((database, tag) => {
    if (!tag.startsWith("20261127165852_")) return;
    database.exec(`
      INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,deleted) VALUES ('s','Student','s@example.test',0,1,1,0);
      INSERT INTO course_project VALUES ('p',1,'{}','a',1,0);
      INSERT INTO design_version VALUES ('a','p','s',1,10,1),('b','p','s',2,11,0),('c','p','s',3,12,0),('d','p','s',4,13,0);
      INSERT INTO design_version_part VALUES ('a',0,'{"designDoc":'),('a',1,'""}'),('b',0,'{"designDoc":[0,0,"A"]}'),('c',0,'{"model":[0,1,"B"]}'),('d',0,'{"model":[0,1,"C"],"designDoc":[0,1,""]}');
    `);
  });
  try {
    const rows = sqlite.prepare("SELECT changed_fields FROM design_version ORDER BY version").all();
    assert.deepEqual(
      rows.map((row) => row.changed_fields),
      [null, 1, 2, 3],
    );
  } finally {
    sqlite.close();
  }
});

test("workspace migration requires the scoped history head and preserves drafts on rejected replacements", () => {
  const sqlite = createMigratedDb((database, tag) => {
    if (!tag.startsWith("20261128030852_")) return;
    database.exec(`
      INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,deleted) VALUES ('s','Student','s@example.test',0,1,1,0);
      INSERT INTO course_project VALUES ('p',1,'{}','a',1,0);
      INSERT INTO personal_workspace VALUES ('old','p','s',42);
      INSERT INTO personal_workspace_part VALUES ('old',0,'original');
      INSERT INTO design_version VALUES ('first','p','s',1,40,1,3);
    `);
  });
  try {
    for (const pointer of [null, 0, 2]) {
      sqlite.exec("BEGIN; DELETE FROM personal_workspace WHERE revision='old';");
      const insert =
        pointer === null
          ? "INSERT INTO personal_workspace (revision,project_id,user_id,updated_at) VALUES ('new','p','s',43)"
          : `INSERT INTO personal_workspace VALUES ('new','p','s',43,${pointer})`;
      assert.throws(() => sqlite.exec(insert), /workspace history version required/);
      sqlite.exec("ROLLBACK");
      assert.equal(
        sqlite.prepare("SELECT content FROM personal_workspace_part WHERE revision='old'").get()
          ?.content,
        "original",
      );
    }
    sqlite.exec(
      "DELETE FROM personal_workspace WHERE revision='old'; INSERT INTO personal_workspace VALUES ('new','p','s',43,1)",
    );
    assert.equal(
      sqlite.prepare("SELECT history_version FROM personal_workspace WHERE revision='new'").get()
        ?.history_version,
      1,
    );
  } finally {
    sqlite.close();
  }
});

test("partial active index allows atomic reorders while keeping soft-deleted records", () => {
  const sqlite = createMigratedDb();
  try {
    const insertProject = sqlite.prepare(
      "INSERT INTO course_project (id, project_index, data, created_by, created_at, deleted) VALUES (?, ?, ?, ?, ?, ?)",
    );
    const data = {
      mode: "personal",
      dueDate: "2026-12-31 23:59",
      points: 100,
      content: "# Assignment",
    };
    insertProject.run(
      "proj-1",
      1,
      JSON.stringify({ id: "proj-1", title: "One", ...data }),
      "a",
      1,
      0,
    );
    insertProject.run(
      "proj-del-old",
      0,
      JSON.stringify({ id: "proj-del-old", title: "Old Deleted", ...data }),
      "a",
      2,
      1,
    );
    insertProject.run(
      "proj-3",
      3,
      JSON.stringify({ id: "proj-3", title: "Three", ...data }),
      "a",
      3,
      0,
    );
    insertProject.run(
      "proj-del-2",
      0,
      JSON.stringify({ id: "proj-del-2", title: "Second Deleted", ...data }),
      "a",
      4,
      1,
    );
    assert.throws(() => {
      insertProject.run(
        "proj-dup-active",
        1,
        JSON.stringify({ id: "proj-dup-active", title: "Duplicate", ...data }),
        "a",
        5,
        0,
      );
    }, /UNIQUE constraint failed/);

    sqlite.exec("UPDATE course_project SET project_index = 0 WHERE deleted = 0;");
    sqlite.exec(
      "UPDATE course_project SET project_index = CASE WHEN id = 'proj-3' THEN 1 WHEN id = 'proj-1' THEN 2 ELSE 0 END WHERE deleted = 0;",
    );
    const reordered = sqlite
      .prepare(
        "SELECT id, project_index, deleted FROM course_project ORDER BY deleted, project_index, id",
      )
      .all()
      .map((row) => ({ ...row }));
    assert.deepEqual(reordered, [
      { id: "proj-3", project_index: 1, deleted: 0 },
      { id: "proj-1", project_index: 2, deleted: 0 },
      { id: "proj-del-2", project_index: 0, deleted: 1 },
      { id: "proj-del-old", project_index: 0, deleted: 1 },
    ]);
  } finally {
    sqlite.close();
  }
});

test("soft-deleting a user uses user_role_banned_deleted_idx and preserves account and workspace rows", () => {
  const sqlite = createMigratedDb();
  try {
    const guardedSoftDeleteSql =
      "UPDATE user SET deleted = 1, updatedAt = ? WHERE id = ? AND deleted = 0 AND EXISTS (SELECT 1 FROM user WHERE id = ? AND deleted = 0 AND role = 'admin' AND COALESCE(banned, 0) = 0) AND EXISTS (SELECT 1 FROM user WHERE id != ? AND deleted = 0 AND role = 'admin' AND COALESCE(banned, 0) = 0)";
    const guardedPlan = sqlite
      .prepare(`EXPLAIN QUERY PLAN ${guardedSoftDeleteSql}`)
      .all(5000, "student-1", "admin-1", "student-1") as PlanRow[];
    assert.ok(
      guardedPlan.some((row) =>
        row.detail.includes(
          "SEARCH user USING INDEX user_role_banned_deleted_idx (deleted=? AND role=?)",
        ),
      ),
      `Expected user_role_banned_deleted_idx search in guarded soft delete, got: ${JSON.stringify(guardedPlan)}`,
    );

    const insertUser = sqlite.prepare(
      "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, role, banned, deleted) VALUES (?, ?, ?, 0, ?, ?, ?, 0, 0)",
    );
    insertUser.run("admin-1", "Admin One", "admin1@example.com", 1000, 1000, "admin");
    insertUser.run("admin-2", "Admin Two", "admin2@example.com", 2000, 2000, "admin");
    insertUser.run("student-1", "Student One", "student1@example.com", 3000, 3000, "user");
    insertUser.run("student-2", "Student Two", "student2@example.com", 4000, 4000, "user");

    const insertSession = sqlite.prepare(
      "INSERT INTO session (id, expiresAt, token, createdAt, updatedAt, userId) VALUES (?, 999999, ?, 1000, 1000, ?)",
    );
    insertSession.run("sess-1", "tok-1", "student-1");
    insertSession.run("sess-2", "tok-2", "student-2");

    const insertAccount = sqlite.prepare(
      "INSERT INTO account (id, accountId, providerId, userId, createdAt, updatedAt) VALUES (?, ?, 'credential', ?, 1000, 1000)",
    );
    insertAccount.run("acc-1", "student-1", "student-1");
    insertAccount.run("acc-2", "student-2", "student-2");

    const insertGroup = sqlite.prepare("INSERT INTO course_group (id, name) VALUES (?, ?)");
    insertGroup.run("group-1", "Team One");
    insertGroup.run("group-2", "Team Two");

    const insertMember = sqlite.prepare(
      "INSERT INTO group_member (user_id, group_id) VALUES (?, ?)",
    );
    insertMember.run("student-1", "group-1");
    insertMember.run("student-2", "group-2");

    const insertWorkspace = sqlite.prepare(
      "INSERT INTO personal_workspace (revision, project_id, user_id, updated_at, history_version) VALUES (?, ?, ?, ?, 0)",
    );
    insertWorkspace.run("rev-s1", "proj-1", "group-1", 1000);
    insertWorkspace.run("rev-s2", "proj-1", "group-2", 2000);

    const insertPart = sqlite.prepare(
      "INSERT INTO personal_workspace_part (revision, part, content) VALUES (?, 0, ?)",
    );
    insertPart.run("rev-s1", '{"designDoc":"s1"}');
    insertPart.run("rev-s2", '{"designDoc":"s2"}');

    const sessionDelete = sqlite
      .prepare(
        "DELETE FROM session WHERE userId = ? AND EXISTS (SELECT id FROM user WHERE id = ? AND deleted = 0 AND EXISTS (SELECT 1 FROM user WHERE id = ? AND deleted = 0 AND role = 'admin' AND COALESCE(banned, 0) = 0) AND EXISTS (SELECT 1 FROM user WHERE id != ? AND deleted = 0 AND role = 'admin' AND COALESCE(banned, 0) = 0))",
      )
      .run("student-1", "student-1", "admin-1", "student-1");
    assert.strictEqual(sessionDelete.changes, 1);

    const result = sqlite
      .prepare(guardedSoftDeleteSql)
      .run(5000, "student-1", "admin-1", "student-1");
    assert.strictEqual(result.changes, 1);

    const softDeletedRow = sqlite
      .prepare("SELECT id, deleted FROM user WHERE id = 'student-1'")
      .get() as { id: string; deleted: number } | undefined;
    assert.deepEqual({ ...softDeletedRow }, { id: "student-1", deleted: 1 });

    assert.deepEqual(sqlite.prepare("SELECT * FROM session WHERE userId = 'student-1'").all(), []);
    assert.strictEqual(
      sqlite.prepare("SELECT * FROM account WHERE userId = 'student-1'").all().length,
      1,
    );
    assert.strictEqual(
      sqlite.prepare("SELECT * FROM personal_workspace WHERE user_id = 'group-1'").all().length,
      1,
    );
    assert.strictEqual(
      sqlite.prepare("SELECT * FROM personal_workspace_part WHERE revision = 'rev-s1'").all()
        .length,
      1,
    );
    assert.strictEqual(
      sqlite.prepare("SELECT * FROM session WHERE userId = 'student-2'").all().length,
      1,
    );
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    sqlite.close();
  }
});

test("listProjects and listAccounts use sort/deleted indexes without TEMP B-TREE", async () => {
  const sqlite = createMigratedDb();
  let capturedProjectsQuery: SqlQuery | undefined;
  let capturedAccountsQuery: SqlQuery | undefined;

  const insertProject = sqlite.prepare(
    "INSERT INTO course_project (id, project_index, data, created_by, created_at, deleted) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const baseProject = {
    mode: "personal",
    dueDate: "2026-12-31 23:59",
    points: 100,
    content: "# Assignment",
  };
  insertProject.run(
    "proj-4",
    4,
    JSON.stringify({ id: "proj-4", title: "Alpha", ...baseProject }),
    "admin-1",
    5000,
    0,
  );
  insertProject.run(
    "proj-3",
    3,
    JSON.stringify({ id: "proj-3", title: "Zeta", ...baseProject }),
    "admin-1",
    1000,
    0,
  );
  insertProject.run(
    "proj-deleted",
    5,
    JSON.stringify({ id: "proj-deleted", title: "Hidden", ...baseProject }),
    "admin-1",
    6000,
    1,
  );

  const insertUser = sqlite.prepare(
    "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, role, banned, deleted) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)",
  );
  insertUser.run("u-1", "First User", "u1@example.com", 1000, 1000, "user", 0, 0);
  insertUser.run("u-2", "Latest Admin", "u2@example.com", 5000, 5000, "admin", 0, 0);
  insertUser.run("u-3", "Middle User", "u3@example.com", 3000, 3000, "user", 1, 0);
  insertUser.run("u-deleted", "Deleted User", "deleted@example.com", 9000, 9000, "user", 0, 1);

  dbState.batch.mockImplementationOnce(async (statements) => {
    assert.strictEqual(statements.length, 2);
    assert.ok(statements.every(isSelectStatement));

    const [projectsStmt, attachmentsStmt] = statements;
    const projectsSql = projectsStmt.toSQL();
    const attachmentsSql = attachmentsStmt.toSQL();
    capturedProjectsQuery = { ...projectsSql, params: toSqliteParams(projectsSql.params) };

    const projectRows = sqlite
      .prepare(projectsSql.sql)
      .all(...toSqliteParams(projectsSql.params))
      .map((row) => ({
        id: String(row.id),
        index: Number(row.project_index),
        data: JSON.parse(String(row.data)) as StoredProjectData,
      }));
    const attachmentRows = sqlite
      .prepare(attachmentsSql.sql)
      .all(...toSqliteParams(attachmentsSql.params));
    return [projectRows, attachmentRows];
  });

  dbState.select.mockImplementationOnce(async (statement) => {
    const query = statement.toSQL();
    const params = toSqliteParams(query.params);
    capturedAccountsQuery = { ...query, params };
    return sqlite
      .prepare(query.sql)
      .all(...params)
      .map((row) => ({
        id: String(row.id),
        name: String(row.name),
        email: String(row.email),
        role: row.role === null ? null : String(row.role),
        banned: row.banned === null ? null : Boolean(row.banned),
      }));
  });

  try {
    const catalog = await listProjects();
    assert.ok(capturedProjectsQuery);
    const projectsPlan = sqlite
      .prepare(`EXPLAIN QUERY PLAN ${capturedProjectsQuery.sql}`)
      .all(...capturedProjectsQuery.params) as PlanRow[];
    assert.ok(
      projectsPlan.some((row) =>
        row.detail.includes(
          "SEARCH course_project USING INDEX course_project_deleted_index_idx (deleted=?)",
        ),
      ),
      `Expected index search in listProjects query plan, got: ${JSON.stringify(projectsPlan)}`,
    );
    assert.ok(
      projectsPlan.every((row) => !row.detail.includes("TEMP B-TREE")),
      `Unexpected TEMP B-TREE in listProjects query plan: ${JSON.stringify(projectsPlan)}`,
    );
    assert.deepEqual(
      catalog.map((item) => ({ id: item.id, index: item.index })),
      [
        { id: "proj-3", index: 1 },
        { id: "proj-4", index: 2 },
      ],
    );

    const accounts = await listAccounts();
    assert.ok(capturedAccountsQuery);
    const accountsPlan = sqlite
      .prepare(`EXPLAIN QUERY PLAN ${capturedAccountsQuery.sql}`)
      .all(...capturedAccountsQuery.params) as PlanRow[];
    assert.ok(
      accountsPlan.some((row) =>
        row.detail.includes("SEARCH user USING INDEX user_deleted_createdAt_idx (deleted=?)"),
      ),
      `Expected index search in listAccounts query plan, got: ${JSON.stringify(accountsPlan)}`,
    );
    assert.ok(
      accountsPlan.every((row) => !row.detail.includes("TEMP B-TREE")),
      `Unexpected TEMP B-TREE in listAccounts query plan: ${JSON.stringify(accountsPlan)}`,
    );
    assert.deepEqual(
      accounts.map((account) => account.id),
      ["u-2", "u-3", "u-1"],
    );
  } finally {
    sqlite.close();
  }
});

test("cleanupExpiredAuthRecords and cascade delete use expiresAt and user_id indexes", async () => {
  const sqlite = createMigratedDb();
  const capturedBatches: unknown[][] = [];
  dbState.batch.mockImplementationOnce(async (statements) => {
    capturedBatches.push(statements);
    return [{}, {}];
  });

  try {
    const cutoffMs = 5_000;
    await cleanupExpiredAuthRecords(cutoffMs);
    assert.strictEqual(capturedBatches.length, 1);
    assert.deepEqual(
      capturedBatches[0].map((stmt) => (stmt as { kind: string; table: unknown }).table),
      [sessionTable, verificationTable],
    );

    const sessionPlan = sqlite
      .prepare("EXPLAIN QUERY PLAN DELETE FROM session WHERE expiresAt < ?")
      .all(cutoffMs) as PlanRow[];
    assert.ok(
      sessionPlan.some(
        (row) =>
          row.detail.includes("SEARCH session") && row.detail.includes("session_expiresAt_idx"),
      ),
      `Expected session_expiresAt_idx in delete plan, got: ${JSON.stringify(sessionPlan)}`,
    );

    const verificationPlan = sqlite
      .prepare("EXPLAIN QUERY PLAN DELETE FROM verification WHERE expiresAt < ?")
      .all(cutoffMs) as PlanRow[];
    assert.ok(
      verificationPlan.some(
        (row) =>
          row.detail.includes("SEARCH verification") &&
          row.detail.includes("verification_expiresAt_idx"),
      ),
      `Expected verification_expiresAt_idx in delete plan, got: ${JSON.stringify(verificationPlan)}`,
    );

    const versionPlan = sqlite
      .prepare("EXPLAIN QUERY PLAN DELETE FROM design_version WHERE user_id = ?")
      .all("u-1") as PlanRow[];
    assert.ok(
      versionPlan.some(
        (row) =>
          row.detail.includes("SEARCH design_version") &&
          row.detail.includes("design_version_user_id_idx"),
      ),
      `Expected design_version_user_id_idx in cascade plan, got: ${JSON.stringify(versionPlan)}`,
    );

    sqlite
      .prepare(
        "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, role, deleted) VALUES (?, ?, ?, 0, ?, ?, ?, 0)",
      )
      .run("u-1", "Student", "student@example.com", 1000, 1000, "user");
    sqlite
      .prepare(
        "INSERT INTO session (id, expiresAt, token, createdAt, updatedAt, userId) VALUES (?, ?, ?, 1000, 1000, ?)",
      )
      .run("s-expired", 2000, "tok-exp", "u-1");
    sqlite
      .prepare(
        "INSERT INTO session (id, expiresAt, token, createdAt, updatedAt, userId) VALUES (?, ?, ?, 1000, 1000, ?)",
      )
      .run("s-active", 9000, "tok-act", "u-1");
    sqlite
      .prepare(
        "INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, 1000, 1000)",
      )
      .run("v-expired", "id1", "val1", 3000);
    sqlite
      .prepare(
        "INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, 1000, 1000)",
      )
      .run("v-active", "id2", "val2", 8000);

    sqlite.prepare("DELETE FROM session WHERE expiresAt < ?").run(cutoffMs);
    sqlite.prepare("DELETE FROM verification WHERE expiresAt < ?").run(cutoffMs);

    assert.deepEqual(sqlite.prepare("SELECT id FROM session").all(), [{ id: "s-active" }]);
    assert.deepEqual(sqlite.prepare("SELECT id FROM verification").all(), [{ id: "v-active" }]);
  } finally {
    sqlite.close();
  }
});

test("group_workspaces_only and project_modes migrations restore personal workspaces and subjects cleanly", () => {
  const migration10Assertions: Record<string, unknown> = {};
  const sqlite = createMigratedDb((database, tag) => {
    if (tag.startsWith("20261206114737_")) {
      database.exec(`
        INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,role,deleted) VALUES
          ('admin-1','Admin','admin@example.com',0,100,100,'admin',0),
          ('s1','Alice','a1@example.com',0,101,101,'user',0),
          ('s2','Alice','a2@example.com',0,102,102,'user',0),
          ('s3','Bob','bob@example.com',0,103,103,'user',0),
          ('s4','Carol','carol@example.com',0,104,104,'user',0);
        INSERT INTO course_project (id,project_index,data,created_by,created_at,deleted) VALUES
          ('proj-1',1,'{"id":"proj-1","title":"One","revision":1}','admin-1',100,0),
          ('proj-del',0,'{"id":"proj-del","title":"Deleted","revision":1}','admin-1',100,1);
        INSERT INTO course_group (id,name) VALUES ('group-bob','Bob Team');
        INSERT INTO group_member (user_id,group_id) VALUES ('s3','group-bob');
        INSERT INTO design_version (id,project_id,user_id,version,edited_at,checkpoint,changed_fields) VALUES
          ('dv-s1','proj-1','s1',1,1001,1,1),
          ('dv-s2','proj-1','s2',1,1002,1,1),
          ('dv-s3','proj-1','s3',1,1003,1,1);
        INSERT INTO design_version_part (id,part,content) VALUES
          ('dv-s1',0,'{"designDoc":"s1"}'),
          ('dv-s2',0,'{"designDoc":"s2"}'),
          ('dv-s3',0,'{"designDoc":"s3"}');
        INSERT INTO personal_workspace (revision,project_id,user_id,updated_at,history_version) VALUES
          ('rev-adm','proj-1','admin-1',1000,0),
          ('rev-s1','proj-1','s1',1001,1),
          ('rev-s2','proj-1','s2',1002,1),
          ('rev-s3','proj-1','s3',1003,1);
        INSERT INTO personal_workspace_part (revision,part,content) VALUES
          ('rev-adm',0,'{"designDoc":"admin"}'),
          ('rev-s1',0,'{"designDoc":"s1"}'),
          ('rev-s2',0,'{"designDoc":"s2"}'),
          ('rev-s3',0,'{"designDoc":"s3"}');
        INSERT INTO workspace_editor (project_id,owner_id,editor_id) VALUES ('proj-1','s1','s2');
      `);
    } else if (tag.startsWith("20261208170000_")) {
      migration10Assertions.hasEditor = database
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace_editor'")
        .get();
      migration10Assertions.groups = database
        .prepare("SELECT id, name FROM course_group ORDER BY id")
        .all();
      migration10Assertions.accountSubjects = database
        .prepare("SELECT id FROM workspace_subject WHERE account_id IS NOT NULL ORDER BY id")
        .all();
    }
  });

  try {
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
    assert.isUndefined(migration10Assertions.hasEditor);
    const m10Groups = migration10Assertions.groups as Array<{ id: string; name: string }>;
    assert.deepEqual(
      m10Groups.map((g) => g.id),
      ["group-bob", "group-migrated-s1", "group-migrated-s2"],
    );
    assert.notStrictEqual(m10Groups[1].name, m10Groups[2].name);
    assert.deepEqual(
      (migration10Assertions.accountSubjects as Array<{ id: string }>).map((s) => s.id),
      ["admin-1"],
    );

    const projectModes = sqlite
      .prepare("SELECT id, json_extract(data, '$.mode') AS mode FROM course_project ORDER BY id")
      .all() as Array<{ id: string; mode: string }>;
    assert.deepEqual(
      projectModes.map((p) => ({ ...p })),
      [
        { id: "proj-1", mode: "personal" },
        { id: "proj-del", mode: "personal" },
      ],
    );

    const groups = sqlite.prepare("SELECT id FROM course_group ORDER BY id").all() as Array<{
      id: string;
    }>;
    assert.deepEqual(
      groups.map((g) => g.id),
      ["group-bob"],
    );

    const memberships = sqlite
      .prepare("SELECT user_id, group_id FROM group_member ORDER BY user_id")
      .all() as Array<{ user_id: string; group_id: string }>;
    assert.deepEqual(
      memberships.map((m) => ({ ...m })),
      [{ user_id: "s3", group_id: "group-bob" }],
    );

    const workspaces = sqlite
      .prepare(
        "SELECT revision, user_id, updated_at, history_version FROM personal_workspace ORDER BY revision",
      )
      .all() as Array<{
      revision: string;
      user_id: string;
      updated_at: number;
      history_version: number;
    }>;
    assert.deepEqual(
      workspaces.map((w) => ({ ...w })),
      [
        { revision: "rev-adm", user_id: "admin-1", updated_at: 1000, history_version: 0 },
        { revision: "rev-s1", user_id: "s1", updated_at: 1001, history_version: 1 },
        { revision: "rev-s2", user_id: "s2", updated_at: 1002, history_version: 1 },
        { revision: "rev-s3", user_id: "s3", updated_at: 1003, history_version: 1 },
      ],
    );

    const versions = sqlite
      .prepare("SELECT id, user_id FROM design_version ORDER BY id")
      .all() as Array<{ id: string; user_id: string }>;
    assert.deepEqual(
      versions.map((v) => ({ ...v })),
      [
        { id: "dv-s1", user_id: "s1" },
        { id: "dv-s2", user_id: "s2" },
        { id: "dv-s3", user_id: "s3" },
      ],
    );

    const accountSubjects = sqlite
      .prepare("SELECT id FROM workspace_subject WHERE account_id IS NOT NULL ORDER BY id")
      .all() as Array<{ id: string }>;
    assert.deepEqual(
      accountSubjects.map((s) => s.id),
      ["admin-1", "s1", "s2", "s3", "s4"],
    );

    sqlite
      .prepare(
        "INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,role,deleted) VALUES ('s5','Dan','dan@example.com',0,200,200,'user',0)",
      )
      .run();
    assert.deepEqual(
      {
        ...(sqlite
          .prepare("SELECT id, account_id FROM workspace_subject WHERE id = 's5'")
          .get() as object),
      },
      { id: "s5", account_id: "s5" },
    );

    assert.throws(() => {
      sqlite
        .prepare("UPDATE course_project SET data = ? WHERE id = 'proj-1'")
        .run(JSON.stringify({ id: "proj-1", title: "One", revision: 2, mode: "group" }));
    }, /project_revision_conflict/);
    assert.throws(() => {
      sqlite
        .prepare("UPDATE course_project SET data = ? WHERE id = 'proj-1'")
        .run(JSON.stringify({ id: "proj-1", title: "One", revision: 2 }));
    }, /project_revision_conflict/);
  } finally {
    sqlite.close();
  }
});

test("only current student rosters reserve group names across migration, rename and reuse", () => {
  const sqlite = createMigratedDb((database, tag) => {
    if (!tag.startsWith("20261216080552_")) return;
    database.exec(`
      INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,role,deleted) VALUES
        ('a','A','a@example.test',0,1,1,'user',0),
        ('b','B','b@example.test',0,1,1,NULL,0),
        ('c','C','c@example.test',0,1,1,'user',0);
      INSERT INTO course_group VALUES ('old','Alpha'),('live','Beta');
      INSERT INTO group_member VALUES ('a','live'),('b','live');
    `);
  });
  try {
    assert.deepEqual(getIndexColumns(sqlite, "course_group", "course_group_name_idx"), {
      unique: false,
      partial: false,
      columns: ["name"],
    });
    const owners = (name: string) =>
      sqlite
        .prepare("SELECT id FROM active_course_group WHERE name = ?")
        .all(name)
        .map((row) => row.id);
    assert.deepEqual(owners("Alpha"), []);
    assert.deepEqual(owners("Beta"), ["live"]);
    sqlite.exec(`
      INSERT INTO course_group VALUES ('new','Alpha');
      INSERT INTO group_member VALUES ('c','new');
      DELETE FROM group_member WHERE user_id='a';
    `);
    assert.throws(
      () => sqlite.exec("UPDATE course_group SET name='Beta' WHERE id='new'"),
      /group_name_conflict/,
    );
    assert.throws(
      () => sqlite.exec("INSERT INTO group_member VALUES ('a','old')"),
      /group_name_conflict/,
    );
    sqlite.exec(`
      DELETE FROM group_member WHERE user_id='b';
      UPDATE course_group SET name='Beta' WHERE id='new';
    `);
    assert.deepEqual(owners("Beta"), ["new"]);
    assert.deepEqual(owners("Alpha"), []);
    assert.equal(
      sqlite.prepare("SELECT name FROM course_group WHERE id='live'").get()?.name,
      "Beta",
    );
    assert.equal(
      sqlite.prepare("SELECT COUNT(*) AS n FROM workspace_subject WHERE group_id IS NOT NULL").get()
        ?.n,
      3,
    );
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    sqlite.close();
  }
});

test("restoring a student cannot revive a group whose name has been reclaimed", () => {
  const sqlite = createMigratedDb();
  try {
    sqlite.exec(`
      INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,role,deleted) VALUES
        ('a','A','a@example.test',0,1,1,'user',0),
        ('b','B','b@example.test',0,1,1,'user',0),
        ('c','C','c@example.test',0,1,1,'user',0);
      INSERT INTO course_group VALUES ('old','Alpha'),('other','Beta');
      INSERT INTO group_member VALUES ('a','old'),('b','old'),('c','other');
      UPDATE user SET role='admin' WHERE id='a';
      UPDATE user SET deleted=1 WHERE id='b';
      UPDATE course_group SET name='Alpha' WHERE id='other';
      UPDATE user SET role='user' WHERE id='a';
      UPDATE user SET deleted=0 WHERE id='b';
    `);
    assert.deepEqual(
      sqlite
        .prepare("SELECT id FROM active_course_group")
        .all()
        .map((row) => row.id),
      ["other"],
    );
    assert.deepEqual(
      sqlite
        .prepare("SELECT user_id FROM group_member")
        .all()
        .map((row) => row.user_id),
      ["c"],
    );
    assert.equal(
      sqlite.prepare("SELECT name FROM course_group WHERE id='old'").get()?.name,
      "Alpha",
    );
  } finally {
    sqlite.close();
  }
});
