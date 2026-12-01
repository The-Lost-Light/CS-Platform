import { projectAttachments, projects, workspaces, type StoredProjectData } from "@db/schema";
import type { Project, ProjectAttachment, ProjectWorkspaceStatus } from "@modules/projects";
import { hasDatabaseError, isUniqueViolation } from "@server/errors";
import { and, db, eq, notInArray, sql } from "void/db";

import { attachmentMetadata, insertAttachments } from "./attachments";
import type { ProjectInput } from "./input";

export { downloadProjectAttachment } from "./attachments";
export { readProjectInput } from "./input";

function toStoredProjectData(project: Omit<Project, "index" | "attachments">) {
  return {
    id: project.id,
    revision: project.revision,
    title: project.title,
    dueDate: project.dueDate,
    points: project.points,
    content: project.content,
  };
}

function nextProjectIndexSql() {
  return sql`COALESCE((SELECT MAX(${projects.index}) FROM ${projects} WHERE ${projects.deleted} = 0), 0) + 1`;
}

function catalogQueries() {
  return [
    db
      .select({ id: projects.id, index: projects.index, data: projects.data })
      .from(projects)
      .where(eq(projects.deleted, false))
      .orderBy(projects.index),
    db
      .select({ projectId: projectAttachments.projectId, ...attachmentMetadata })
      .from(projectAttachments)
      .where(eq(projectAttachments.deleted, false))
      .orderBy(
        projectAttachments.projectId,
        projectAttachments.name,
        projectAttachments.attachmentId,
      ),
  ] as const;
}

function groupAttachmentsByProject(files: Array<ProjectAttachment & { projectId: string }>) {
  const attachments = new Map<string, ProjectAttachment[]>();
  for (const { projectId, ...file } of files) {
    const group = attachments.get(projectId) ?? [];
    group.push(file);
    attachments.set(projectId, group);
  }
  return attachments;
}

function assembleCatalog(
  rows: Array<{ id: string; index: number; data: StoredProjectData }>,
  files: Array<ProjectAttachment & { projectId: string }>,
): Project[] {
  const attachments = groupAttachmentsByProject(files);
  return rows.map(({ id, data }, idx) => ({
    id,
    index: idx + 1,
    revision: data.revision ?? 0,
    title: data.title,
    dueDate: data.dueDate,
    points: data.points,
    content: data.content,
    attachments: attachments.get(id) ?? [],
  }));
}

function collectWorkspaceStatuses(
  catalog: Project[],
  userWorkspaces: Array<{ projectId: string; updatedAt: number }>,
): Record<string, ProjectWorkspaceStatus> {
  const visibleIds = new Set(catalog.map((project) => project.id));
  const workspaceStatuses: Record<string, ProjectWorkspaceStatus> = {};
  for (const row of userWorkspaces) {
    if (!visibleIds.has(row.projectId)) continue;
    workspaceStatuses[row.projectId] = {
      hasWorkspace: true,
      updatedAt: row.updatedAt,
    };
  }
  return workspaceStatuses;
}

export async function listProjects() {
  const [rows, files] = await db.batch([...catalogQueries()]);
  return assembleCatalog(rows, files);
}

export async function listCatalog(
  userId?: string,
): Promise<{ projects: Project[]; workspaceStatuses: Record<string, ProjectWorkspaceStatus> }> {
  if (!userId) {
    return { projects: await listProjects(), workspaceStatuses: {} };
  }
  const [rows, files, userWorkspaces] = await db.batch([
    ...catalogQueries(),
    db
      .select({ projectId: workspaces.projectId, updatedAt: workspaces.updatedAt })
      .from(workspaces)
      .where(eq(workspaces.userId, userId)),
  ]);
  const catalog = assembleCatalog(rows, files);
  return {
    projects: catalog,
    workspaceStatuses: collectWorkspaceStatuses(catalog, userWorkspaces),
  };
}

