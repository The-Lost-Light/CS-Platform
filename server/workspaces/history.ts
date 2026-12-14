import { courseGroups, designVersions, designVersionParts, groupMembers } from "@db/schema";
import { validateC4File } from "@modules/c4-model";
import type { ProjectMode } from "@modules/projects";
import {
  appendDesignSession,
  emptyModel,
  type DesignEdit,
  type DesignSession,
  type DesignSessionPage,
  type DesignVersion,
} from "@modules/workspace-model";
import { availableProject } from "@server/projects";
import { and, db, eq, sql } from "void/db";

import { userTable } from "../../.void/better-auth-schema";
import { splitWorkspaceContent } from "./parts";

const key = (userId: string, projectId: string) =>
  and(eq(designVersions.userId, userId), eq(designVersions.projectId, projectId));

export async function latestDesignVersion(userId: string, projectId: string) {
  const row = await db.get<{ version: number }>(sql`SELECT COALESCE(MAX(version), 0) AS version
    FROM ${designVersions} WHERE ${key(userId, projectId)}`);
  return row?.version ?? 0;
}

export async function groupHistoryAvailable(groupId: string, projectId: string) {
  return Boolean(
    await db.get(
      sql`SELECT 1 FROM ${courseGroups} WHERE ${courseGroups.id} = ${groupId} AND ${availableProject(projectId)}`,
    ),
  );
}

export async function studentHistoryAvailable(userId: string, projectId: string) {
  return Boolean(
    await db.get(
      sql`SELECT 1 FROM ${userTable}
        WHERE ${userTable.id} = ${userId}
          AND ${userTable.deleted} = 0
          AND COALESCE(${userTable.role}, 'user') != 'admin'
          AND ${availableProject(projectId)}`,
    ),
  );
}

// Offsets are UTF-16 indices. JSON escapes lone surrogate halves in replacement text.
type Splice = [start: number, removed: number, inserted: string];
type Delta = { designDoc?: Splice; model?: Splice };
const README_CHANGED = 1;
const MODEL_CHANGED = 2;

function difference(before: string, after: string): Splice | undefined {
  if (before === after) return;
  let start = 0;
  let end = 0;
  const length = Math.min(before.length, after.length);
  while (start < length && before[start] === after[start]) start++;
  while (end < length - start && before[before.length - 1 - end] === after[after.length - 1 - end])
    end++;
  return [start, before.length - start - end, after.slice(start, after.length - end)];
}

function applySplice(value: string, change?: Splice) {
  if (!change) return value;
  const [start, removed, inserted] = change;
  return value.slice(0, start) + inserted + value.slice(start + removed);
}

// A checkpoint bounds replay to at most 31 small deltas, including for large C4 imports.
export async function prepareDesignHistory(
  userId: string,
  projectId: string,
  editorId: string | null,
  savedDraft: DesignEdit | null,
  edits: DesignEdit[],
  editingSession?: string,
  preloaded?: { version: number; head: Awaited<ReturnType<typeof readStoredVersion>> },
) {
  let version = preloaded ? preloaded.version : await latestDesignVersion(userId, projectId);
  const head = preloaded
    ? preloaded.head
    : version
      ? await readStoredVersion(userId, projectId, version)
      : null;
  if (version && !head) throw new Error("Missing design history head");
  let doc = head?.designDoc ?? "";
  let modelText = head?.modelText ?? JSON.stringify(emptyModel());
  let lastModel: DesignEdit["model"] | undefined;
  const statements = [];
  // A legacy writer or a restored draft may have moved ahead of the archive.
  // Preserve that independently saved state before replacing the workspace.
  for (const edit of savedDraft ? [savedDraft, ...edits] : edits) {
    const nextModel = lastModel === edit.model ? modelText : JSON.stringify(edit.model);
    lastModel = edit.model;
    const delta: Delta = {
      designDoc: difference(doc, edit.designDoc),
      model: difference(modelText, nextModel),
    };
    if (!delta.designDoc && !delta.model) continue;
    doc = edit.designDoc;
    modelText = nextModel;
    const id = crypto.randomUUID();
    version++;
    const patch = JSON.stringify(delta);
    const checkpoint = edit === savedDraft || version % 32 === 1 || patch.length > 32 * 1024;
    const content = checkpoint ? JSON.stringify({ designDoc: doc, model: edit.model }) : patch;
    statements.push(
      db.insert(designVersions).values({
        id,
        userId,
        projectId,
        version,
        editedAt: edit.editedAt,
        // The current writer did not necessarily author the recovered draft.
        editorId: edit === savedDraft ? null : editorId,
        editingSession: edit === savedDraft ? null : editingSession,
        checkpoint,
        changedFields: (delta.designDoc ? README_CHANGED : 0) | (delta.model ? MODEL_CHANGED : 0),
      }),
    );
    for (const [part, chunk] of splitWorkspaceContent(content).entries()) {
      statements.push(db.insert(designVersionParts).values({ id, part, content: chunk }));
    }
  }
  return { statements, version };
}

