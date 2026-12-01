import { usePageNavigation } from "@app/usePageNavigation";
import { useAuth } from "@modules/auth";
import { useI18n } from "@modules/i18n";
import type { Project } from "@modules/projects";
import { PersonalProject } from "@modules/workspace";
import { LoadingPanel } from "@shared/ui";

export default function ProjectPage({ project: loadedProject }: { project?: Project }) {
  const { t } = useI18n();
  const {
    selectedProject,
    showingStudentList,
    selectedStudentId,
    selectStudent,
    markWorkspaceSaved,
  } = usePageNavigation();
  const { currentUser } = useAuth();
  const activeProject = loadedProject ?? selectedProject;
  if (!activeProject || !currentUser?.id) return <LoadingPanel label={t("common.loading")} />;
  return (
    <PersonalProject
      key={currentUser.id + "/" + activeProject.id}
      project={activeProject}
      accountId={currentUser.id}
      isAdmin={currentUser.role === "admin"}
      initialShowStudentList={showingStudentList}
      initialStudentId={selectedStudentId}
      onStudentChange={selectStudent}
      onWorkspaceSaved={markWorkspaceSaved}
    />
  );
}
