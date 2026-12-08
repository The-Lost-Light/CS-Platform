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
  const showingStudentList = router.query.get("students") === "1";
  const selectedStudentId = router.query.get("student") ?? "";

  const openProject = (project: Project) => {
    void router.visit(`/projects/${encodeURIComponent(project.id)}`);
  };

  const openSubmissions = (project: Project) => {
    const query = project.mode === "group" ? "groups=1" : "students=1";
    void router.visit(`/projects/${encodeURIComponent(project.id)}?${query}`);
  };

  const selectGroup = (groupId: string) => {
    if (!id) return;
    const base = `/projects/${encodeURIComponent(id)}`;
    const url = groupId ? `${base}?group=${encodeURIComponent(groupId)}` : `${base}?groups=1`;
    void router.visit(url, { replace: true, preserveState: true, preserveScroll: true });
  };

  const selectStudent = (studentId: string) => {
    if (!id) return;
    const base = `/projects/${encodeURIComponent(id)}`;
    const url = studentId
      ? `${base}?student=${encodeURIComponent(studentId)}`
      : `${base}?students=1`;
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
    showingStudentList,
    selectedStudentId,
    openProject,
    openSubmissions,
    selectGroup,
    selectStudent,
  };
}
