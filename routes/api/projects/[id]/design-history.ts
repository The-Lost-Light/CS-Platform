import { isAdmin, isInactiveUser } from "@server/access";
import {
  groupHistoryAvailable,
  latestDesignVersion,
  listDesignChanges,
  listDesignSessions,
  readDesignVersion,
} from "@server/workspaces";
import { defineHandler } from "void";
import { requireAuth } from "void/auth";

export const GET = defineHandler(async (c) => {
  const user = requireAuth(c);
  c.header("Cache-Control", "private, no-store");
  if (isInactiveUser(user)) return c.json({ error: "unauthorized" }, 401);
  if (!isAdmin(user)) return c.json({ error: "forbidden" }, 403);
  const projectId = c.req.param("id") ?? "";
  const group = c.req.query("groupId");
  if (c.req.query("userId") !== undefined || !group) return c.json({ error: "invalid" }, 400);
  if (!group.startsWith("group-") || !(await groupHistoryAvailable(group, projectId))) {
    return c.notFound();
  }
  const requested = c.req.query("version");
  const changesAfter = c.req.query("changesAfter");
  const sessionsAfter = c.req.query("sessionsAfter");
  const after = sessionsAfter ?? changesAfter;
  if (after !== undefined) {
    if (
      requested !== undefined ||
      (sessionsAfter !== undefined && changesAfter !== undefined) ||
      !/^(0|[1-9]\d*)$/.test(after) ||
      !Number.isSafeInteger(Number(after))
    )
      return c.json({ error: "invalid" }, 400);
    return sessionsAfter !== undefined
      ? c.json(await listDesignSessions(group, projectId, Number(after)))
      : c.json(await listDesignChanges(group, projectId, Number(after)));
  }
  if (requested === undefined)
    return c.json({ total: await latestDesignVersion(group, projectId) });
  const version = Number(requested);
  if (!/^[1-9]\d*$/.test(requested) || !Number.isSafeInteger(version))
    return c.json({ error: "invalid" }, 400);
  const content = await readDesignVersion(group, projectId, version);
  return content ? c.json(content) : c.notFound();
});