function catalogSummaryQueries() {
  return [
    db
      .select({
        id: projects.id,
        index: projects.index,
        revision: sql<number>`COALESCE(json_extract(${projects.data}, '$.revision'), 0)`,
        title: sql<string>`json_extract(${projects.data}, '$.title')`,
        dueDate: sql<string>`json_extract(${projects.data}, '$.dueDate')`,
        points: sql<number>`json_extract(${projects.data}, '$.points')`,
      })
      .from(projects)
      .where(eq(projects.deleted, false))
      .orderBy(projects.index),
    db
      .select({ projectId: projectAttachments.projectId, ...attachmentMetadata })
      .from(projectAttachments)
      .where(eq(projectAttachments.deleted, false))
      .orderBy(
        projectAttachments.projectId,
        projectAttachments.name,
        projectAttachments.attachmentId,
      ),
  ] as const;
}

export async function listCatalogSummary(
  userId?: string,
): Promise<{ projects: Project[]; workspaceStatuses: Record<string, ProjectWorkspaceStatus> }> {
  const [rows, files, userWorkspaces] = userId
    ? await db.batch([
        ...catalogSummaryQueries(),
        db
          .select({ projectId: workspaces.projectId, updatedAt: workspaces.updatedAt })
          .from(workspaces)
          .where(eq(workspaces.userId, userId)),
      ])
    : [...(await db.batch([...catalogSummaryQueries()])), []];
  const attachments = groupAttachmentsByProject(files);
  const catalog = rows.map((row, idx) => ({
    id: row.id,
    index: idx + 1,
    revision: row.revision,
    title: row.title ?? "",
    dueDate: row.dueDate ?? "",
    points: Number(row.points ?? 0),
    content: "",
    attachments: attachments.get(row.id) ?? [],
  }));
  return {
    projects: catalog,
    workspaceStatuses: userId ? collectWorkspaceStatuses(catalog, userWorkspaces) : {},
  };
}

export async function getProjectById(id: string): Promise<Project | null> {
  if (!id) return null;
  const [rows, files] = await db.batch([
    db
      .select({
        id: projects.id,
        index: sql<number>`(SELECT COUNT(*) FROM "course_project" AS "active" WHERE "active"."deleted" = 0 AND "active"."project_index" <= "course_project"."project_index")`,
        data: projects.data,
      })
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.deleted, false)))
      .limit(1),
    db
      .select(attachmentMetadata)
      .from(projectAttachments)
      .where(and(eq(projectAttachments.deleted, false), eq(projectAttachments.projectId, id)))
      .orderBy(projectAttachments.name, projectAttachments.attachmentId),
  ]);
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    index: row.index,
    revision: row.data.revision ?? 0,
    title: row.data.title,
    dueDate: row.data.dueDate,
    points: row.data.points,
    content: row.data.content,
    attachments: files,
  };
}

export async function getProjectDeadline(id: string): Promise<{ dueDate: string } | null> {
  if (!id) return null;
  const [row] = await db
    .select({ dueDate: sql<string>`json_extract(${projects.data}, '$.dueDate')` })
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.deleted, false)))
    .limit(1);
  return row ? { dueDate: row.dueDate ?? "" } : null;
}

export function availableProject(id: string) {
  return sql`EXISTS (SELECT 1 FROM ${projects} WHERE ${projects.id} = ${id} AND ${projects.deleted} = 0)`;
}

export async function projectExists(id: string) {
  return Boolean(await db.get(sql`SELECT 1 WHERE ${availableProject(id)}`));
}

