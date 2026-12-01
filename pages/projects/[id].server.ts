import { toSessionUser } from "@server/access";
import { getProjectById } from "@server/projects";
import { defineHandler } from "void";
import { requireAuth } from "void/auth";

export const ssr = false;

export const loader = defineHandler(async (c) => {
  const user = requireAuth(c, { throwRedirect: "/" });
  const sessionUser = toSessionUser(user);
  if (!sessionUser) return c.redirect("/");
  const id = c.req.param("id") ?? "";
  const project = await getProjectById(id);
  if (!project) return c.notFound();
  c.header("Cache-Control", "private, no-store");
  c.set("shared", { sessionUser });
  return { project };
});
