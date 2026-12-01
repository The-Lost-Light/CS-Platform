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
  const version = c.req.header("X-Project-Revision");
  if (version === undefined) return c.json({ error: "revisionRequired" }, 428);
  if (!/^(0|[1-9]\d*)$/.test(version) || !Number.isSafeInteger(Number(version)))
    return c.json({ error: "invalid" }, 400);
  if (Number(version) !== existing.revision) return c.json({ error: "conflict" }, 409);
  const parsed = await readProjectInput(c.req.raw, existing.attachments);
  if (!parsed) return c.json({ error: "invalid" }, 400);
  const project = await saveProject(parsed, user.id, existing);
  if (project === "conflict") return c.json({ error: "conflict" }, 409);
  if (!project) return c.json({ error: "notFound" }, 404);
  return { project };
});

export const DELETE = defineAdminMutationHandler(async (c) => {
  if (!(await deleteProject(c.req.param("id") ?? ""))) return c.json({ error: "notFound" }, 404);
  return { success: true };
});
