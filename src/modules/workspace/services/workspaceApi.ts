import type { ProjectMode } from "@modules/projects";
import {
  appendDesignSession,
  type DesignEditor,
  type DesignSession,
  type DesignSessionPage,
  type SessionDocument,
  type DesignVersion,
  type GroupWorkspaceSummary,
  type SaveBatch,
  type StudentWorkspaceSummary,
  type WorkspaceSnapshot,
} from "@modules/workspace-model";
import { isRecord } from "@shared/isRecord";

function workspaceUrl(projectId: string) {
  return `/api/projects/${encodeURIComponent(projectId)}/workspace`;
}

async function loadWorkspaceJson<T>(
  projectId: string,
  query: string,
  signal: AbortSignal,
): Promise<T> {
  const response = await fetch(workspaceUrl(projectId) + query, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Load failed");
  return response.json();
}

export async function loadSnapshot(
  projectId: string,
  accountId: string,
  signal: AbortSignal,
  actorId = accountId,
  mode: ProjectMode = "group",
) {
  const params = new URLSearchParams();
  if (actorId !== accountId) {
    params.set(mode === "group" ? "groupId" : "userId", accountId);
  }
  const query = params.size ? "?" + params.toString() : "";
  const response = await fetch(workspaceUrl(projectId) + query, {
    cache: "no-store",
    signal,
    headers: { "X-Workspace-Account": actorId },
  });
  if (!response.ok) throw new Error("Load failed");
  const snapshot: WorkspaceSnapshot = await response.json();
  if (snapshot.accountId !== accountId && snapshot.accountId !== snapshot.groupId)
    throw new Error("Session changed");
  return snapshot;
}

export async function pollWorkspace(
  projectId: string,
  ownerId: string,
  actorId: string,
  revision: string | null,
  signal?: AbortSignal,
): Promise<WorkspaceSnapshot | "inaccessible" | null> {
  const params = new URLSearchParams({ since: revision ?? "" });
  if (ownerId !== actorId) params.set("groupId", ownerId);
  const response = await fetch(`${workspaceUrl(projectId)}?${params}`, {
    cache: "no-store",
    signal,
    headers: { "X-Workspace-Account": actorId },
  });
  if (response.status === 204) return null;
  if ([401, 403, 404].includes(response.status)) return "inaccessible";
  if (!response.ok) throw new Error("Load failed");
  const snapshot: WorkspaceSnapshot = await response.json();
  return snapshot.accountId === ownerId ? snapshot : "inaccessible";
}

export async function loadGroupWorkspaces(
  projectId: string,
  signal: AbortSignal,
): Promise<GroupWorkspaceSummary[]> {
  const data = await loadWorkspaceJson<{ groups: GroupWorkspaceSummary[] }>(
    projectId,
    "?list=groups",
    signal,
  );
  return data.groups;
}

export async function loadStudentWorkspaces(
  projectId: string,
  signal: AbortSignal,
): Promise<StudentWorkspaceSummary[]> {
  const data = await loadWorkspaceJson<{ students: StudentWorkspaceSummary[] }>(
    projectId,
    "?list=students",
    signal,
  );
  return data.students;
}

export type SaveError =
  | "draft.accessLost"
  | "draft.conflict"
  | "draft.session"
  | "draft.deadlinePassed"
  | "draft.tooLarge"
  | "draft.invalidRepo"
  | "draft.saveError";

async function historyJson<T>(
  projectId: string,
  accountId: string,
  query: Record<string, string>,
  signal: AbortSignal,
  mode?: ProjectMode,
): Promise<T> {
  const isGroup = mode ? mode === "group" : accountId.startsWith("group-");
  const params = new URLSearchParams({
    [isGroup ? "groupId" : "userId"]: accountId,
    ...query,
  });
  const response = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/design-history?${params}`,
    { cache: "no-store", signal },
  );
  if (!response.ok) throw new Error("History unavailable");
  return response.json();
}

const MAX_DESIGN_VERSION_CACHE_ENTRIES = 200;
const designVersionCache = new Map<string, DesignVersion>();

function designVersionCacheKey(projectId: string, accountId: string, version: number): string {
  return JSON.stringify([projectId, accountId, version]);
}

export function getCachedDesignVersion(
  projectId: string,
  accountId: string,
  version: number,
): DesignVersion | undefined {
  if (version <= 0) return undefined;
  const key = designVersionCacheKey(projectId, accountId, version);
  const cached = designVersionCache.get(key);
  if (!cached) return undefined;
  designVersionCache.delete(key);
  designVersionCache.set(key, cached);
  return cached;
}

function setCachedDesignVersion(
  projectId: string,
  accountId: string,
  version: number,
  snapshot: DesignVersion,
): void {
  if (version <= 0) return;
  const key = designVersionCacheKey(projectId, accountId, version);
  if (designVersionCache.has(key)) {
    designVersionCache.delete(key);
  } else if (designVersionCache.size >= MAX_DESIGN_VERSION_CACHE_ENTRIES) {
    const oldestKey = designVersionCache.keys().next().value;
    if (oldestKey !== undefined) designVersionCache.delete(oldestKey);
  }
  designVersionCache.set(key, snapshot);
}

export function clearDesignVersionCache(): void {
  designVersionCache.clear();
}

export async function loadDesignVersion(
  projectId: string,
  accountId: string,
  version: number,
  signal: AbortSignal,
  mode?: ProjectMode,
): Promise<DesignVersion> {
  const cached = getCachedDesignVersion(projectId, accountId, version);
  if (cached) return cached;
  const loaded = await historyJson<DesignVersion>(
    projectId,
    accountId,
    { version: String(version) },
    signal,
    mode,
  );
  setCachedDesignVersion(projectId, accountId, version, loaded);
  return loaded;
}

type HistoryEntry = SessionDocument & Pick<DesignSession, "editor">;

export interface DesignHistorySessions {
  sessions: DesignSession[];
  members?: DesignEditor[];
  readme: HistoryEntry[];
  diagram: HistoryEntry[];
}

export async function loadDesignSessions(
  projectId: string,
  accountId: string,
  signal: AbortSignal,
  mode?: ProjectMode,
): Promise<DesignHistorySessions> {
  const sessions: DesignSession[] = [];
  let members: DesignEditor[] | undefined;
  let after: number | null = 0;
  do {
    const page: DesignSessionPage = await historyJson(
      projectId,
      accountId,
      { sessionsAfter: String(after) },
      signal,
      mode,
    );
    if (!Array.isArray(page.sessions) || (page.next !== null && typeof page.next !== "number")) {
      throw new Error("History unavailable");
    }
    if (after === 0) members = page.members;
    for (const session of page.sessions) appendDesignSession(sessions, session);
    after = page.next;
  } while (after !== null);
  function versionsFor(tab: "readme" | "diagram"): HistoryEntry[] {
    return sessions.flatMap((session) => {
      const entry = session[tab];
      if (!entry) return [];
      return session.editor === undefined ? [entry] : [{ ...entry, editor: session.editor }];
    });
  }
  return { sessions, members, readme: versionsFor("readme"), diagram: versionsFor("diagram") };
}

export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      i + 1 < value.length &&
      value.charCodeAt(i + 1) >= 0xdc00 &&
      value.charCodeAt(i + 1) <= 0xdfff
    ) {
      bytes += 4;
      i++;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export type SaveResult =
  | { ok: true; revision: string; updatedAt: number }
  | { ok: false; error: SaveError; retry: boolean; invalidContent?: boolean };

export async function saveDraft(
  projectId: string,
  accountId: string,
  revision: string | null,
  batch: SaveBatch,
  options?: { keepalive?: boolean },
  ownerId = accountId,
): Promise<SaveResult> {
  const { draft, editedAt } = batch.edits[batch.edits.length - 1];
  const earlierJson: string[] = [];
  let earlierBytes = 0;
  for (let i = batch.edits.length - 2; i >= 0; i--) {
    const edit = batch.edits[i];
    const next = batch.edits[i + 1].draft;
    const item = {
      editedAt: edit.editedAt,
      designDoc: edit.draft.designDoc === next.designDoc ? undefined : edit.draft.designDoc,
      model: edit.draft.model === next.model ? undefined : edit.draft.model,
    };
    const serialized = JSON.stringify(item);
    earlierBytes += utf8ByteLength(serialized);
    if (earlierBytes > 1024 * 1024) return { ok: false, error: "draft.tooLarge", retry: false };
    earlierJson.push(serialized);
  }
  const envelope = JSON.stringify({
    revision,
    draft,
    editedAt,
    writeId: batch.writeId,
    editingSession: batch.editingSession,
  });
  const body = `${envelope.slice(0, -1)},"earlier":[${earlierJson.join(",")}]}`;
  const bytes = utf8ByteLength(body);
  if (bytes > 6 * 1024 * 1024) return { ok: false, error: "draft.tooLarge", retry: false };
  const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
  const target = ownerId === accountId ? "" : `?groupId=${encodeURIComponent(ownerId)}`;
  const response = await fetch(workspaceUrl(projectId) + target, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Workspace-Account": accountId },
    body,
    keepalive: bytes <= 60 * 1024 && Boolean(options?.keepalive || hidden),
  });
  if (response.ok) {
    const data: { revision: string; updatedAt: number } = await response.json();
    return { ok: true, revision: data.revision, updatedAt: data.updatedAt };
  }
  let error: SaveError = "draft.saveError";
  if (response.status === 409) error = "draft.conflict";
  else if (response.status === 404) error = "draft.accessLost";
  else if (response.status === 401) error = "draft.session";
  else if (response.status === 403) {
    const body = await response.json().catch(() => null);
    error =
      isRecord(body) && body.error === "deadlinePassed" ? "draft.deadlinePassed" : "draft.session";
  } else if (response.status === 413) error = "draft.tooLarge";
  else if (response.status === 400) {
    const body = await response.json().catch(() => null);
    if (isRecord(body) && body.error === "repo") error = "draft.invalidRepo";
  }
  return {
    ok: false,
    error,
    retry: response.status >= 500,
    invalidContent: response.status === 400,
  };
}