export async function readStoredVersion(userId: string, projectId: string, version: number) {
  const scope = key(userId, projectId);
  const rows = await db
    .select({
      version: designVersions.version,
      editedAt: designVersions.editedAt,
      checkpoint: designVersions.checkpoint,
      part: designVersionParts.part,
      content: designVersionParts.content,
    })
    .from(designVersions)
    .innerJoin(designVersionParts, eq(designVersions.id, designVersionParts.id))
    .where(
      and(
        scope,
        sql`${designVersions.version} BETWEEN (
      SELECT MAX(version) FROM ${designVersions} WHERE ${scope} AND checkpoint = 1 AND version <= ${version}
    ) AND ${version}`,
      ),
    )
    .orderBy(designVersions.version, designVersionParts.part);
  const last = rows.at(-1);
  if (last?.version !== version) return null;
  let doc = "";
  let model = "";
  let parts: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    parts.push(row.content);
    if (rows[i + 1]?.version === row.version) continue;
    const data = JSON.parse(parts.join(""));
    parts = [];
    if (row.checkpoint) {
      doc = data.designDoc;
      // Migrated workspaces include repoUrl. New checkpoints already have the exact
      // serialized field order used for the following character offsets.
      model = JSON.stringify("repoUrl" in data ? validateC4File(data.model) : data.model);
    } else {
      const delta: Delta = data;
      doc = applySplice(doc, delta.designDoc);
      model = applySplice(model, delta.model);
    }
  }
  return { version, editedAt: last.editedAt, designDoc: doc, modelText: model };
}

export async function readDesignVersion(
  userId: string,
  projectId: string,
  version: number,
): Promise<DesignVersion | null> {
  const stored = await readStoredVersion(userId, projectId, version);
  if (!stored) return null;
  const { modelText, ...content } = stored;
  return { ...content, model: validateC4File(JSON.parse(modelText)) };
}

async function readChangesPage(userId: string, projectId: string, after: number) {
  const limit = 256;
  const rows = await db
    .select({
      version: designVersions.version,
      fields: designVersions.changedFields,
      editedAt: designVersions.editedAt,
      editingSession: designVersions.editingSession,
      editor: { id: userTable.id, name: userTable.name },
    })
    .from(designVersions)
    .leftJoin(
      userTable,
      and(eq(userTable.id, designVersions.editorId), eq(userTable.deleted, false)),
    )
    .where(and(key(userId, projectId), sql`${designVersions.version} > ${after}`))
    .orderBy(designVersions.version)
    .limit(limit + 1);
  const changes = [];
  let legacyReads = 0;
  let cursor = after;
  for (const row of rows.slice(0, limit)) {
    let fields = row.fields;
    if (fields === null) {
      // Older checkpoints store both documents, even when only one changed.
      // Bound the number of large snapshots replayed in one HTTP request.
      if (legacyReads === 2) break;
      legacyReads++;
      const previous =
        row.version === 1 ? null : await readStoredVersion(userId, projectId, row.version - 1);
      const current = await readStoredVersion(userId, projectId, row.version);
      if (!current || (row.version > 1 && !previous)) throw new Error("Missing design version");
      fields =
        (current.designDoc !== (previous?.designDoc ?? "") ? README_CHANGED : 0) |
        (current.modelText !== (previous?.modelText ?? JSON.stringify(emptyModel()))
          ? MODEL_CHANGED
          : 0);
    }
    if (fields) changes.push({ ...row, fields });
    cursor = row.version;
  }
  return { changes, next: (rows.at(-1)?.version ?? cursor) > cursor ? cursor : null };
}

export async function listDesignChanges(userId: string, projectId: string, after: number) {
  const { changes, next } = await readChangesPage(userId, projectId, after);
  return {
    readme: changes.filter((row) => row.fields & README_CHANGED).map((row) => row.version),
    diagram: changes.filter((row) => row.fields & MODEL_CHANGED).map((row) => row.version),
    next,
  };
}

function currentGroupMembers(groupId: string) {
  return db
    .select({ id: userTable.id, name: userTable.name })
    .from(groupMembers)
    .innerJoin(userTable, eq(userTable.id, groupMembers.userId))
    .where(
      and(
        eq(groupMembers.groupId, groupId),
        eq(userTable.deleted, false),
        sql`COALESCE(${userTable.role}, 'user') != 'admin'`,
      ),
    )
    .orderBy(userTable.name, userTable.id);
}

export async function listDesignSessions(
  userId: string,
  projectId: string,
  after: number,
  mode: ProjectMode,
): Promise<DesignSessionPage> {
  const { changes, next } = await readChangesPage(userId, projectId, after);
  const sessions: DesignSession[] = [];
  for (const { version, editedAt, editingSession, fields, editor } of changes) {
    const document = {
      firstVersion: version,
      version,
      count: 1,
      startedAt: editedAt,
      endedAt: editedAt,
    };
    appendDesignSession(sessions, {
      editingSession,
      ...(mode === "group" && { editor }),
      startedAt: editedAt,
      endedAt: editedAt,
      readme: fields & README_CHANGED ? document : null,
      diagram: fields & MODEL_CHANGED ? document : null,
    });
  }
  if (mode === "group" && after === 0) {
    return { sessions, next, members: await currentGroupMembers(userId) };
  }
  return { sessions, next };
}
