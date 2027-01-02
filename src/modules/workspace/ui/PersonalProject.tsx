import type { DesignTab } from "@modules/c4-editor";
import { useI18n } from "@modules/i18n";
import { isProjectOverdue, submissionHref, useLiveNow, type Project } from "@modules/projects";
import { Button, Card, FeedbackBanner, LoadingPanel, PageContainer } from "@shared/ui";
import { useState } from "react";

import type { WorkspaceTab } from "../hooks/useProjectWorkspace";
import { useWorkspaceSnapshot, useWorkspaceSubjects } from "../hooks/useWorkspaceData";
import {
  buildWorkspaceList,
  findWorkspaceSelection,
  type WorkspaceFilter,
} from "../model/workspaceList";
import type { DesignHistoryTab } from "./DesignHistory";
import { ProjectWorkspace } from "./ProjectWorkspace";
import { WorkspaceList } from "./WorkspaceList";

export function PersonalProject({
  project,
  accountId,
  isAdmin = false,
  initialShowList = false,
  initialSubjectId = "",
  onSubjectChange,
  onWorkspaceSaved,
}: {
  project: Project;
  accountId: string;
  isAdmin?: boolean;
  initialShowList?: boolean;
  initialSubjectId?: string;
  onSubjectChange?: (subjectId: string) => void;
  onWorkspaceSaved?: (projectId: string, updatedAt: number, groupId?: string) => void;
}) {
  const { t } = useI18n();
  const isGroupProject = project.mode === "group";

  const urlKey = `${initialShowList}:${initialSubjectId}`;
  // Apply the selection immediately while the router updates the query.
  const [pending, setPending] = useState<{ urlKey: string; subjectId: string }>();
  const override = pending?.urlKey === urlKey ? pending : undefined;
  const subjectId = isAdmin ? (override?.subjectId ?? initialSubjectId) : "";
  const viewingTarget = Boolean(subjectId);
  const showingList = isAdmin && !viewingTarget && (initialShowList || Boolean(override));

  const [selfTab, setSelfTab] = useState<WorkspaceTab>("assignment");
  const [targetTab, setTargetTab] = useState<WorkspaceTab>("design");
  const [designTab, setDesignTab] = useState<DesignTab>("readme");
  const [filter, setFilter] = useState<WorkspaceFilter>({ search: "", status: "all" });
  const [showHistory, setShowHistory] = useState(false);
  const [historyTab, setHistoryTab] = useState<DesignHistoryTab>("dashboard");
  const now = useLiveNow([project.dueDate]);
  const [serverDeadlineLocked, setServerDeadlineLocked] = useState(false);

  const { snapshot, error, retry } = useWorkspaceSnapshot(
    project.id,
    subjectId || accountId,
    !showingList,
    accountId,
    project.mode,
  );
  const needsList = showingList || viewingTarget;
  const roster = useWorkspaceSubjects(project, needsList);
  const list = needsList
    ? buildWorkspaceList(roster.subjects, project.dueDate, now, filter)
    : undefined;

  function handleSelectSubject(nextSubjectId: string) {
    if (!nextSubjectId) {
      setShowHistory(false);
      setHistoryTab("dashboard");
    }
    setPending({ urlKey, subjectId: nextSubjectId });
    onSubjectChange?.(nextSubjectId);
  }

  if (showingList && list) {
    return (
      <WorkspaceList
        project={project}
        list={list}
        onSelect={handleSelectSubject}
        onFilterChange={setFilter}
        loading={roster.loading}
        error={roster.error}
        onRetry={roster.retry}
      />
    );
  }

  const selection = list ? findWorkspaceSelection(list, subjectId) : undefined;
  const subject = selection?.subject;
  const previous = selection?.previous;
  const next = selection?.next;
  const deadlineLocked =
    !isAdmin && (serverDeadlineLocked || isProjectOverdue(project.dueDate, now));

  if (error)
    return (
      <PageContainer variant="workspace">
        <Card as="div" className="p-6 space-y-4">
          <FeedbackBanner
            kind="error"
            action={
              <div className="flex items-center gap-2 shrink-0">
                <Button variant="outlined" onClick={retry}>
                  {t("auth.retry")}
                </Button>
                {viewingTarget && (
                  <Button variant="outlined" onClick={() => handleSelectSubject("")}>
                    {t(
                      isGroupProject ? "workspace.backToGroupList" : "workspace.backToStudentList",
                    )}
                  </Button>
                )}
              </div>
            }
          >
            {t("draft.loadError")}
          </FeedbackBanner>
        </Card>
      </PageContainer>
    );
  if (!snapshot)
    return (
      <PageContainer variant="workspace">
        <LoadingPanel label={t("common.loading")} />
      </PageContainer>
    );
  return (
    <ProjectWorkspace
      key={JSON.stringify([project.id, snapshot.accountId, viewingTarget])}
      project={project}
      snapshot={snapshot}
      actorId={accountId}
      initialActiveTab={viewingTarget ? targetTab : selfTab}
      initialDesignTab={designTab}
      initialShowHistory={viewingTarget && showHistory}
      onShowHistoryChange={viewingTarget ? setShowHistory : undefined}
      initialHistoryTab={viewingTarget ? historyTab : "dashboard"}
      onHistoryTabChange={viewingTarget ? setHistoryTab : undefined}
      readOnly={viewingTarget}
      deadlineLocked={deadlineLocked}
      onDeadlineLocked={() => setServerDeadlineLocked(true)}
      onWorkspaceSaved={viewingTarget || snapshot.groupRequired ? undefined : onWorkspaceSaved}
      subjectName={subject?.name}
      subjectEmail={subject && "email" in subject ? subject.email : undefined}
      subjectMemberNames={
        subject && "members" in subject ? subject.members.map((member) => member.name) : undefined
      }
      subjectNavigation={
        selection && {
          currentIndex: selection.currentIndex,
          total: selection.total,
          previousName: previous?.name,
          nextName: next?.name,
          onPrevious: previous ? () => handleSelectSubject(previous.id) : undefined,
          onNext: next ? () => handleSelectSubject(next.id) : undefined,
        }
      }
      closeHref={viewingTarget ? submissionHref(project) : undefined}
      onClose={viewingTarget ? () => handleSelectSubject("") : undefined}
      onActiveTabChange={viewingTarget ? setTargetTab : setSelfTab}
      onDesignTabChange={setDesignTab}
      now={now}
    />
  );
}
