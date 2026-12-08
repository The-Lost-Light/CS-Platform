import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
const base = "http://127.0.0.1:" + (Number(process.env.AUTH_TEST_PORT) || 5177);
const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;
assert.ok(email && password, "Temporary local admin credentials required");
const studentEmail = "student-" + email;
const crudIdsPath = ".void/crud-project-ids.json";
const createdProjectIds = [];
let adminCookie = "";
let preTestOrderIds = null;
let createdStudentId = null;
let testGroupId = null;

function futureTaipeiDueDate(daysAhead = 30) {
  const taipei = new Date(Date.now() + 8 * 60 * 60 * 1000 + daysAhead * 24 * 60 * 60 * 1000);
  return taipei.toISOString().slice(0, 16);
}

async function request(
  path,
  body,
  cookie = "",
  method = body ? "POST" : "GET",
  origin = base,
  headers = {},
) {
  return fetch(base + path, {
    method,
    redirect: "manual",
    headers: { "Content-Type": "application/json", Origin: origin, Cookie: cookie, ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
try {
  const credentials = { email, password };
  assert.equal((await request("/projects/any-project-id")).status, 302);
  assert.equal((await request("/api/session")).status, 200);
  assert.ok(!(await (await request("/api/session")).json()).user);
  assert.ok(!(await request("/api/auth/sign-up/email", { ...credentials, name: "Test" })).ok);
  assert.ok(
    !(await request("/api/auth/sign-in/email", { email, password: "incorrect-password" })).ok,
  );
  const login = await request("/api/auth/sign-in/email", credentials);
  assert.equal(login.status, 200, await login.clone().text());
  const cookies = login.headers.getSetCookie();
  assert.ok(cookies.some((c) => /HttpOnly/i.test(c)));
  adminCookie = cookies.map((c) => c.split(";")[0]).join("; ");
  assert.equal((await request("/admin", null, adminCookie)).status, 200);
  const baselineCatalog = await (await request("/api/projects", null, adminCookie)).json();
  preTestOrderIds = baselineCatalog.projects.map((item) => item.id);
  const studentPassword = String(randomInt(10000000, 100000000));
  const newPassword = studentPassword.repeat(2);
  const student = {
    email: studentEmail,
    password: studentPassword,
    name: "Test Student",
    role: "user",
  };
  for (const invalidPassword of [studentPassword.slice(1), newPassword + "a"]) {
    assert.equal(
      (
        await request(
          "/api/auth/admin/create-user",
          { ...student, password: invalidPassword },
          adminCookie,
        )
      ).status,
      400,
    );
  }
  const { password: _omittedPassword, ...studentWithoutPassword } = student;
  const { role: _omittedRole, ...studentWithoutRole } = student;
  for (const invalidCreatePayload of [
    studentWithoutPassword,
    { ...student, name: "   " },
    { ...student, name: "a".repeat(101) },
    { ...student, email: "a".repeat(245) + "@example.test" },
    studentWithoutRole,
    { ...student, role: "owner" },
    { ...student, role: ["user"] },
    { ...student, data: { emailVerified: true } },
    { ...student, data: { banned: true } },
    { ...student, emailVerified: true },
  ]) {
    assert.equal(
      (await request("/api/auth/admin/create-user", invalidCreatePayload, adminCookie)).status,
      400,
    );
  }
  const created = await request("/api/auth/admin/create-user", student, adminCookie);
  assert.equal(created.status, 200, await created.clone().text());
  createdStudentId = (await created.json())?.user?.id ?? null;
  const studentLogin = await request("/api/auth/sign-in/email", student);
  assert.equal(studentLogin.status, 200);
  const studentCookie = studentLogin.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  assert.equal((await request("/projects/missing", null, studentCookie)).status, 404);
  assert.equal((await request("/admin", null, studentCookie)).status, 403);
  assert.ok(
    !(
      await request(
        "/api/auth/admin/create-user",
        { ...student, email: "forged-" + email, role: "admin" },
        studentCookie,
      )
    ).ok,
  );
  assert.ok(
    !(
      await request(
        "/api/auth/admin/set-role",
        {
          userId: (await (await request("/api/auth/get-session", null, studentCookie)).json()).user
            .id,
          role: "admin",
        },
        studentCookie,
      )
    ).ok,
  );
  assert.ok(
    !(
      await request(
        "/api/auth/admin/create-user",
        { ...student, email: "csrf-" + email },
        adminCookie,
        "POST",
        "https://untrusted.example",
      )
    ).ok,
  );
  const projectInput = {
    mode: "group",
    title: "Integration project",
    points: 100,
    dueDate: futureTaipeiDueDate(),
    content: "# Test",
  };
  assert.equal((await request("/api/projects")).status, 401);
  assert.equal((await request("/api/projects", projectInput, studentCookie)).status, 403);
  assert.ok(
    !(
      await request("/api/projects", projectInput, adminCookie, "POST", "https://untrusted.example")
    ).ok,
  );
  assert.equal(
    (await request("/api/projects", { ...projectInput, points: -1 }, adminCookie)).status,
    400,
  );
  assert.equal(
    (
      await request(
        "/api/projects",
        { title: "Missing mode", points: 100, dueDate: "", content: "" },
        adminCookie,
      )
    ).status,
    400,
  );
  const upload = new FormData();
  for (const [key, value] of Object.entries(projectInput)) upload.set(key, String(value));
  const fileContents = "題目附件".repeat(60000);
  upload.append("attachments", new Blob([fileContents]), "試題.txt");
  const createdProjectResponse = await fetch(base + "/api/projects", {
    method: "POST",
    headers: { Origin: base, Cookie: adminCookie },
    body: upload,
  });
  assert.equal(createdProjectResponse.status, 201, await createdProjectResponse.clone().text());
  const { project } = await createdProjectResponse.json();
  createdProjectIds.push(project.id);
  const secondProjectResponse = await request(
    "/api/projects",
    { ...projectInput, mode: "personal", title: "Second integration project" },
    adminCookie,
  );
  assert.equal(secondProjectResponse.status, 201, await secondProjectResponse.clone().text());
  const { project: secondProject } = await secondProjectResponse.json();
  createdProjectIds.push(secondProject.id);
  writeFileSync(crudIdsPath, JSON.stringify([project.id, secondProject.id]));
  assert.equal(project.title, projectInput.title);
  assert.ok(Number.isInteger(project.index) && project.index >= 1);
  assert.equal((await request("/projects/" + secondProject.id, null, studentCookie)).status, 200);
  assert.equal(project.attachments.length, 1);
  const attachmentPath =
    "/api/projects/" + project.id + "/attachments/" + project.attachments[0].id;
  assert.equal((await request(attachmentPath)).status, 401);
  const downloaded = await request(attachmentPath, null, studentCookie);
  assert.equal(downloaded.status, 200);
  assert.equal(await downloaded.text(), fileContents);
  const list = await (await request("/api/projects", null, studentCookie)).json();
  assert.ok(list.projects.some((item) => item.id === project.id));
  assert.deepEqual(
    list.projects.map((item) => item.index),
    list.projects.map((item) => item.index).sort((a, b) => a - b),
  );
  const initialOrderIds = list.projects.map((item) => item.id);
  assert.equal(
    (await request("/api/projects", { orderedIds: initialOrderIds }, "", "PUT")).status,
    401,
  );
  assert.equal(
    (await request("/api/projects", { orderedIds: initialOrderIds }, studentCookie, "PUT")).status,
    403,
  );
  const crossOriginReorder = await request(
    "/api/projects",
    { orderedIds: [...initialOrderIds].reverse() },
    adminCookie,
    "PUT",
    "https://untrusted.example",
  );
  assert.ok([401, 403].includes(crossOriginReorder.status));
  const unchanged = (await (await request("/api/projects", null, adminCookie)).json()).projects;
  assert.deepEqual(
    unchanged.map((item) => item.id),
    initialOrderIds,
  );
  for (const invalidReorder of [
    {},
    { orderedIds: "not-an-array" },
    { orderedIds: [project.id, project.id] },
    { orderedIds: initialOrderIds, extra: true },
  ]) {
    assert.equal((await request("/api/projects", invalidReorder, adminCookie, "PUT")).status, 400);
  }
  for (const conflictReorder of [
    { orderedIds: [project.id] },
    { orderedIds: [...initialOrderIds, "missing-project-id"] },
  ]) {
    assert.equal((await request("/api/projects", conflictReorder, adminCookie, "PUT")).status, 409);
  }
  const movedFirstOrder = [project.id, ...initialOrderIds.filter((id) => id !== project.id)];
  const reorderedZhResponse = await request(
    "/api/projects?locale=zh-TW",
    { orderedIds: movedFirstOrder },
    adminCookie,
    "PUT",
  );
  assert.equal(reorderedZhResponse.status, 200, await reorderedZhResponse.clone().text());
  const reorderedZh = await reorderedZhResponse.json();
  assert.deepEqual(
    reorderedZh.projects.map((item) => item.id),
    movedFirstOrder,
  );
  assert.deepEqual(
    reorderedZh.projects.map((item) => item.index),
    movedFirstOrder.map((_, index) => index + 1),
  );
  const reorderedEn = await (await request("/api/projects?locale=en", null, studentCookie)).json();
  assert.deepEqual(
    reorderedEn.projects.map((item) => item.id),
    movedFirstOrder,
  );
  assert.equal(
    (await request("/api/projects", { orderedIds: initialOrderIds }, adminCookie, "PUT")).status,
    200,
  );
  assert.equal((await request("/projects/" + project.id, null, studentCookie)).status, 200);
  // Keep a student's work while replacing a handout on the teacher's assignment.
  const secondWorkspacePath = "/api/projects/" + secondProject.id + "/workspace";
  const initialPersonalWorkspace = await (
    await request(secondWorkspacePath, null, studentCookie)
  ).json();
  assert.equal(initialPersonalWorkspace.accountId, createdStudentId);
  assert.equal(initialPersonalWorkspace.groupRequired, undefined);
  const personalSave = await request(
    secondWorkspacePath,
    {
      revision: null,
      draft: {
        designDoc: "# Personal README",
        repoUrl: "",
        model: { format: "cap-c4", version: 1, nodes: [], relationships: [] },
      },
    },
    studentCookie,
    "PUT",
    base,
    { "X-Workspace-Account": createdStudentId },
  );
  assert.equal(personalSave.status, 200);

  const projectPath = "/api/projects/" + project.id;
  const joined = await request(
    "/api/groups",
    { name: "Test-" + createdStudentId },
    studentCookie,
    "POST",
    base,
    { "X-Workspace-Account": createdStudentId },
  );
  assert.equal(joined.status, 200);
  testGroupId = (await joined.json()).myGroupId;
  const workspacePath = projectPath + "/workspace?groupId=" + encodeURIComponent(testGroupId);
  const initialWorkspace = await (await request(workspacePath, null, studentCookie)).json();
  assert.equal(initialWorkspace.draft, null);
  const draft = {
    designDoc: "# My README",
    repoUrl: "student/work",
    model: {
      format: "cap-c4",
      version: 1,
      relationships: [],
      nodes: [
        {
          id: "system",
          kind: "system",
          category: "system",
          label: "Student system",
          description: "",
          technology: "",
          parentId: null,
          x: 0,
          y: 0,
        },
      ],
    },
  };
  const saved = await fetch(base + workspacePath, {
    method: "PUT",
    headers: {
      Origin: base,
      Cookie: studentCookie,
      "X-Workspace-Account": createdStudentId,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ revision: null, draft }),
  });
  assert.equal(saved.status, 200);
  upload.delete("attachments");
  upload.set("content", "# New instructions");
  upload.append("attachments", project.attachments[0].id);
  upload.append("attachments", new Blob(["new handout"]), "handout.txt");
  const patchFiles = (revision) =>
    fetch(base + projectPath, {
      method: "PATCH",
      headers: { Origin: base, Cookie: adminCookie, "X-Project-Revision": String(revision) },
      body: upload,
    });
  assert.equal((await request(projectPath, projectInput, adminCookie, "PATCH")).status, 428);
  assert.equal((await patchFiles("invalid")).status, 400);
  assert.equal(
    (
      await request(
        projectPath,
        { ...projectInput, mode: "personal" },
        adminCookie,
        "PATCH",
        base,
        { "X-Project-Revision": String(project.revision) },
      )
    ).status,
    400,
  );
  const writes = await Promise.all([patchFiles(project.revision), patchFiles(project.revision)]);
  assert.deepEqual(new Set(writes.map((response) => response.status)), new Set([200, 409]));
  const withHandout = (await writes.find((response) => response.ok).json()).project;
  assert.equal(withHandout.attachments.length, 2);
  assert.deepEqual((await (await request(workspacePath, null, studentCookie)).json()).draft, draft);
  upload.delete("attachments");
  upload.append("attachments", project.attachments[0].id);
  assert.equal((await patchFiles(project.revision)).status, 409);
  assert.deepEqual(
    (await (await request(projectPath, null, adminCookie)).json()).project,
    withHandout,
  );
  const removed = await patchFiles(withHandout.revision);
  assert.equal(removed.status, 200);
  const afterRemoval = (await removed.json()).project;
  assert.deepEqual(afterRemoval.attachments, project.attachments);
  const removedFile = withHandout.attachments.find((file) => file.name === "handout.txt");
  assert.equal(
    (await request(projectPath + "/attachments/" + removedFile.id, null, studentCookie)).status,
    404,
  );
  console.log(
    "Passed project creation, validation, duplicate conflict, student read, deep links, and admin-only writes.",
  );
  assert.equal((await request("/api/auth/sign-out", {}, studentCookie)).status, 200);
  assert.equal((await (await request("/api/session", null, studentCookie)).json()).user, null);
  assert.equal((await request("/projects/" + secondProject.id, null, studentCookie)).status, 302);
  console.log(
    "Passed: sign-up disabled, incorrect password, session restore, HttpOnly cookie, protected projects, admin create, student access, privilege escalation denied, cross-origin denied, logout revocation.",
  );

  // Management CRUD, with no mutations to pre-existing accounts or projects.
  const accountList = await request("/api/admin/accounts", null, adminCookie);
  assert.equal(accountList.status, 200);
  const accountData = await accountList.json();
  const studentId = accountData.users.find((user) => user.email === studentEmail).id;
  const adminId = accountData.currentUserId;
  assert.ok(accountData.users.every((user) => !("password" in user) && !("token" in user)));
  assert.equal((await request("/api/admin/accounts")).status, 401);
  const relogin = await request("/api/auth/sign-in/email", student);
  assert.equal(relogin.status, 200);
  const currentStudentCookie = relogin.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  assert.equal((await request("/api/admin/accounts", null, currentStudentCookie)).status, 403);
  const accountUpdate = { name: "Updated student", email: "edited-" + studentEmail, role: "user" };
  const profilePath = "/api/admin/accounts/" + studentId;
  const passwordPath = profilePath + "/password";
  const studentPasswordUpdate = { newPassword };
  // Each operation rejects a combined submission before applying either change.
  for (const path of [profilePath, passwordPath]) {
    assert.equal(
      (await request(path, { ...accountUpdate, ...studentPasswordUpdate }, adminCookie, "PATCH"))
        .status,
      400,
    );
  }
  assert.equal(
    (await request(passwordPath, studentPasswordUpdate, currentStudentCookie, "PATCH")).status,
    403,
  );
  for (const invalidPassword of [studentPassword.slice(1), newPassword + "a"]) {
    assert.equal(
      (
        await request(
          passwordPath,
          { ...studentPasswordUpdate, newPassword: invalidPassword },
          adminCookie,
          "PATCH",
        )
      ).status,
      400,
    );
  }
  for (const currentPassword of [studentPassword, "wrong-password"]) {
    const rejected = await request(
      passwordPath,
      { ...studentPasswordUpdate, currentPassword },
      adminCookie,
      "PATCH",
    );
    assert.equal(rejected.status, 400);
    assert.equal((await rejected.json()).error, "invalid");
  }
  for (const currentPassword of [undefined, "", "wrong-password"]) {
    const rejected = await request(
      "/api/admin/accounts/" + adminId + "/password",
      { currentPassword, newPassword },
      adminCookie,
      "PATCH",
    );
    assert.equal(rejected.status, 400);
    assert.equal((await rejected.json()).error, "invalidCurrentPassword");
  }
  assert.equal(
    (await (await request("/api/session", null, currentStudentCookie)).json()).user.studentId,
    studentEmail,
  );
  assert.ok(
    !(
      await request(
        "/api/auth/admin/set-user-password",
        { userId: studentId, newPassword },
        adminCookie,
      )
    ).ok,
  );
  assert.equal(
    (
      await request(
        "/api/admin/accounts/" + studentId,
        accountUpdate,
        currentStudentCookie,
        "PATCH",
      )
    ).status,
    403,
  );
  assert.equal(
    (await request("/api/admin/accounts/" + studentId, null, currentStudentCookie, "DELETE"))
      .status,
    403,
  );
  assert.equal(
    (await request("/api/admin/accounts/" + adminId, null, adminCookie, "DELETE")).status,
    409,
  );
  assert.equal(
    (
      await request(
        "/api/admin/accounts/" + adminId,
        { name: "Admin", email, role: "user" },
        adminCookie,
        "PATCH",
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await request(
        "/api/admin/accounts/" + studentId,
        { ...accountUpdate, email },
        adminCookie,
        "PATCH",
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await request(
        "/api/auth/admin/update-user",
        { userId: studentId, data: { role: "admin" } },
        adminCookie,
      )
    ).status,
    404,
  );
  for (const [path, body, method] of [
    ["/api/auth/admin/impersonate-user", { userId: studentId }, "POST"],
    ["/api/auth/admin/stop-impersonating", {}, "POST"],
    ["/api/auth/admin/unban-user", { userId: studentId }, "POST"],
    ["/api/auth/admin/list-users", null, "GET"],
    ["/api/auth/admin/get-user?id=" + encodeURIComponent(studentId), null, "GET"],
    ["/api/auth/admin/list-user-sessions", { userId: studentId }, "POST"],
    ["/api/auth/admin/revoke-user-session", { sessionToken: "invalid" }, "POST"],
    ["/api/auth/admin/revoke-user-sessions", { userId: studentId }, "POST"],
    ["/api/auth/admin/has-permission", { permissions: { user: ["list"] } }, "POST"],
  ]) {
    assert.equal((await request(path, body, adminCookie, method)).status, 404, path);
  }
  const changedAccount = await request(
    "/api/admin/accounts/" + studentId,
    accountUpdate,
    adminCookie,
    "PATCH",
  );
  assert.equal(changedAccount.status, 200, await changedAccount.clone().text());
  assert.equal(
    (await (await request("/api/session", null, currentStudentCookie)).json()).user,
    null,
  );
  const editedLogin = await request("/api/auth/sign-in/email", {
    email: accountUpdate.email,
    password: studentPassword,
  });
  assert.equal(editedLogin.status, 200, await editedLogin.clone().text());
  const editedCookie = editedLogin.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const changePassword = () => request(passwordPath, studentPasswordUpdate, adminCookie, "PATCH");
  const attempts = await Promise.all([changePassword(), changePassword()]);
  assert.equal(attempts.filter((r) => r.status === 200).length, 1);
  assert.ok(attempts.some((r) => r.status === 409));
  const profiles = await (await request("/api/admin/accounts", null, adminCookie)).json();
  const edited = profiles.users.find((user) => user.id === studentId);
  assert.deepEqual({ name: edited.name, email: edited.email, role: edited.role }, accountUpdate);
  assert.equal((await (await request("/api/session", null, editedCookie)).json()).user, null);
  assert.ok(
    !(
      await request("/api/auth/sign-in/email", {
        email: accountUpdate.email,
        password: studentPassword,
      })
    ).ok,
  );
  const editedProject = { ...projectInput, title: "Updated project", content: "# Updated" };
  assert.equal(
    (await request("/api/projects/" + project.id, editedProject, editedCookie, "PATCH")).status,
    401,
  );
  const projectUpdate = await request(
    "/api/projects/" + project.id,
    editedProject,
    adminCookie,
    "PATCH",
    base,
    { "X-Project-Revision": String(afterRemoval.revision) },
  );
  assert.equal(projectUpdate.status, 200, await projectUpdate.clone().text());
  const updated = (await projectUpdate.json()).project;
  assert.equal(updated.content, editedProject.content);
  assert.deepEqual(updated.attachments, project.attachments);
  const updatedList = await (await request("/api/projects", null, adminCookie)).json();
  assert.equal(
    updatedList.projects.find((item) => item.id === project.id).title,
    "Updated project",
  );
  assert.equal(
    (await request("/api/projects/" + project.id, null, adminCookie, "DELETE")).status,
    200,
  );
  assert.equal(
    (await request("/api/projects/" + secondProject.id, null, adminCookie, "DELETE")).status,
    200,
  );
  assert.equal((await request("/projects/" + project.id, null, adminCookie)).status, 404);
  assert.equal((await request(attachmentPath, null, adminCookie)).status, 404);
  const afterDeleteCatalog = await (await request("/api/projects", null, adminCookie)).json();
  assert.ok(!afterDeleteCatalog.projects.some((item) => item.id === project.id));
  assert.deepEqual(
    afterDeleteCatalog.projects.map((item) => item.index),
    afterDeleteCatalog.projects.map((_, index) => index + 1),
  );
  assert.equal(
    (await request("/api/projects/" + project.id, editedProject, adminCookie, "PATCH")).status,
    404,
  );
  const lastLogin = await request("/api/auth/sign-in/email", {
    email: accountUpdate.email,
    password: newPassword,
  });
  assert.equal(lastLogin.status, 200);
  const lastCookie = lastLogin.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const ownProfile = { name: "Personal profile", email: "self-" + studentEmail };
  const patchOwnProfile = (body) => request("/api/account", body, lastCookie, "PATCH");
  assert.equal((await request("/api/account", ownProfile, "", "PATCH")).status, 401);
  const crossOriginEdit = await request(
    "/api/account",
    ownProfile,
    lastCookie,
    "PATCH",
    "https://untrusted.example",
  );
  assert.ok([401, 403].includes(crossOriginEdit.status));
  assert.equal((await patchOwnProfile({ ...ownProfile, id: adminId })).status, 400);
  assert.equal((await patchOwnProfile({ ...ownProfile, role: "admin" })).status, 400);
  assert.equal((await patchOwnProfile({ ...ownProfile, email })).status, 409);
  assert.equal(
    (await request("/api/auth/update-user", { name: "Bypassed name" }, lastCookie, "POST")).status,
    404,
  );
  assert.equal(
    (
      await request(
        "/api/auth/change-password",
        { currentPassword: newPassword, newPassword: studentPassword, revokeOtherSessions: false },
        lastCookie,
        "POST",
      )
    ).status,
    404,
  );
  assert.equal(
    (await request("/api/auth/change-email", { newEmail: ownProfile.email }, lastCookie, "POST"))
      .status,
    404,
  );
  assert.equal(
    (await request("/api/auth/delete-user", { password: newPassword }, lastCookie, "POST")).status,
    404,
  );
  assert.equal((await (await patchOwnProfile(ownProfile)).json()).signedOut, true);
  assert.equal((await (await request("/api/session", null, lastCookie)).json()).user, null);

  async function signInToEditedAccount(password) {
    const response = await request("/api/auth/sign-in/email", {
      email: ownProfile.email,
      password,
    });
    assert.equal(response.status, 200);
    return response.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  }
  const ownCookie = await signInToEditedAccount(newPassword);
  const ownSession = await (await request("/api/session", null, ownCookie)).json();
  assert.deepEqual(ownSession.user, {
    id: studentId,
    name: ownProfile.name,
    studentId: ownProfile.email,
    role: "user",
  });
  const patchOwnPassword = (currentPassword) =>
    request(
      "/api/account/password",
      { currentPassword, newPassword: studentPassword },
      ownCookie,
      "PATCH",
    );
  assert.equal((await patchOwnPassword("wrong-password")).status, 400);
  assert.equal((await (await patchOwnPassword(newPassword)).json()).signedOut, true);
  assert.equal((await (await request("/api/session", null, ownCookie)).json()).user, null);
  await signInToEditedAccount(studentPassword);
  assert.equal(
    (await request(profilePath, { ...ownProfile, role: "admin" }, adminCookie, "PATCH")).status,
    200,
  );
  const promotedCookie = await signInToEditedAccount(studentPassword);
  for (const currentPassword of [undefined, "", "wrong-password"]) {
    const rejected = await request(
      passwordPath,
      { currentPassword, newPassword },
      adminCookie,
      "PATCH",
    );
    assert.equal(rejected.status, 400);
    assert.equal((await rejected.json()).error, "invalidCurrentPassword");
  }
  assert.equal(
    (await (await request("/api/session", null, promotedCookie)).json()).user.id,
    studentId,
  );
  assert.equal(
    (
      await request(
        passwordPath,
        { currentPassword: studentPassword, newPassword },
        adminCookie,
        "PATCH",
      )
    ).status,
    200,
  );
  assert.equal((await (await request("/api/session", null, promotedCookie)).json()).user, null);
  const promotedAdminCookie = await signInToEditedAccount(newPassword);
  assert.equal(
    (await request("/api/admin/accounts/" + studentId, null, adminCookie, "DELETE")).status,
    200,
  );
  assert.equal(
    (await (await request("/api/session", null, promotedAdminCookie)).json()).user,
    null,
  );
  assert.ok(
    !(await request("/api/auth/sign-in/email", { email: ownProfile.email, password: newPassword }))
      .ok,
  );
  assert.ok(
    !(await (await request("/api/admin/accounts", null, adminCookie)).json()).users.some(
      (user) => user.id === studentId,
    ),
  );
  console.log(
    "Passed management lists, project edit/delete, account edit/role/delete, duplicate email, self protection, session revocation and disabled bypass endpoints.",
  );
} finally {
  if (testGroupId && /^group-[0-9a-f-]{36}$/.test(testGroupId)) {
    const cleanup = ".void/" + testGroupId + ".sql";
    writeFileSync(cleanup, `DELETE FROM course_group WHERE id='${testGroupId}'`);
    try {
      execFileSync(
        process.execPath,
        ["node_modules/void/dist/cli/cli.mjs", "db", "execute", "--file", cleanup],
        { stdio: "ignore" },
      );
    } finally {
      rmSync(cleanup, { force: true });
    }
  }
  rmSync(crudIdsPath, { force: true });
  if (adminCookie) {
    for (const id of createdProjectIds) {
      try {
        await request("/api/projects/" + id, null, adminCookie, "DELETE");
      } catch {
        // Ignore cleanup failures so the original assertion error is preserved.
      }
    }
    if (preTestOrderIds && preTestOrderIds.length > 1) {
      try {
        await request("/api/projects", { orderedIds: preTestOrderIds }, adminCookie, "PUT");
      } catch {
        // Ignore cleanup failures so the original assertion error is preserved.
      }
    }
    if (createdStudentId) {
      try {
        await request("/api/admin/accounts/" + createdStudentId, null, adminCookie, "DELETE");
      } catch {
        // Ignore cleanup failures so the original assertion error is preserved.
      }
    }
  }
}
