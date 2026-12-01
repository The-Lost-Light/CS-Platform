import { defineAdminMutationHandler, isInactiveUser } from "@server/access";
import { deleteProject, getProjectById, readProjectInput, saveProject } from "@server/projects";
import { defineHandler } from "void";
import { requireAuth } from "void/auth";

export const GET = defineHandler(async (c) => {
  const user = requireAuth(c);
  if (isInactiveUser(user)) return c.json({ error: "unauthorized" }, 401);
  c.header("Cache-Control", "private, no-store");
  const project = await getProjectById(c.req.param("id") ?? "");
  return project ? c.json({ project }) : c.notFound();
});

export const PATCH = defineAdminMutationHandler(async (c, user) => {
  const id = c.req.param("id") ?? "";
  const existing = await getProjectById(id);
  if (!existing) return c.json({ error: "notFound" }, 404);
  const parsed = await readProjectInput(c.req.raw, existing.attachments);
  if (!parsed) return c.json({ error: "invalid" }, 400);
  const project = await saveProject(parsed, user.id, existing.id);
  if (!project) return c.json({ error: "notFound" }, 404);
  return { project };
});

export const DELETE = defineAdminMutationHandler(async (c) => {
  if (!(await deleteProject(c.req.param("id") ?? ""))) return c.json({ error: "notFound" }, 404);
  return { success: true };
});
