import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFileSync, unlinkSync } from "node:fs";

import { hashPassword } from "better-auth/crypto";

// Run against a local Void dev server with its local D1 migrations applied.
const base = "http://127.0.0.1:" + (Number(process.env.WORKSPACE_TEST_PORT) || 5173);
const accounts = Array.from({ length: 3 }, (_, index) => {
  const id = randomUUID();
  return {
    id,
    email: id + "@example.test",
    password: randomUUID().slice(0, 16),
    role: index === 2 ? "admin" : "user",
  };
});
const testProjectIds = [randomUUID(), randomUUID()];
const personalProjectId = randomUUID();
const sqlFile = ".void/test-workspace-" + randomUUID() + ".sql";
function executeLocal(sql) {
  writeFileSync(sqlFile, sql, { mode: 0o600 });
  try {
    execFileSync(
      process.execPath,
      ["node_modules/void/dist/cli/cli.mjs", "db", "execute", "--file", sqlFile],
      { stdio: "ignore" },
    );
  } finally {
    unlinkSync(sqlFile);
  }
}
const groupIds = new Map();
const groupName = (account) => "Test-" + account.id;
function request(path, cookie, method = "GET", body, accountId) {
  if (method === "PUT" && path.endsWith("/workspace") && groupIds.has(accountId))
    path += "?groupId=" + groupIds.get(accountId);
  const headers = { Origin: base, Cookie: cookie, "Content-Type": "application/json" };
  if (accountId) headers["X-Workspace-Account"] = accountId;
  return fetch(base + path, { method, headers, body: JSON.stringify(body) });
}
async function login({ email, password }) {
  const response = await request("/api/auth/sign-in/email", "", "POST", { email, password });
  assert.equal(response.status, 200);
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}
async function read(path, cookie) {
  const response = await request(path, cookie);
  assert.equal(response.status, 200);
  return response.json();
}
const timestamp = Date.now();
const setup = [];
for (const { id, email, password, role } of accounts) {
  const hash = await hashPassword(password);
  setup.push(
    `INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,role,banned,deleted) VALUES ('${id}','Workspace test','${email}',0,${timestamp},${timestamp},'${role}',0,0);`,
    `INSERT INTO account (id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES ('${randomUUID()}','${id}','credential','${id}','${hash}',${timestamp},${timestamp});`,
  );
}
for (const [offset, projectId] of testProjectIds.entries()) {
  const data = JSON.stringify({
    id: projectId,
    mode: "group",
    title: `Workspace test project ${offset + 1}`,
    dueDate: "",
    points: 100,
    content: "# Test",
  }).replace(/'/g, "''");
  setup.push(
    `INSERT INTO course_project (id,project_index,data,created_by,created_at,deleted) VALUES ('${projectId}',(SELECT COALESCE(MAX(project_index),0)+1 FROM course_project WHERE deleted=0),'${data}','${accounts[0].id}',${timestamp},0);`,
  );
}
{
  const data = JSON.stringify({
    id: personalProjectId,
    mode: "personal",
    title: "Workspace test personal project",
    dueDate: "",
    points: 100,
    content: "# Personal",
  }).replace(/'/g, "''");
  setup.push(
    `INSERT INTO course_project (id,project_index,data,created_by,created_at,deleted) VALUES ('${personalProjectId}',(SELECT COALESCE(MAX(project_index),0)+1 FROM course_project WHERE deleted=0),'${data}','${accounts[0].id}',${timestamp},0);`,
  );
}
try {
  executeLocal(setup.join("\n"));
  const [first, second] = accounts;
  const firstCookie = await login(first);
  const secondCookie = await login(second);
  assert.equal((await read("/api/session", firstCookie)).user.id, first.id);
  const [path, otherProject] = testProjectIds.map(
    (id) => "/api/projects/" + encodeURIComponent(id) + "/workspace",
  );
  assert.equal((await read(path, firstCookie)).groupRequired, true);
  assert.equal((await request(path, firstCookie, "PUT", {}, first.id)).status, 403);
  for (const [student, cookie] of [
    [first, firstCookie],
    [second, secondCookie],
  ]) {
    const response = await request(
      "/api/groups",
      cookie,
      "POST",
      { name: groupName(student) },
      student.id,
    );
    assert.equal(response.status, 200);
    groupIds.set(student.id, (await response.json()).myGroupId);
  }
  assert.deepEqual(await read(path, firstCookie), {
    accountId: groupIds.get(first.id),
    groupId: groupIds.get(first.id),
    groupName: groupName(first),
    revision: null,
    updatedAt: null,
    draft: null,
  });
  const hugeNodes = Array.from({ length: 250 }, (_, index) => ({
    id: `node-${index}`,
    kind: "system",
    label: `API ${index}`,
    category: "",
    parentId: null,
    description: "架構📚".repeat(500),
    technology: "",
    x: index * 100,
    y: 50,
  }));
  const draft = {
    designDoc: "# 我的 README\n測試",
    model: {
      format: "cap-c4",
      version: 1,
      nodes: hugeNodes,
      relationships: [
        { id: "ab", source: "node-0", target: "node-1", label: "writes", technology: "SQL" },
      ],
    },
    repoUrl: "https://github.com/example/first",
  };
  const save = (cookie, account, revision, value) =>
    request(path, cookie, "PUT", { revision, draft: value }, account.id);
  assert.equal((await save(firstCookie, first, randomUUID(), draft)).status, 409);
  const response = await save(firstCookie, first, null, draft);
  assert.equal(response.status, 200, (await response.clone().text()).slice(0, 500));
  const { revision, updatedAt } = await response.json();
  assert.equal(typeof updatedAt, "number");
  assert.ok(updatedAt > 0);
  assert.equal(
    (await save(firstCookie, first, revision, { ...draft, designDoc: "x".repeat(100_001) })).status,
    400,
  );
  const oversizedNodes = Array.from({ length: 501 }, (_, index) => ({
    id: `over-${index}`,
    kind: "system",
    label: "Node",
    category: "",
    parentId: null,
    description: "",
    technology: "",
    x: 0,
    y: 0,
  }));
  assert.equal(
    (
      await save(firstCookie, first, revision, {
        designDoc: "",
        model: { format: "cap-c4", version: 1, nodes: oversizedNodes, relationships: [] },
        repoUrl: "",
      })
    ).status,
    400,
  );
  assert.deepEqual((await read(path, firstCookie)).draft, draft);
  assert.equal((await read(path, secondCookie)).draft, null);
  assert.equal((await read(otherProject, firstCookie)).draft, null);
  const empty = {
    designDoc: "",
    model: { format: "cap-c4", version: 1, nodes: [], relationships: [] },
    repoUrl: "",
  };
  assert.equal((await save(secondCookie, second, null, empty)).status, 200);
  assert.deepEqual((await read(path, secondCookie)).draft, empty);
  assert.equal((await request("/api/auth/sign-out", firstCookie, "POST", {})).status, 200);
  const restored = await login(first);
  assert.deepEqual((await read(path, restored)).draft, draft);
  const concurrentDrafts = ["First tab", "Second tab"].map((designDoc) => ({
    ...empty,
    designDoc,
  }));
  const writes = await Promise.all(
    concurrentDrafts.map((value) => save(restored, first, revision, value)),
  );
  assert.deepEqual(
    writes.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  );
  assert.deepEqual(
    (await read(path, restored)).draft,
    concurrentDrafts[writes.findIndex((r) => r.ok)],
  );
  assert.deepEqual((await read(path, secondCookie)).draft, empty);
  const adminCookie = await login(accounts[2]);
  const history = (workspace, account) =>
    workspace.replace(/workspace$/, "design-history") +
    "?groupId=" +
    (groupIds.get(account.id) ?? account.id);
  const url = history(path, first);
  assert.equal((await request(workspaceUrlUserId(path, first.id), adminCookie)).status, 400);
  assert.equal((await request(url, restored)).status, 403);
  assert.equal((await request(url + "&version=1", secondCookie)).status, 403);
  assert.equal((await request(url + "&changesAfter=0", restored)).status, 403);
  assert.deepEqual(await read(history(otherProject, first), adminCookie), { total: 0 });
  assert.deepEqual(await read(history(path, second), adminCookie), { total: 0 });
  assert.deepEqual(await read(url, adminCookie), { total: 2 });
  const initial = await read(url + "&version=1", adminCookie);
  assert.equal(initial.designDoc, draft.designDoc);
  assert.deepEqual(initial.model, draft.model);
  assert.equal(initial.repoUrl, undefined);
  const head = await read(path, restored);
  const batch = {
    revision: head.revision,
    writeId: randomUUID(),
    draft: { ...empty, designDoc: "定稿📚" },
    earlier: [{ designDoc: "刪改中📚" }, { designDoc: "初稿📚" }],
  };
  const batchWrite = () => request(path, restored, "PUT", batch, first.id);
  const [accepted, duplicate] = await Promise.all([batchWrite(), batchWrite()]);
  assert.equal(accepted.status, 200);
  const receipt = await accepted.json();
  assert.deepEqual(await duplicate.json(), receipt);
  assert.deepEqual(await (await batchWrite()).json(), receipt);
  assert.deepEqual(await read(url, adminCookie), { total: 5 });
  for (const [i, doc] of ["初稿📚", "刪改中📚", "定稿📚"].entries()) {
    const item = await read(url + "&version=" + (i + 3), adminCookie);
    assert.equal(item.designDoc, doc);
    assert.deepEqual(item.model, empty.model);
  }
  assert.equal(
    (await save(restored, first, receipt.revision, { ...batch.draft, repoUrl: "owner/repo" }))
      .status,
    200,
  );
  assert.deepEqual(await read(url, adminCookie), { total: 5 });
  assert.equal((await request(url + "&version=6", adminCookie)).status, 404);
  // Cross the periodic checkpoint while editing labels, geometry and relationships,
  // then revisit each state in reverse order, including returns to the empty graph.
  let parent = (await read(path, restored)).revision;
  const versions = Array.from({ length: 36 }, (_, i) => ({
    ...empty,
    designDoc: "反覆修訂📚" + (i === 27 ? 26 : i),
    model:
      i % 3 === 0
        ? empty.model
        : {
            ...draft.model,
            nodes: hugeNodes
              .slice(0, 2)
              .map((node) => ({ ...node, label: node.id + i, x: node.x + i })),
            relationships: draft.model.relationships.map((edge) => ({
              ...edge,
              label: "呼叫 " + i,
            })),
          },
  }));
  for (let offset = 0; offset < versions.length; offset += 12) {
    const group = versions.slice(offset, offset + 12);
    const response = await request(
      path,
      restored,
      "PUT",
      {
        revision: parent,
        draft: group.at(-1),
        earlier: group.slice(0, -1).reverse(),
      },
      first.id,
    );
    assert.equal(response.status, 200);
    parent = (await response.json()).revision;
  }
  assert.deepEqual(await read(url, adminCookie), { total: 41 });
  for (let i = versions.length - 1; i >= 0; i--) {
    const item = await read(url + "&version=" + (i + 6), adminCookie);
    assert.equal(item.designDoc, versions[i].designDoc);
    assert.deepEqual(item.model, versions[i].model);
  }
  // Same model with a different property order and timestamp, repeated in a single batch.
  const last = versions.at(-1);
  const copied = { ...last, model: Object.fromEntries(Object.entries(last.model).reverse()) };
  const repeat = await request(
    path,
    restored,
    "PUT",
    {
      revision: parent,
      draft: copied,
      editedAt: 1234,
      earlier: [{ ...copied, editedAt: 1233 }],
    },
    first.id,
  );
  assert.equal(repeat.status, 200);
  assert.deepEqual(await read(url, adminCookie), { total: 41 });
  // Clear and restore just the model. Returning to an earlier state is still an edit.
  const undo = await request(
    path,
    restored,
    "PUT",
    {
      revision: (await repeat.json()).revision,
      earlier: [{ model: empty.model }],
      draft: last,
    },
    first.id,
  );
  assert.equal(undo.status, 200);
  assert.deepEqual(await read(url, adminCookie), { total: 43 });
  const all = Array.from({ length: 43 }, (_, i) => i + 1);
  const expected = {
    readme: all.filter((v) => v !== 33 && v <= 41),
    diagram: all.filter((v) => v <= 2 || v >= 7),
  };
  const changes = (after) => read(url + "&changesAfter=" + after, adminCookie);
  assert.deepEqual(await changes(0), { ...expected, next: null });
  // Exercise old full checkpoints without change flags, including a C4-only checkpoint.
  executeLocal(
    `UPDATE design_version SET changed_fields=NULL WHERE project_id='${testProjectIds[0]}' AND user_id='${groupIds.get(first.id)}' AND checkpoint=1;`,
  );
  const paged = { readme: [], diagram: [] };
  let after = 0;
  do {
    const page = await changes(after);
    const summary = await read(url + "&sessionsAfter=" + after, adminCookie);
    assert.equal(summary.next, page.next);
    assert.equal(summary.sessions.length, 1);
    assert.equal(summary.sessions[0].editingSession, null);
    for (const tab of ["readme", "diagram"]) {
      const versions = page[tab];
      if (!versions.length) {
        assert.equal(summary.sessions[0][tab], null);
      } else {
        const entry = summary.sessions[0][tab];
        assert.equal(entry.firstVersion, versions[0]);
        assert.equal(entry.version, versions.at(-1));
        assert.equal(entry.count, versions.length);
        assert.equal(typeof entry.startedAt, "number");
        assert.equal(typeof entry.endedAt, "number");
        assert.ok(entry.startedAt <= entry.endedAt);
      }
    }
    paged.readme.push(...page.readme);
    paged.diagram.push(...page.diagram);
    assert.ok(page.next === null || page.next > after);
    after = page.next;
  } while (after !== null);
  assert.deepEqual(paged, expected);
  // The legacy importer also kept an initial checkpoint for completely empty workspaces.
  executeLocal(`
    INSERT INTO design_version (id,project_id,user_id,version,edited_at,checkpoint)
      SELECT revision,project_id,user_id,1,updated_at,1 FROM personal_workspace
      WHERE user_id='${groupIds.get(second.id)}' AND project_id='${testProjectIds[0]}';
    INSERT INTO design_version_part (id,part,content)
      SELECT p.revision,p.part,p.content FROM personal_workspace_part p JOIN design_version v
      ON v.id=p.revision WHERE v.user_id='${groupIds.get(second.id)}' AND v.project_id='${testProjectIds[0]}';
  `);
  assert.deepEqual(await read(history(path, second) + "&changesAfter=0", adminCookie), {
    readme: [],
    diagram: [],
    next: null,
  });
  assert.deepEqual(await read(history(otherProject, first) + "&changesAfter=0", adminCookie), {
    readme: [],
    diagram: [],
    next: null,
  });
  assert.equal((await request(url + "&changesAfter=-1", adminCookie)).status, 400);
  assert.equal((await request(url + "&version=0", adminCookie)).status, 400);
  assert.equal((await request(history(path, accounts[2]), adminCookie)).status, 404);
  // Reproduce an archive left behind by a pre-history writer. The length change
  // before the coordinates makes the old character splice unusable on version 43.
  const legacy = structuredClone(last);
  legacy.model.nodes[0].label = "舊儲存流程留下的長標籤📚";
  const current = await read(path, restored);
  const originalTime = current.updatedAt - 1;
  executeLocal(`
    UPDATE personal_workspace_part SET content='${JSON.stringify(legacy).replaceAll("'", "''")}'
      WHERE revision='${current.revision}' AND part=0;
    UPDATE personal_workspace SET updated_at=${originalTime}, history_version=NULL WHERE revision='${current.revision}';
  `);
  const moved = structuredClone(legacy);
  moved.model.nodes[0].x += 110.125;
  const edit = {
    revision: current.revision,
    draft: moved,
    editedAt: originalTime + 1,
    writeId: randomUUID(),
  };
  const repaired = await request(path, restored, "PUT", edit, first.id);
  assert.equal(repaired.status, 200);
  assert.deepEqual(
    await (await request(path, restored, "PUT", edit, first.id)).json(),
    await repaired.json(),
  );
  for (const [i, state] of [legacy, moved].entries()) {
    assert.deepEqual(await read(url + "&version=" + (44 + i), adminCookie), {
      version: 44 + i,
      editedAt: originalTime + i,
      designDoc: state.designDoc,
      model: state.model,
    });
  }
  assert.deepEqual(await changes(43), { readme: [], diagram: [44, 45], next: null });
  assert.deepEqual(await read(url, adminCookie), { total: 45 });
  // A damaged historical model must not be used as the base of the next splice.
  executeLocal(`UPDATE design_version_part SET content='{"model":[0,1,"!"]}'
    WHERE id=(SELECT id FROM design_version WHERE project_id='${testProjectIds[0]}'
      AND user_id='${groupIds.get(first.id)}' AND version=45) AND part=0;`);
  const intact = await read(path, restored);
  const repoOnly = { ...moved, repoUrl: "owner/recovered" };
  const reanchored = await save(restored, first, intact.revision, repoOnly);
  assert.equal(reanchored.status, 200);
  assert.deepEqual(await read(url + "&version=46", adminCookie), {
    version: 46,
    editedAt: intact.updatedAt,
    designDoc: moved.designDoc,
    model: moved.model,
  });
  assert.deepEqual(await changes(45), { readme: [], diagram: [46], next: null });
  const unchanged = await save(restored, first, (await reanchored.json()).revision, repoOnly);
  assert.equal(unchanged.status, 200);
  assert.deepEqual(await read(url, adminCookie), { total: 46 });
  const recovered = await read(url + "&sessionsAfter=43", adminCookie);
  assert.deepEqual(
    recovered.sessions.map((session) => session.editor?.id ?? null),
    [null, first.id, null],
  );
  assert.equal(recovered.members, undefined);
  // Cross a ten-minute gap within the same editing session, then reopen immediately.
  const groupedUrl = history(otherProject, first);
  const visit = randomUUID();
  const newVisit = randomUUID();
  const minute = 60_000;
  const start = Date.now() - 60 * minute;
  const time = (minutes) => start + minutes * minute;
  const firstText = { ...empty, designDoc: "# 初稿" };
  const withNode = { ...firstText, model: { ...empty.model, nodes: [hugeNodes[0]] } };
  const finalText = { ...withNode, designDoc: "# 第一階段定稿" };
  const nextText = { ...finalText, designDoc: "# 第二階段" };
  const cleared = { ...nextText, model: empty.model };
  let parentRevision = null;
  for (const [editingSession, group] of [
    [
      visit,
      [
        [0, firstText],
        [9, withNode],
      ],
    ],
    [
      visit,
      [
        [18, finalText],
        [28, nextText],
      ],
    ],
    [newVisit, [[28, cleared]]],
  ]) {
    const [lastTime, draft] = group.at(-1);
    const body = {
      revision: parentRevision,
      editingSession,
      writeId: randomUUID(),
      editedAt: time(lastTime),
      draft,
      earlier: group
        .slice(0, -1)
        .reverse()
        .map(([at, value]) => ({ ...value, editedAt: time(at) })),
    };
    const put = () => request(otherProject, restored, "PUT", body, first.id);
    const saved = await put();
    assert.equal(saved.status, 200);
    const receipt = await saved.json();
    assert.deepEqual(await (await put()).json(), receipt);
    parentRevision = receipt.revision;
  }
  const sessions = await read(groupedUrl + "&sessionsAfter=0", adminCookie);
  const editor = { id: first.id, name: "Workspace test" };
  assert.deepEqual(sessions, {
    members: [editor],
    sessions: [
      {
        editor,
        editingSession: visit,
        startedAt: time(0),
        endedAt: time(18),
        readme: { firstVersion: 1, version: 3, count: 2, startedAt: time(0), endedAt: time(18) },
        diagram: { firstVersion: 2, version: 2, count: 1, startedAt: time(9), endedAt: time(9) },
      },
      {
        editor,
        editingSession: visit,
        startedAt: time(28),
        endedAt: time(28),
        readme: { firstVersion: 4, version: 4, count: 1, startedAt: time(28), endedAt: time(28) },
        diagram: null,
      },
      {
        editor,
        editingSession: newVisit,
        startedAt: time(28),
        endedAt: time(28),
        readme: null,
        diagram: { firstVersion: 5, version: 5, count: 1, startedAt: time(28), endedAt: time(28) },
      },
    ],
    next: null,
  });
  for (const [i, draft] of [firstText, withNode, finalText, nextText, cleared].entries()) {
    const version = await read(groupedUrl + "&version=" + (i + 1), adminCookie);
    assert.equal(version.designDoc, draft.designDoc);
    assert.deepEqual(version.model, draft.model);
  }
  assert.equal((await request(groupedUrl + "&sessionsAfter=0", restored)).status, 403);
  assert.equal(
    (await request(groupedUrl + "&sessionsAfter=0&changesAfter=0", adminCookie)).status,
    400,
  );
  assert.deepEqual(await read(history(path, second) + "&sessionsAfter=0", adminCookie), {
    members: [{ id: second.id, name: "Workspace test" }],
    sessions: [],
    next: null,
  });
  assert.equal(
    (
      await request(
        otherProject,
        restored,
        "PUT",
        {
          revision: parentRevision,
          draft: cleared,
          editingSession: 123,
        },
        first.id,
      )
    ).status,
    400,
  );
  await checkGroups(otherProject, path, restored, secondCookie, adminCookie);
  await checkPersonalProject(
    "/api/projects/" + encodeURIComponent(personalProjectId) + "/workspace",
    restored,
    secondCookie,
    adminCookie,
  );
  executeLocal(`UPDATE course_project SET deleted=1 WHERE id='${testProjectIds[0]}';`);
  assert.equal((await request(url, adminCookie)).status, 404);
  console.log(
    "Passed course group membership, shared workspaces, isolation after leaving, recovery across 46 versions, and session comparisons over five individually readable edits.",
  );
} finally {
  const [first, second] = accounts;
  // Clean up even when the creation response failed to identify the new group.
  executeLocal(
    `DELETE FROM course_group WHERE name IN ('${groupName(first)}', '${groupName(second)}', 'Renamed-${second.id}');
     DELETE FROM course_project WHERE id IN ('${testProjectIds[0]}', '${testProjectIds[1]}', '${personalProjectId}');
     DELETE FROM user WHERE id IN ('${first.id}', '${second.id}', '${accounts[2].id}');`,
  );
}

function workspaceUrlUserId(workspace, userId) {
  return workspace.replace(/workspace$/, "design-history") + "?userId=" + userId;
}

async function checkGroups(workspace, other, firstCookie, secondCookie, adminCookie) {
  const [first, second, admin] = accounts;
  const groupId = groupIds.get(first.id);
  const oldGroup = groupIds.get(second.id);
  const target = workspace + "?groupId=" + groupId;
  const join = () => request("/api/groups", secondCookie, "POST", { groupId }, second.id);
  const leave = (id) => request("/api/groups", secondCookie, "DELETE", { groupId: id }, second.id);
  assert.equal((await request("/groups", secondCookie)).status, 200);
  assert.equal((await request("/groups?project=" + testProjectIds[1], adminCookie)).status, 200);
  assert.equal((await request(target, secondCookie)).status, 404);
  assert.equal((await join()).status, 409);
  assert.equal(
    (await request("/api/groups", secondCookie, "POST", { name: groupName(first) }, second.id))
      .status,
    409,
  );
  assert.equal((await leave(oldGroup)).status, 200);
  assert.equal(
    (await request("/api/groups", secondCookie, "POST", { name: groupName(first) }, second.id))
      .status,
    409,
  );
  const joined = await Promise.all([join(), join()]);
  assert.deepEqual(new Set(joined.map((response) => response.status)), new Set([200, 409]));
  assert.equal((await read(other, secondCookie)).groupId, groupId);
  const snapshot = await read(workspace, secondCookie);
  assert.deepEqual(snapshot, await read(workspace, firstCookie));
  const history = target.replace("/workspace?", "/design-history?") + "&sessionsAfter=0";
  const beforeEdit = await read(history, adminCookie);
  assert.deepEqual(
    new Set(beforeEdit.members.map((member) => member.id)),
    new Set([first.id, second.id]),
  );
  assert.equal(
    beforeEdit.sessions.every((session) => session.editor.id === first.id),
    true,
  );
  assert.equal((await request(history, secondCookie)).status, 403);
  assert.equal(
    (
      await request(
        target + "&since=" + snapshot.revision,
        secondCookie,
        "GET",
        undefined,
        second.id,
      )
    ).status,
    204,
  );
  const update = {
    revision: snapshot.revision,
    draft: { ...snapshot.draft, designDoc: "小組共同編輯" },
    editorId: first.id,
    editingSession: beforeEdit.sessions.at(-1).editingSession,
    editedAt: beforeEdit.sessions.at(-1).endedAt,
    writeId: randomUUID(),
  };
  const put = () => request(target, secondCookie, "PUT", update, second.id);
  const accepted = await put();
  assert.equal(accepted.status, 200);
  assert.deepEqual(await (await put()).json(), await accepted.json());
  const afterEdit = await read(history, adminCookie);
  assert.deepEqual(afterEdit.sessions.slice(0, -1), beforeEdit.sessions);
  assert.deepEqual(afterEdit.sessions.at(-1).editor, { id: second.id, name: "Workspace test" });
  assert.equal(afterEdit.sessions.at(-1).readme.count, 1);
  assert.equal(afterEdit.sessions.at(-1).diagram, null);
  assert.equal((await read(workspace, firstCookie)).draft.designDoc, update.draft.designDoc);
  const catalog = await read("/api/projects?summary=1", secondCookie);
  assert.equal(catalog.groupId, groupId);
  assert.equal(catalog.groupSummary.myGroup.id, groupId);
  assert.equal(catalog.workspaceStatuses[testProjectIds[1]].hasWorkspace, true);
  assert.equal((await request(workspace + "?userId=" + second.id, adminCookie)).status, 400);
  assert.equal((await request(workspace + "?list=students", adminCookie)).status, 400);
  const groupList = await read(workspace + "?list=groups", adminCookie);
  assert.equal(groupList.groups.find((entry) => entry.id === groupId)?.hasWorkspace, true);
  assert.deepEqual(await read(target, adminCookie), await read(target, firstCookie));
  assert.equal((await request(workspace + "?archive=1", secondCookie)).status, 400);
  assert.equal(
    (await request(workspace + "?ownerId=" + first.id, secondCookie, "PUT", update, second.id))
      .status,
    403,
  );
  assert.equal(
    (await request("/api/groups", adminCookie, "POST", { groupId }, admin.id)).status,
    403,
  );
  assert.equal(
    (
      await request(
        "/api/groups",
        secondCookie,
        "PATCH",
        { groupId: oldGroup, name: "Blocked" },
        second.id,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await request(
        "/api/groups",
        adminCookie,
        "PATCH",
        { groupId: oldGroup, name: groupName(first) },
        admin.id,
      )
    ).status,
    409,
  );
  const renamedName = "Renamed-" + second.id;
  const renamedRes = await request(
    "/api/groups",
    adminCookie,
    "PATCH",
    { groupId: oldGroup, name: renamedName },
    admin.id,
  );
  assert.equal(renamedRes.status, 200);
  assert.equal(
    (await renamedRes.json()).groups.some((g) => g.id === oldGroup && g.name === renamedName),
    true,
  );
  assert.equal(
    (await request("/api/groups", adminCookie, "DELETE", { groupId: oldGroup }, admin.id)).status,
    200,
  );
  assert.equal(
    (await request("/api/groups", adminCookie, "DELETE", { groupId: oldGroup }, admin.id)).status,
    404,
  );
  executeLocal(
    `UPDATE course_project SET data=json_set(data, '$.revision', COALESCE(json_extract(data, '$.revision'),0)+1, '$.dueDate','2000-01-01 00:00') WHERE id='${testProjectIds[1]}'`,
  );
  assert.equal((await put()).status, 403);
  assert.equal((await leave(groupId)).status, 200);
  const afterLeave = await read(history, adminCookie);
  assert.deepEqual(afterLeave.members, [{ id: first.id, name: "Workspace test" }]);
  assert.deepEqual(afterLeave.sessions, afterEdit.sessions);
  assert.equal((await put()).status, 404);
  assert.equal((await request(target, secondCookie)).status, 404);
  assert.equal((await read(workspace, firstCookie)).draft.designDoc, update.draft.designDoc);

  const before = await read("/api/groups", secondCookie);
  assert.deepEqual(before.groups.find((group) => group.id === groupId).members, afterLeave.members);
  const roster = await read(
    "/api/projects/" + personalProjectId + "/workspace?list=students",
    adminCookie,
  );
  assert.equal(before.studentCount, roster.students.length);
  const lastLeave = await request("/api/groups", firstCookie, "DELETE", { groupId }, first.id);
  assert.equal(lastLeave.status, 200);
  const studentView = await lastLeave.json();
  assert.equal(studentView.myGroupId, null);
  assert.equal(studentView.studentCount, before.studentCount);
  assert.deepEqual(
    studentView.groups,
    before.groups.filter((group) => group.id !== groupId),
  );
  assert.deepEqual(await read("/api/groups", secondCookie), studentView);
  assert.equal((await join()).status, 404);
  assert.equal((await request(target, firstCookie)).status, 404);
  const studentCatalog = await read("/api/projects?summary=1", firstCookie);
  assert.equal(studentCatalog.groupSummary.groupCount, studentView.groups.length);
  assert.equal(studentCatalog.groupSummary.memberCount, catalog.groupSummary.memberCount - 2);
  assert.equal(studentCatalog.groupSummary.myGroup, null);

  const teacherView = await read("/api/groups", adminCookie);
  assert.equal(teacherView.studentCount, before.studentCount);
  assert.deepEqual(
    teacherView.groups.find((group) => group.id === groupId),
    {
      id: groupId,
      name: groupName(first),
      members: [],
    },
  );
  const teacherCatalog = await read("/api/projects?summary=1", adminCookie);
  assert.equal(teacherCatalog.groupSummary.groupCount, teacherView.groups.length);
  const retained = await read(workspace + "?list=groups", adminCookie);
  const archived = retained.groups.find((group) => group.id === groupId);
  assert.deepEqual(archived.members, []);
  assert.equal(archived.hasWorkspace, true);
  assert.deepEqual((await read(target, adminCookie)).draft, update.draft);
  const retainedHistory = await read(history, adminCookie);
  assert.deepEqual(retainedHistory.members, []);
  assert.deepEqual(retainedHistory.sessions, afterEdit.sessions);

  // Two ungrouped students race to reuse the name. The winner starts with a fresh subject.
  const name = groupName(first);
  const attempts = await Promise.all([
    request("/api/groups", firstCookie, "POST", { name }, first.id),
    request("/api/groups", secondCookie, "POST", { name }, second.id),
  ]);
  assert.deepEqual(
    attempts.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  );
  const winner = attempts.findIndex((response) => response.ok);
  const created = await attempts[winner].json();
  const newId = created.myGroupId;
  assert.match(newId, /^group-/);
  assert.notEqual(newId, groupId);
  const sameName = (directory) => directory.groups.filter((group) => group.name === name);
  assert.deepEqual(
    sameName(created).map((group) => group.id),
    [newId],
  );
  const fresh = await read(workspace, [firstCookie, secondCookie][winner]);
  assert.equal(fresh.groupId, newId);
  assert.equal(fresh.draft, null);
  assert.equal(fresh.revision, null);
  assert.equal((await request(target, [firstCookie, secondCookie][winner])).status, 404);
  const both = sameName(await read("/api/groups", adminCookie));
  assert.equal(both.length, 2);
  assert.deepEqual(both.find((group) => group.id === groupId).members, []);
  assert.equal(both.find((group) => group.id === newId).members[0].id, accounts[winner].id);
  assert.equal((await read(history.replace(groupId, newId), adminCookie)).sessions.length, 0);
  assert.deepEqual((await read(target, adminCookie)).draft, update.draft);
  assert.deepEqual(await read(history, adminCookie), retainedHistory);
}

async function checkPersonalProject(workspace, firstCookie, secondCookie, adminCookie) {
  const [first, second] = accounts;
  const groupId = groupIds.get(first.id);
  const initial = await read(workspace, firstCookie);
  assert.deepEqual(initial, {
    accountId: first.id,
    revision: null,
    updatedAt: null,
    draft: null,
  });
  const personalDraft = {
    designDoc: "# Personal Project README",
    repoUrl: "",
    model: { format: "cap-c4", version: 1, nodes: [], relationships: [] },
  };
  const putUrl = workspace;
  const headers = {
    Origin: base,
    Cookie: firstCookie,
    "Content-Type": "application/json",
    "X-Workspace-Account": first.id,
  };
  const saved = await fetch(base + putUrl, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      revision: null,
      draft: personalDraft,
      writeId: randomUUID(),
      editedAt: Date.now(),
    }),
  });
  assert.equal(saved.status, 200);
  const receipt = await saved.json();
  assert.equal(
    (
      await request(
        workspace + "?since=" + receipt.revision,
        firstCookie,
        "GET",
        undefined,
        first.id,
      )
    ).status,
    204,
  );
  assert.equal((await request(workspace + "?groupId=" + groupId, firstCookie)).status, 400);
  assert.equal(
    (
      await fetch(base + workspace + "?groupId=" + groupId, {
        method: "PUT",
        headers,
        body: JSON.stringify({ revision: receipt.revision, draft: personalDraft }),
      })
    ).status,
    403,
  );
  assert.equal((await request(workspace + "?userId=" + first.id, secondCookie)).status, 403);
  assert.equal((await request(workspace + "?list=groups", adminCookie)).status, 400);
  const studentList = await read(workspace + "?list=students", adminCookie);
  assert.equal(studentList.students.find((s) => s.id === first.id)?.hasWorkspace, true);
  assert.equal(studentList.students.find((s) => s.id === second.id)?.hasWorkspace, false);
  const adminView = await read(workspace + "?userId=" + first.id, adminCookie);
  assert.deepEqual(adminView.draft, personalDraft);
  const historyUrl = workspace.replace(/workspace$/, "design-history");
  assert.equal((await request(historyUrl + "?groupId=" + groupId, adminCookie)).status, 400);
  assert.equal((await read(historyUrl + "?userId=" + first.id, adminCookie)).total, 1);
  const personal = await read(historyUrl + "?userId=" + first.id + "&sessionsAfter=0", adminCookie);
  assert.equal(personal.members, undefined);
  assert.equal(personal.sessions[0].editor, undefined);
}
