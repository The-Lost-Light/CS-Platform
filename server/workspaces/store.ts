import { designVersions, projects, workspaces, workspaceParts } from "@db/schema";
import { validateC4File } from "@modules/c4-model";
import type {
  DesignEdit,
  PersonalWorkspace,
  StudentWorkspaceSummary,
  WorkspaceSnapshot,
} from "@modules/workspace-model";
import { isUniqueViolation } from "@server/errors";
import { availableProject, projectExists } from "@server/projects";
import { db, eq, sql, and } from "void/db";

import { userTable } from "../../.void/better-auth-schema";
import { prepareDesignHistory, readStoredVersion } from "./history";
import { splitWorkspaceContent } from "./parts";

export interface WorkspaceWriteContext {
  dueDate: string;
  revision: string | null;
  updatedAt: number | null;
  historyVersion: number | null;
  latestVersion: number;
}

const workspaceKey = (userId: string, projectId: string) =>
  and(eq(workspaces.userId, userId), eq(workspaces.projectId, projectId));

export async function loadWorkspace(
  userId: string,
  projectId: string,
  requireStudent = false,
): Promise<WorkspaceSnapshot | null> {
  const available = requireStudent
    ? sql`${availableProject(projectId)} AND EXISTS (
        SELECT 1 FROM ${userTable}
        WHERE ${userTable.id} = ${userId} AND ${userTable.deleted} = 0 AND COALESCE(${userTable.role}, 'user') != 'admin'
      )`
    : sql`${availableProject(projectId)} AND EXISTS (
        SELECT 1 FROM ${userTable}
        WHERE ${userTable.id} = ${userId} AND ${userTable.deleted} = 0
      )`;
  if (!(await db.get(sql`SELECT 1 WHERE ${available}`))) return null;
  const rows = await db
    .select({
      revision: workspaces.revision,
      updatedAt: workspaces.updatedAt,
      content: workspaceParts.content,
    })
    .from(workspaces)
    .innerJoin(workspaceParts, eq(workspaces.revision, workspaceParts.revision))
    .where(workspaceKey(userId, projectId))
    .orderBy(workspaceParts.part);
  const draft: PersonalWorkspace | null = rows.length
    ? JSON.parse(rows.map((row) => row.content).join(""))
    : null;
  if (draft) draft.model = validateC4File(draft.model);
  return {
    accountId: userId,
    revision: rows[0]?.revision ?? null,
    updatedAt: rows[0]?.updatedAt ?? null,
    draft,
  };
}

export async function listStudentWorkspaces(
  projectId: string,
): Promise<StudentWorkspaceSummary[] | null> {
  if (!(await projectExists(projectId))) return null;
  const rows = await db
    .select({
      id: userTable.id,
      name: userTable.name,
      email: userTable.email,
      revision: workspaces.revision,
      updatedAt: workspaces.updatedAt,
    })
    .from(userTable)
    .leftJoin(
      workspaces,
      and(eq(workspaces.userId, userTable.id), eq(workspaces.projectId, projectId)),
    )
    .where(sql`${userTable.deleted} = 0 AND COALESCE(${userTable.role}, 'user') != 'admin'`)
    .orderBy(
      sql`CASE WHEN ${workspaces.revision} IS NOT NULL THEN 0 ELSE 1 END`,
      userTable.name,
      userTable.email,
    );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    hasWorkspace: Boolean(row.revision),
    updatedAt: row.revision ? row.updatedAt : null,
  }));
}

export async function loadWorkspaceWriteContext(
  userId: string,
  projectId: string,
): Promise<WorkspaceWriteContext | null> {
  const row = await db.get<{
    dueDate: string;
    userActive: number;
    revision: string | null;
    updatedAt: number | null;
    historyVersion: number | null;
    latestVersion: number;
  }>(sql`
    SELECT
      COALESCE(json_extract(${projects.data}, '$.dueDate'), '') AS dueDate,
      EXISTS (
        SELECT 1 FROM ${userTable}
        WHERE ${userTable.id} = ${userId} AND ${userTable.deleted} = 0
      ) AS userActive,
      ${workspaces.revision} AS revision,
      ${workspaces.updatedAt} AS updatedAt,
      ${workspaces.historyVersion} AS historyVersion,
      COALESCE((
        SELECT MAX(${designVersions.version})
        FROM ${designVersions}
        WHERE ${designVersions.userId} = ${userId} AND ${designVersions.projectId} = ${projects.id}
      ), 0) AS latestVersion
    FROM ${projects}
    LEFT JOIN ${workspaces}
      ON ${workspaces.projectId} = ${projects.id} AND ${workspaces.userId} = ${userId}
    WHERE ${projects.id} = ${projectId} AND ${projects.deleted} = 0
  `);
  if (!row || !row.userActive) return null;
  return {
    dueDate: row.dueDate,
    revision: row.revision ?? null,
    updatedAt: row.updatedAt ?? null,
    historyVersion: row.historyVersion ?? null,
    latestVersion: row.latestVersion ?? 0,
  };
}

