import { useAuth } from "@modules/auth";
import { useProjectCatalog } from "@modules/catalog";
import { useI18n } from "@modules/i18n";
import {
  PROJECT_MODES,
  submissionHref,
  submissionParams,
  type Project,
  type ProjectMode,
} from "@modules/projects";
import { PersonalProject } from "@modules/workspace";
import { LoadingPanel, PageContainer } from "@shared/ui";
import { useParams, useRouter } from "@void/react";

export default function ProjectPage({ project: loadedProject }: { project?: Project }) {
  const { t } = useI18n();
  const { currentUser } = useAuth();
  const { projects, markWorkspaceSaved } = useProjectCatalog();
  const { id } = useParams();
  const router = useRouter();
  const activeProject = loadedProject ?? projects.find((project) => project.id === id);
  const listRequested = (mode: ProjectMode) =>
    router.query.get(submissionParams[mode].list) === "1";
  const showingList = activeProject
    ? listRequested(activeProject.mode)
    : PROJECT_MODES.some(listRequested);
  if (!activeProject || !currentUser?.id)
    return (
      <PageContainer variant={showingList ? "default" : "workspace"}>
        <LoadingPanel label={t("common.loading")} />
      </PageContainer>
    );

  const selectSubject = (subjectId: string) => {
    void router.visit(submissionHref(activeProject, subjectId), {
      replace: true,
      preserveState: true,
      preserveScroll: true,
    });
  };

  return (
    <PersonalProject
      key={currentUser.id + "/" + activeProject.id}
      project={activeProject}
      accountId={currentUser.id}
      isAdmin={currentUser.role === "admin"}
      initialShowList={showingList}
      initialSubjectId={router.query.get(submissionParams[activeProject.mode].subject) ?? ""}
      onSubjectChange={selectSubject}
      onWorkspaceSaved={markWorkspaceSaved}
    />
  );
}
