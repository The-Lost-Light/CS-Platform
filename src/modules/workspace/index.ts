export {
  appendDesignSession,
  type DesignSession,
  emptyModel,
  MAX_EDITS_PER_SAVE,
  type DesignEdit,
  type DesignVersion,
  type GroupWorkspaceSummary,
  type PersonalWorkspace,
  type StudentWorkspaceSummary,
  type WorkspaceSnapshot,
} from "@modules/workspace-model";
export { shouldAutoSyncRepo } from "./hooks/useProjectWorkspace";
export { buildWorkspaceList } from "./model/workspaceList";
export { PersonalProject } from "./ui/PersonalProject";
export { ProjectWorkspace } from "./ui/ProjectWorkspace";
export { WorkspaceList } from "./ui/WorkspaceList";