export async function saveProject(
  input: ProjectInput,
  userId: string,
  original?: Pick<Project, "id" | "revision">,
) {
  const id = original?.id ?? crypto.randomUUID();
  const data = toStoredProjectData({
    ...input.project,
    id,
    revision: (original?.revision ?? 0) + 1,
  });
  const createdAt = Date.now();
  // The revision trigger aborts the entire D1 batch before any attachment changes.
  const write = original
    ? db
        .update(projects)
        .set({ data })
        .where(eq(projects.id, id))
        .returning({ id: projects.id, index: projects.index })
    : db
        .insert(projects)
        .select(
          sql`SELECT
            ${id},
            ${nextProjectIndexSql()},
            ${JSON.stringify(data)},
            ${userId},
            ${createdAt},
            0`,
        )
        .returning({ id: projects.id, index: projects.index });
  const keepIds = input.retained.map((file) => file.id);
  const uploads = await insertAttachments(id, input.uploads);
  try {
    const result = await db.batch([
      write,
      db
        .update(projectAttachments)
        .set({ deleted: true })
        .where(
          and(
            eq(projectAttachments.projectId, id),
            eq(projectAttachments.deleted, false),
            keepIds.length ? notInArray(projectAttachments.attachmentId, keepIds) : undefined,
          ),
        ),
      ...uploads,
      db
        .select(attachmentMetadata)
        .from(projectAttachments)
        .where(and(eq(projectAttachments.deleted, false), eq(projectAttachments.projectId, id)))
        .orderBy(projectAttachments.name, projectAttachments.attachmentId),
    ]);
    const [savedRow] = result[0] as Array<{ id: string; index: number }>;
    if (!savedRow) return undefined;
    return { ...data, index: savedRow.index, attachments: result.at(-1) as ProjectAttachment[] };
  } catch (error) {
    if (original && !(await projectExists(id))) return undefined;
    if (original && hasDatabaseError(error, "project_revision_conflict"))
      return "conflict" as const;
    throw error;
  }
}

export async function deleteProject(id: string) {
  // Preserve the order inside the same transaction, including a reorder that just committed.
  const result = await db.batch([
    db
      .update(projects)
      .set({ index: sql`-${projects.index} - 1` })
      .where(and(eq(projects.deleted, false), availableProject(id))),
    db
      .update(projects)
      .set({ deleted: true, index: 0 })
      .where(and(eq(projects.id, id), eq(projects.deleted, false)))
      .returning({ id: projects.id }),
    db.run(sql`WITH ranked AS MATERIALIZED (
      SELECT id, ROW_NUMBER() OVER (ORDER BY project_index DESC, id) AS position
      FROM course_project WHERE deleted = 0 AND project_index < 0
    )
    UPDATE course_project AS p SET project_index = ranked.position
    FROM ranked WHERE p.id = ranked.id`),
  ]);
  return result[1].length > 0;
}

function parseReorderIds(body: unknown): string[] | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== "orderedIds") return null;
  const raw = (body as { orderedIds: unknown }).orderedIds;
  if (!Array.isArray(raw) || raw.length > 1000) return null;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (
      typeof item !== "string" ||
      item.trim() !== item ||
      item.length === 0 ||
      item.length > 128 ||
      seen.has(item)
    ) {
      return null;
    }
    seen.add(item);
    ids.push(item);
  }
  return ids;
}

export async function reorderProjects(body: unknown): Promise<Project[] | "invalid" | "conflict"> {
  const orderedIds = parseReorderIds(body);
  if (!orderedIds) return "invalid";
  const order = JSON.stringify(orderedIds);
  // Both statements use the same membership check inside the transaction.
  const sameMembers = sql`(SELECT COUNT(*) FROM course_project WHERE deleted = 0) = ${orderedIds.length}
    AND NOT EXISTS (SELECT value FROM json_each(${order}) EXCEPT SELECT id FROM course_project WHERE deleted = 0)`;
  try {
    const result = await db.batch([
      db
        .update(projects)
        .set({ index: 0 })
        .where(and(eq(projects.deleted, false), sameMembers)),
      db
        .update(projects)
        .set({ index: sql`ordering.key + 1` })
        .from(sql`json_each(${order}) AS ordering`)
        .where(and(eq(projects.deleted, false), sql`${projects.id} = ordering.value`, sameMembers)),
      ...catalogQueries(),
    ]);
    const rows = result.at(-2) as Array<{ id: string; index: number; data: StoredProjectData }>;
    const files = result.at(-1) as Array<ProjectAttachment & { projectId: string }>;
    if (rows.length !== orderedIds.length || rows.some((row, i) => row.id !== orderedIds[i]))
      return "conflict";
    return assembleCatalog(rows, files);
  } catch (error) {
    if (isUniqueViolation(error)) return "conflict";
    throw error;
  }
}
