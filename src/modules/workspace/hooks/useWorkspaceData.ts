import type { Project, ProjectMode } from "@modules/projects";
import { useAsyncLoad } from "@shared/useAsyncLoad";

import type { WorkspaceSubject } from "../model/workspaceList";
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

export function useWorkspaceSubjects(project: Project, enabled: boolean) {
  const load = project.mode === "group" ? loadGroupWorkspaces : loadStudentWorkspaces;
  const { data, loading, error, reload } = useAsyncLoad<WorkspaceSubject[]>(
    (signal) => load(project.id, signal),
    { key: JSON.stringify([project.id, project.mode]), enabled },
  );
  return { subjects: data ?? [], loading, error, retry: reload };
}
