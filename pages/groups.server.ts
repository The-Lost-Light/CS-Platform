import { toSessionUser } from "@server/access";
import { listGroups } from "@server/groups";
import { defineHandler } from "void";
import { requireAuth } from "void/auth";

export const ssr = false;
export const loader = defineHandler(async (c) => {
  const sessionUser = toSessionUser(requireAuth(c, { throwRedirect: "/" }));
  if (!sessionUser) return c.redirect("/");
  c.header("Cache-Control", "private, no-store");
  c.set("shared", { sessionUser });
  return {
    directory: await listGroups(sessionUser.id, sessionUser.role === "admin"),
    accountId: sessionUser.id,
    projectId: sessionUser.role !== "admin" ? c.req.query("project") : undefined,
  };
});
