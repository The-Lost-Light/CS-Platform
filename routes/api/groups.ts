import { isAdmin, isInactiveUser, isSameOrigin } from "@server/access";
import { deleteGroup, enterGroup, leaveGroup, listGroups, renameGroup } from "@server/groups";
import { GROUP_NAME_LIMIT } from "@shared/courseGroups";
import { readLimitedJson } from "@shared/http/readLimitedText";
import { isRecord } from "@shared/isRecord";
import { defineHandler } from "void";
import { requireAuth } from "void/auth";

const handle = defineHandler(async (c) => {
  const user = requireAuth(c);
  c.header("Cache-Control", "private, no-store");
  if (isInactiveUser(user)) return c.json({ error: "unauthorized" }, 401);

  const method = c.req.method;
  const admin = isAdmin(user);
  if (method === "POST" || method === "PATCH" || method === "DELETE") {
    if (!isSameOrigin(c.req.raw) || c.req.header("X-Workspace-Account") !== user.id) {
      return c.json({ error: "forbidden" }, 403);
    }
    if (method === "POST" && admin) return c.json({ error: "forbidden" }, 403);
    if (method === "PATCH" && !admin) return c.json({ error: "forbidden" }, 403);

    const body = await readLimitedJson(c.req.raw, 4096);
    if (!body.ok) return c.json({ error: body.error }, body.error === "tooLarge" ? 413 : 400);
    if (!isRecord(body.value)) return c.json({ error: "invalid" }, 400);

    if (method === "PATCH") {
      const keys = Object.keys(body.value);
      const { groupId, name } = body.value;
      const trimmed = typeof name === "string" ? name.trim() : "";
      if (
        keys.length !== 2 ||
        typeof groupId !== "string" ||
        !groupId ||
        !trimmed ||
        trimmed.length > GROUP_NAME_LIMIT
      ) {
        return c.json({ error: "invalid" }, 400);
      }
      const result = await renameGroup(groupId, trimmed);
      if (result === "missing") return c.notFound();
      if (result === "conflict") return c.json({ error: "conflict" }, 409);
    } else if (method === "DELETE") {
      const keys = Object.keys(body.value);
      const { groupId } = body.value;
      if (keys.length !== 1 || typeof groupId !== "string" || !groupId) {
        return c.json({ error: "invalid" }, 400);
      }
      if (admin) {
        const deleted = await deleteGroup(groupId);
        if (!deleted) return c.notFound();
      } else {
        await leaveGroup(user.id, groupId);
      }
    } else {
      const keys = Object.keys(body.value);
      if (keys.length !== 1) return c.json({ error: "invalid" }, 400);
      const { name, groupId } = body.value;
      const trimmed = typeof name === "string" ? name.trim() : "";
      const target =
        typeof groupId === "string" && groupId
          ? { groupId }
          : trimmed && trimmed.length <= GROUP_NAME_LIMIT
            ? { name: trimmed }
            : null;
      if (!target) return c.json({ error: "invalid" }, 400);
      const result = await enterGroup(user.id, target);
      if (result === "missing") return c.notFound();
      if (result === "conflict") return c.json({ error: "conflict" }, 409);
    }
  }

  return c.json(await listGroups(user.id, admin));
});

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const DELETE = handle;
