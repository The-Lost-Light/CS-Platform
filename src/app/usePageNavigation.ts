import { useProjectCatalog } from "@modules/catalog";
import type { Project } from "@modules/projects";
import { useParams, useRouter } from "@void/react";

export function usePageNavigation() {
  const { projects, groupSummary, workspaceStatuses, markWorkspaceSaved } = useProjectCatalog();
  const router = useRouter();
  const { id } = useParams();
  const selectedProject = id ? projects.find((project) => project.id === id) : undefined;
  const showingGroupList = router.query.get("groups") === "1";
  const selectedGroupId = router.query.get("group") ?? "";

  const openProject = (project: Project) => {
    void router.visit(`/projects/${encodeURIComponent(project.id)}`);
  };

  const openGroupProjects = (project: Project) => {
    void router.visit(`/projects/${encodeURIComponent(project.id)}?groups=1`);
  };

  const selectGroup = (groupId: string) => {
    if (!id) return;
    const base = `/projects/${encodeURIComponent(id)}`;
    const url = groupId ? `${base}?group=${encodeURIComponent(groupId)}` : `${base}?groups=1`;
    void router.visit(url, { replace: true, preserveState: true, preserveScroll: true });
  };

  return {
    projects,
    groupSummary,
    workspaceStatuses,
    markWorkspaceSaved,
    selectedProject,
    showingGroupList,
    selectedGroupId,
    openProject,
    openGroupProjects,
    selectGroup,
  };
}
