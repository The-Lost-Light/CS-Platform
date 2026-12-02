import { usePageNavigation } from "@app/usePageNavigation";
import { useAuth } from "@modules/auth";
import { useI18n } from "@modules/i18n";
import type { Project } from "@modules/projects";
import { PersonalProject } from "@modules/workspace";
import { LoadingPanel, PageContainer } from "@shared/ui";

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
  if (!activeProject || !currentUser?.id)
    return (
      <PageContainer variant={showingStudentList ? "default" : "workspace"}>
        <LoadingPanel label={t("common.loading")} />
      </PageContainer>
    );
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
