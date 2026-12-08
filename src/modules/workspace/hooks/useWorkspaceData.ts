import type { ProjectMode } from "@modules/projects";
import { useAsyncLoad } from "@shared/useAsyncLoad";

import { loadGroupWorkspaces, loadSnapshot, loadStudentWorkspaces } from "../services/workspaceApi";

export function useWorkspaceSnapshot(
  projectId: string,
  accountId: string,
  enabled = true,
  actorId = accountId,
  mode: ProjectMode = "group",
) {
  const key = JSON.stringify([projectId, accountId, actorId, mode]);
  const { data, error, reload } = useAsyncLoad(
    (signal) => loadSnapshot(projectId, accountId, signal, actorId, mode),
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

export function useStudentWorkspaces(projectId: string, enabled: boolean) {
  const { data, loading, error, reload } = useAsyncLoad(
    (signal) => loadStudentWorkspaces(projectId, signal),
    { key: projectId, enabled },
  );
  return { students: data ?? [], loading, error, retry: reload };
}