async function loadWorkspaceDraftByRevision(revision: string): Promise<PersonalWorkspace | null> {
  const rows = await db
    .select({ content: workspaceParts.content })
    .from(workspaceParts)
    .where(eq(workspaceParts.revision, revision))
    .orderBy(workspaceParts.part);
  if (!rows.length) return null;
  const draft: PersonalWorkspace = JSON.parse(rows.map((row) => row.content).join(""));
  draft.model = validateC4File(draft.model);
  return draft;
}

function isIntactModelText(modelText: string): boolean {
  try {
    validateC4File(JSON.parse(modelText));
    return true;
  } catch {
    return false;
  }
}

export async function saveWorkspace(
  userId: string,
  projectId: string,
  previous: string | null,
  draft: PersonalWorkspace,
  savedDraft: DesignEdit | null,
  edits: DesignEdit[],
  revision: string = crypto.randomUUID(),
  editingSession?: string,
  preloaded?: { version: number; head: Awaited<ReturnType<typeof readStoredVersion>> },
) {
  const projectAvailable = sql`${availableProject(projectId)} AND EXISTS (
    SELECT 1 FROM ${userTable} WHERE ${userTable.id} = ${userId} AND ${userTable.deleted} = 0
  )`;
  const updatedAt = Date.now();
  const history = await prepareDesignHistory(
    userId,
    projectId,
    savedDraft,
    edits,
    editingSession,
    preloaded,
  );
  const content = JSON.stringify(draft);
  const partInserts = splitWorkspaceContent(content).map((chunk, part) =>
    db.insert(workspaceParts).values({ revision, part, content: chunk }),
  );
  // Compare-and-swap and insert all parts in one transaction. A stale writer
  // collides with the current owner's unique key; its entire batch rolls back.
  try {
    await db.batch([
      db
        .delete(workspaces)
        .where(and(workspaceKey(userId, projectId), eq(workspaces.revision, previous ?? ""))),
      ...history.statements,
      db
        .insert(workspaces)
        .select(
          sql`SELECT ${revision}, ${projectId}, ${userId}, ${updatedAt}, ${history.version} WHERE ${projectAvailable}`,
        ),
      ...partInserts,
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      // A retry may race the original batch before either request receives its receipt.
      const accepted = await db.get<{ revision: string; updatedAt: number }>(
        sql`SELECT revision, updated_at AS updatedAt FROM ${workspaces}
          WHERE ${workspaceKey(userId, projectId)} AND revision = ${revision}`,
      );
      if (accepted?.revision === revision) return { status: "saved", ...accepted } as const;
      return { status: "conflict" } as const;
    }
    if (!(await projectExists(projectId))) return { status: "missing" } as const;
    throw error;
  }
  return { status: "saved", revision, updatedAt } as const;
}

export async function commitWorkspace(
  userId: string,
  projectId: string,
  context: WorkspaceWriteContext,
  draft: PersonalWorkspace,
  edits: DesignEdit[],
  revision: string = crypto.randomUUID(),
  editingSession?: string,
) {
  const head = context.latestVersion
    ? await readStoredVersion(userId, projectId, context.latestVersion)
    : null;
  if (context.latestVersion && !head) throw new Error("Missing design history head");
  const needsSavedDraft =
    context.revision !== null &&
    context.updatedAt !== null &&
    (context.historyVersion === null ||
      context.historyVersion !== context.latestVersion ||
      (head !== null && !isIntactModelText(head.modelText)));
  let savedDraft: DesignEdit | null = null;
  if (needsSavedDraft && context.revision !== null && context.updatedAt !== null) {
    const storedDraft = await loadWorkspaceDraftByRevision(context.revision);
    if (storedDraft) savedDraft = { ...storedDraft, editedAt: context.updatedAt };
  }
  return saveWorkspace(
    userId,
    projectId,
    context.revision,
    draft,
    savedDraft,
    edits,
    revision,
    editingSession,
    { version: context.latestVersion, head },
  );
}
