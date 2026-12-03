import type { Project, ProjectWorkspaceStatus } from "@modules/projects";
import type { GroupDirectory, GroupSummary } from "@shared/courseGroups";
import { createContext, useContext } from "react";

export const CatalogContext = createContext<{
  projects: Project[];
  groupSummary: GroupSummary;
  workspaceStatuses: Record<string, ProjectWorkspaceStatus>;
  addProject: (project: Project) => void;
  removeProject: (id: string) => void;
  replaceProjects: (projects: Project[]) => void;
  markWorkspaceSaved: (projectId: string, updatedAt: number, groupId?: string) => void;
  syncGroupDirectory: (directory: GroupDirectory) => void;
} | null>(null);

export function useProjectCatalog() {
  const context = useContext(CatalogContext);
  if (!context) throw new Error("ProjectCatalogProvider is required");
  return context;
}
