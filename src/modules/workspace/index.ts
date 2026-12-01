export {
  appendDesignSession,
  type DesignSession,
  emptyModel,
  MAX_EDITS_PER_SAVE,
  type DesignEdit,
  type DesignVersion,
  type PersonalWorkspace,
  type StudentWorkspaceSummary,
  type WorkspaceSnapshot,
} from "@modules/workspace-model";
export { shouldAutoSyncRepo, type WorkspaceTab } from "./hooks/useProjectWorkspace";
export { PersonalProject } from "./ui/PersonalProject";
export { ProjectWorkspace } from "./ui/ProjectWorkspace";
export { StudentWorkspaceList } from "./ui/StudentWorkspaceList";
