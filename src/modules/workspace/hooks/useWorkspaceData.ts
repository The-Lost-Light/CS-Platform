import { useAsyncLoad } from "@shared/useAsyncLoad";

import { loadGroupWorkspaces, loadSnapshot } from "../services/workspaceApi";

export function useWorkspaceSnapshot(
  projectId: string,
  accountId: string,
  enabled = true,
  actorId = accountId,
) {
  const key = JSON.stringify([projectId, accountId, actorId]);
  const { data, error, reload } = useAsyncLoad(
    (signal) => loadSnapshot(projectId, accountId, signal, actorId),
    { key, enabled },
  );
  return { snapshot: data, error, retry: reload };
}

export function useGroupWorkspaces(projectId: string, enabled: boolean) {
  const { data, loading, error, reload } = useAsyncLoad(
    (signal) => loadGroupWorkspaces(projectId, signal),
    { key: projectId, enabled },
  );
  return { groups: data ?? [], loading, error, retry: reload };
}
