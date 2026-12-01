import { isAdmin, toSessionUser } from "@server/access";
import { listCatalog } from "@server/projects";
import { defineHandler } from "void";
import { requireAuth } from "void/auth";

export const ssr = false;
export const loader = defineHandler(async (c) => {
  const user = requireAuth(c, { throwRedirect: "/" });
  const sessionUser = toSessionUser(user);
  if (!sessionUser || !isAdmin(user)) return c.text("Forbidden", 403);
  c.header("Cache-Control", "private, no-store");
  const catalog = await listCatalog(sessionUser.id);
  c.set("shared", {
    sessionUser,
    initialCatalog: {
      userId: sessionUser.id,
      hasContent: true,
      ...catalog,
    },
  });
  return {};
});
