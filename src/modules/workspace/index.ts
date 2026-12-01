export {
  emptyModel,
  MAX_EDITS_PER_SAVE,
  type DesignEdit,
  type DesignVersion,
  type PersonalWorkspace,
  type StudentWorkspaceSummary,
  type WorkspaceSnapshot,
} from "./model/personalWorkspace";
export { appendDesignSession, type DesignSession } from "./model/designSession";
export { shouldAutoSyncRepo, type WorkspaceTab } from "./hooks/useProjectWorkspace";
export { PersonalProject } from "./ui/PersonalProject";
export { ProjectWorkspace } from "./ui/ProjectWorkspace";
export { StudentWorkspaceList } from "./ui/StudentWorkspaceList";
