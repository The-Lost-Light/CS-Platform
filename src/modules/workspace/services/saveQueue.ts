import {
  MAX_EDITS_PER_SAVE,
  type PersonalWorkspace,
  type PendingEdit,
  type SaveBatch,
} from "../model/personalWorkspace";
import type { SaveError, SaveResult } from "./workspaceApi";

export type SaveStatus =
  | SaveError
  | "draft.saved"
  | "draft.empty"
  | "draft.saving"
  | "draft.unsaved";

type QueuedEdit = PendingEdit & { group?: symbol };

const COALESCE_DELAY_MS = 1500;
const MAX_COALESCE_WAIT_MS = 5000;

function sameItems<T>(before: T[], after: T[]) {
  return (
    before === after ||
    (before.length === after.length &&
      before.every(
        (item, index) =>
          item === after[index] || JSON.stringify(item) === JSON.stringify(after[index]),
      ))
  );
}

export function createSaveQueue(
  initial: PersonalWorkspace,
  revision: string | null,
  write: (
    revision: string | null,
    batch: SaveBatch,
    options?: { keepalive?: boolean },
  ) => Promise<SaveResult>,
  onSaved: (revision: string, updatedAt: number) => void,
  setStatus: (status: SaveStatus) => void,
  onPersisted?: (revision: string, updatedAt: number) => void,
) {
  let editingSession: string | undefined;
  let latest = initial;
  let version = revision;
  const pending: QueuedEdit[] = [];
  let unsentSince: number | undefined;
  let batch: SaveBatch | undefined;
  let batchLimit = MAX_EDITS_PER_SAVE;
  let busy = false;
  let blocked = false;
  let rejected = false;
  let mounted = false;
  let keepaliveRequested = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function schedule(delay: number) {
    if (!timer) timer = setTimeout(() => void flush(), delay);
  }
  async function flush(options?: { keepalive?: boolean }) {
    clearTimeout(timer);
    timer = undefined;
    if (options?.keepalive && pending.length) keepaliveRequested = true;
    if (busy || blocked || rejected || !pending.length) return;
    busy = true;
    editingSession ??= crypto.randomUUID();
    batch ??= {
      writeId: crypto.randomUUID(),
      editingSession,
      edits: pending.slice(0, batchLimit).map(({ draft, editedAt }) => ({ draft, editedAt })),
    };
    if (mounted) setStatus("draft.saving");
    try {
      const useKeepalive = keepaliveRequested || !mounted;
      const result = await (useKeepalive
        ? write(version, batch, { keepalive: true })
        : write(version, batch));
      if (!result.ok) {
        const invalid = result.error === "draft.tooLarge" || result.invalidContent;
        if (invalid && batch.edits.length > 1) {
          batchLimit = Math.ceil(batch.edits.length / 2);
          batch = undefined;
          schedule(0);
          return;
        }
        if (mounted) setStatus(result.error);
        if (invalid) {
          batch = undefined;
          // A rejected state cannot be committed. Let the next correction save normally.
          if (pending.length > 1) {
            pending.shift();
            unsentSince = pending[0]?.editedAt;
            schedule(0);
          } else rejected = true;
        } else if (result.retry) {
          if (mounted) schedule(5000);
        } else {
          blocked = true;
        }
        return;
      }
      pending.splice(0, batch.edits.length);
      batch = undefined;
      batchLimit = MAX_EDITS_PER_SAVE;
      unsentSince = pending.length ? pending[0].editedAt : undefined;
      version = result.revision;
      if (!pending.length) keepaliveRequested = false;
      onPersisted?.(version, result.updatedAt);
      if (mounted) {
        onSaved(version, result.updatedAt);
        setStatus(pending.length ? "draft.unsaved" : "draft.saved");
      }
      if (pending.length) schedule(0);
    } catch {
      if (mounted) {
        setStatus("draft.saveError");
        schedule(5000);
      }
    } finally {
      busy = false;
    }
  }
  return {
    flush,
    hasPendingChanges: () => pending.length > 0,
    mount() {
      mounted = true;
      keepaliveRequested = false;
      return () => {
        mounted = false;
        if (pending.length) keepaliveRequested = true;
        void flush({ keepalive: true });
      };
    },
    update(this: void, change: Partial<PersonalWorkspace>, group?: symbol) {
      if (blocked) return;
      const next = { ...latest, ...change };
      if (
        latest.designDoc === next.designDoc &&
        latest.repoUrl === next.repoUrl &&
        sameItems(latest.model.nodes, next.model.nodes) &&
        sameItems(latest.model.relationships, next.model.relationships)
      )
        return;
      latest = next;
      if (rejected) {
        pending.shift();
        rejected = false;
      }
      const now = Date.now();
      const inFlight = batch ? batch.edits.length : 0;
      const last = pending.length > inFlight ? pending[pending.length - 1] : undefined;
      if (group !== undefined && last?.group === group) {
        pending[pending.length - 1] = { draft: next, editedAt: now, group };
      } else {
        if (pending.length === inFlight) unsentSince = now;
        pending.push({ draft: next, editedAt: now, group });
      }
      if (mounted) setStatus("draft.unsaved");
      if (!busy) {
        if (group === undefined) {
          schedule(1000);
        } else {
          const elapsed = unsentSince === undefined ? 0 : now - unsentSince;
          const delay = Math.min(COALESCE_DELAY_MS, Math.max(0, MAX_COALESCE_WAIT_MS - elapsed));
          clearTimeout(timer);
          timer = setTimeout(() => void flush(), delay);
        }
      }
    },
  };
}
