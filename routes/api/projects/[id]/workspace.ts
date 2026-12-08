import { isProjectOverdue } from "@modules/projects";
import { isAdmin, isInactiveUser, isSameOrigin } from "@server/access";
import { memberGroupId } from "@server/groups";
import { getProjectMode } from "@server/projects";
import {
  commitWorkspace,
  listGroupWorkspaces,
  listStudentWorkspaces,
  loadWorkspace,
  loadWorkspaceWriteContext,
  readWorkspaceHead,
  readWorkspaceInput,
} from "@server/workspaces";
import { defineHandler } from "void";
import { requireAuth } from "void/auth";

export const GET = defineHandler(async (c) => {
  const user = requireAuth(c);
  c.header("Cache-Control", "private, no-store");
  if (isInactiveUser(user)) return c.json({ error: "unauthorized" }, 401);
  const projectId = c.req.param("id") ?? "";
  if (c.req.query("ownerId") !== undefined || c.req.query("archive") !== undefined) {
    return c.json({ error: "invalid" }, 400);
  }
  const listParam = c.req.query("list");
  if (listParam !== undefined) {
    if (listParam !== "groups" && listParam !== "students") {
      return c.json({ error: "invalid" }, 400);
    }
    if (!isAdmin(user)) return c.json({ error: "forbidden" }, 403);
    const mode = await getProjectMode(projectId);
    if (!mode) return c.notFound();
    if (listParam === "groups") {
      if (mode !== "group") return c.json({ error: "invalid" }, 400);
      const groups = await listGroupWorkspaces(projectId);
      return groups ? c.json({ groups }) : c.notFound();
    }
    if (mode !== "personal") return c.json({ error: "invalid" }, 400);
    const students = await listStudentWorkspaces(projectId);
    return students ? c.json({ students }) : c.notFound();
  }
  const requestedGroup = c.req.query("groupId");
  const requestedUser = c.req.query("userId");
  const since = c.req.query("since");
  const admin = isAdmin(user);
  const header = c.req.header("X-Workspace-Account");
  if ((header || since !== undefined) && header !== user.id) {
    return c.json({ error: "session" }, 403);
  }
  if (requestedGroup !== undefined && requestedUser !== undefined) {
    return c.json({ error: "invalid" }, 400);
  }
  const mode = await getProjectMode(projectId);
  if (!mode) return c.notFound();

  if (mode === "personal") {
    if (requestedGroup !== undefined) return c.json({ error: "invalid" }, 400);
    if (requestedUser !== undefined && requestedUser !== user.id) {
      if (!admin) return c.json({ error: "forbidden" }, 403);
      if (since !== undefined || requestedUser.startsWith("group-")) return c.notFound();
      const snapshot = await loadWorkspace(requestedUser, projectId, { requireStudent: true });
      return snapshot ? c.json(snapshot) : c.notFound();
    }
    if (since !== undefined) {
      const head = await readWorkspaceHead(projectId, user.id, user.id);
      if (!head) return c.notFound();
      if (since === (head.revision ?? "")) return c.body(null, 204);
    }
    const snapshot = await loadWorkspace(user.id, projectId);
    return snapshot ? c.json(snapshot) : c.notFound();
  }

  if (requestedUser !== undefined) return c.json({ error: "invalid" }, 400);
  if (requestedGroup && !requestedGroup.startsWith("group-")) return c.notFound();

  if (admin) {
    const subject = requestedGroup || user.id;
    if (since !== undefined) {
      const head = await readWorkspaceHead(projectId, subject, user.id);
      if (!head) return c.notFound();
      if (since === (head.revision ?? "")) return c.body(null, 204);
    }
    const snapshot = await loadWorkspace(subject, projectId);
    return snapshot ? c.json(snapshot) : c.notFound();
  }

  const group = await memberGroupId(user.id);
  if (requestedGroup && requestedGroup !== group) return c.notFound();
  if (!group) {
    if (since !== undefined) return c.notFound();
    return c.json({
      accountId: user.id,
      groupRequired: true,
      revision: null,
      updatedAt: null,
      draft: null,
    });
  }
  if (since !== undefined) {
    const head = await readWorkspaceHead(projectId, group, user.id);
    if (!head) return c.notFound();
    if (since === (head.revision ?? "")) return c.body(null, 204);
  }
  const snapshot = await loadWorkspace(group, projectId, { groupActor: user.id });
  return snapshot ? c.json(snapshot) : c.notFound();
});

export const PUT = defineHandler(async (c) => {
  const user = requireAuth(c);
  if (isInactiveUser(user)) return c.json({ error: "unauthorized" }, 401);
  const { id: userId } = user;
  const projectId = c.req.param("id") ?? "";
  if (!isSameOrigin(c.req.raw) || c.req.header("X-Workspace-Account") !== userId)
    return c.json({ error: "session" }, 403);
  if (["ownerId", "userId", "archive"].some((key) => c.req.query(key) !== undefined))
    return c.json({ error: "forbidden" }, 403);
  const groupId = c.req.query("groupId");
  if (groupId !== undefined && (!groupId.startsWith("group-") || isAdmin(user)))
    return c.json({ error: "forbidden" }, 403);
  const ownerId = groupId || userId;
  const context = await loadWorkspaceWriteContext(ownerId, projectId, userId);
  if (!context) {
    const mode = await getProjectMode(projectId);
    if (!mode) return c.notFound();
    if (mode === "group" && !isAdmin(user) && !groupId)
      return c.json({ error: "groupRequired" }, 403);
    if (mode === "personal" && groupId !== undefined) return c.json({ error: "forbidden" }, 403);
    return c.notFound();
  }
  if (!isAdmin(user) && isProjectOverdue(context.dueDate))
    return c.json({ error: "deadlinePassed" }, 403);
  const input = await readWorkspaceInput(c.req.raw);
  if (!input.ok) return c.json({ error: input.error }, input.error === "tooLarge" ? 413 : 400);
  // Bind retries to their original parent so an old request cannot become a new head.
  let revision: string = crypto.randomUUID();
  if (input.writeId) {
    const seed = JSON.stringify(
      ownerId === userId
        ? [projectId, userId, input.previous, input.writeId]
        : [projectId, ownerId, userId, input.previous, input.writeId],
    );
    const bytes = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed)),
    );
    bytes[6] = (bytes[6] & 0x0f) | 0x80;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
    revision = [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join("-");
    if (context.revision === revision && context.updatedAt !== null) {
      return c.json({ revision, updatedAt: context.updatedAt });
    }
  }
  if (input.previous !== context.revision) return c.json({ error: "conflict" }, 409);
  const result = await commitWorkspace(
    ownerId,
    projectId,
    context,
    input.draft,
    input.edits,
    revision,
    input.editingSession,
    userId,
  );
  if (result.status === "conflict") return c.json({ error: "conflict" }, 409);
  if (result.status === "missing") return c.notFound();
  return c.json({ revision: result.revision, updatedAt: result.updatedAt });
});
