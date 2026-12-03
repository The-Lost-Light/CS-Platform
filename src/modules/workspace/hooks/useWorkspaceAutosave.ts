import {
  emptyModel,
  type PersonalWorkspace,
  type WorkspaceSnapshot,
} from "@modules/workspace-model";
import { useEffect, useEffectEvent, useState } from "react";

import { createSaveQueue, type SaveStatus } from "../services/saveQueue";
import { pollWorkspace, saveDraft } from "../services/workspaceApi";

export function useWorkspaceAutosave(
  projectId: string,
  snapshot: WorkspaceSnapshot,
  enabled: boolean,
  onSaved: (revision: string, updatedAt: number) => void,
  onDeadlineLocked?: () => void,
  onPersisted?: (revision: string, updatedAt: number) => void,
  actorId = snapshot.accountId,
  onRemote?: (next: PersonalWorkspace, previous: PersonalWorkspace, updatedAt: number) => void,
) {
  const [status, setStatus] = useState<SaveStatus>(
    snapshot.revision ? "draft.saved" : "draft.empty",
  );
  const notifyDeadlineLocked = useEffectEvent(() => onDeadlineLocked?.());
  useEffect(() => {
    if (status === "draft.deadlinePassed") notifyDeadlineLocked();
  }, [status]);
  const [queue] = useState(() =>
    createSaveQueue(
      snapshot.draft ?? { designDoc: "", model: emptyModel(), repoUrl: "" },
      snapshot.revision,
      (revision, batch, options) =>
        saveDraft(projectId, actorId, revision, batch, options, snapshot.accountId),
      onSaved,
      setStatus,
      onPersisted,
      {
        read: (revision, signal) =>
          pollWorkspace(projectId, snapshot.accountId, actorId, revision, signal),
        apply: (next, previous, time) => onRemote?.(next, previous, time),
      },
    ),
  );
  useEffect(() => {
    if (!enabled) return;
    const unmount = queue.mount();
    const controller = new AbortController();
    let checking = false;
    async function refresh() {
      if (checking || document.visibilityState === "hidden") return;
      checking = true;
      try {
        await queue.refresh(controller.signal);
      } catch {
        // A transient read failure is retried on the next poll.
      } finally {
        checking = false;
      }
    }
    const interval = setInterval(() => void refresh(), 4000);
    function onVisibilityChange() {
      if (document.visibilityState === "hidden") void queue.flush({ keepalive: true });
      else void refresh();
    }
    function beforeUnload(event: BeforeUnloadEvent) {
      if (queue.hasPendingChanges()) {
        event.preventDefault();
        event.returnValue = true;
        void queue.flush({ keepalive: true });
      }
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      clearInterval(interval);
      controller.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", beforeUnload);
      unmount();
    };
  }, [enabled, queue]);
  return { status, update: enabled ? queue.update : undefined };
}
