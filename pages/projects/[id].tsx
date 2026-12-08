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
    showingGroupList,
    selectedGroupId,
    showingStudentList,
    selectedStudentId,
    selectGroup,
    selectStudent,
    markWorkspaceSaved,
  } = usePageNavigation();
  const { currentUser } = useAuth();
  const activeProject = loadedProject ?? selectedProject;
  const showingList = activeProject
    ? activeProject.mode === "group"
      ? showingGroupList
      : showingStudentList
    : showingGroupList || showingStudentList;
  if (!activeProject || !currentUser?.id)
    return (
      <PageContainer variant={showingList ? "default" : "workspace"}>
        <LoadingPanel label={t("common.loading")} />
      </PageContainer>
    );
  const isGroup = activeProject.mode === "group";
  return (
    <PersonalProject
      key={currentUser.id + "/" + activeProject.id}
      project={activeProject}
      accountId={currentUser.id}
      isAdmin={currentUser.role === "admin"}
      initialShowList={showingList}
      initialSubjectId={isGroup ? selectedGroupId : selectedStudentId}
      onSubjectChange={isGroup ? selectGroup : selectStudent}
      onWorkspaceSaved={markWorkspaceSaved}
    />
  );
}
