import { isAdmin, isInactiveUser } from "@server/access";
import { getProjectMode } from "@server/projects";
import {
  groupHistoryAvailable,
  latestDesignVersion,
  listDesignChanges,
  listDesignSessions,
  readDesignVersion,
  studentHistoryAvailable,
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
  const accountId = c.req.query("userId");
  if ((group !== undefined && accountId !== undefined) || (!group && !accountId)) {
    return c.json({ error: "invalid" }, 400);
  }
  const mode = await getProjectMode(projectId);
  if (!mode) return c.notFound();
  let subjectId: string;
  if (mode === "group") {
    if (!group) return c.json({ error: "invalid" }, 400);
    if (!group.startsWith("group-") || !(await groupHistoryAvailable(group, projectId))) {
      return c.notFound();
    }
    subjectId = group;
  } else {
    if (!accountId) return c.json({ error: "invalid" }, 400);
    if (accountId.startsWith("group-") || !(await studentHistoryAvailable(accountId, projectId))) {
      return c.notFound();
    }
    subjectId = accountId;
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
      ? c.json(await listDesignSessions(subjectId, projectId, Number(after), mode))
      : c.json(await listDesignChanges(subjectId, projectId, Number(after)));
  }
  if (requested === undefined)
    return c.json({ total: await latestDesignVersion(subjectId, projectId) });
  const version = Number(requested);
  if (!/^[1-9]\d*$/.test(requested) || !Number.isSafeInteger(version))
    return c.json({ error: "invalid" }, 400);
  const content = await readDesignVersion(subjectId, projectId, version);
  return content ? c.json(content) : c.notFound();
});
