import type { DesignTab } from "@modules/c4-editor";
import { useI18n } from "@modules/i18n";
import { isProjectOverdue, useLiveNow, type Project } from "@modules/projects";
import { Button, Card, FeedbackBanner, LoadingPanel, PageContainer } from "@shared/ui";
import { useState } from "react";

import type { WorkspaceTab } from "../hooks/useProjectWorkspace";
import {
  useGroupWorkspaces,
  useStudentWorkspaces,
  useWorkspaceSnapshot,
} from "../hooks/useWorkspaceData";
import {
  filterGroupWorkspaces,
  sortGroupWorkspaces,
  type GroupStatusFilter,
} from "../model/groupList";
import { filterStudentWorkspaces, sortStudentWorkspaces } from "../model/studentList";
import type { DesignHistoryTab } from "./DesignHistory";
import { GroupWorkspaceList } from "./GroupWorkspaceList";
import { ProjectWorkspace, type GroupNavigation } from "./ProjectWorkspace";
import { StudentWorkspaceList } from "./StudentWorkspaceList";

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
  const [viewOverride, setViewOverride] = useState<{
    base: string;
    mode: "self" | "list" | "target";
    subjectId: string;
  } | null>(null);
  const defaultMode: "self" | "list" | "target" = !isAdmin
    ? "self"
    : initialSubjectId
      ? "target"
      : initialShowList
        ? "list"
        : "self";
  const activeView =
    isAdmin && viewOverride && viewOverride.base === urlKey
      ? viewOverride
      : { mode: defaultMode, subjectId: isAdmin ? initialSubjectId : "" };

  const [selfTab, setSelfTab] = useState<WorkspaceTab>("assignment");
  const [targetTab, setTargetTab] = useState<WorkspaceTab>("design");
  const [designTab, setDesignTab] = useState<DesignTab>("readme");
  const [listSearch, setListSearch] = useState("");
  const [listStatusFilter, setListStatusFilter] = useState<GroupStatusFilter>("all");
  const [showHistory, setShowHistory] = useState(false);
  const [historyTab, setHistoryTab] = useState<DesignHistoryTab>("dashboard");
  const now = useLiveNow([project.dueDate]);
  const [serverDeadlineLocked, setServerDeadlineLocked] = useState(false);

  const viewingTarget = activeView.mode === "target" && Boolean(activeView.subjectId);
  const showingList = isAdmin && activeView.mode === "list";
  const targetAccountId = viewingTarget ? activeView.subjectId : accountId;

  const { snapshot, error, retry } = useWorkspaceSnapshot(
    project.id,
    targetAccountId,
    !showingList,
    accountId,
    project.mode,
  );
  const groupList = useGroupWorkspaces(
    project.id,
    isAdmin && isGroupProject && (showingList || viewingTarget),
  );
  const studentList = useStudentWorkspaces(
    project.id,
    isAdmin && !isGroupProject && (showingList || viewingTarget),
  );

  function handleSelectSubject(nextSubjectId: string) {
    if (!nextSubjectId) {
      setShowHistory(false);
      setHistoryTab("dashboard");
    }
    setViewOverride({
      base: urlKey,
      mode: nextSubjectId ? "target" : "list",
      subjectId: nextSubjectId,
    });
    onSubjectChange?.(nextSubjectId);
  }

  if (showingList) {
    return isGroupProject ? (
      <GroupWorkspaceList
        project={project}
        groups={groupList.groups}
        onSelectGroup={handleSelectSubject}
        loading={groupList.loading}
        error={groupList.error}
        onRetry={groupList.retry}
        search={listSearch}
        onSearchChange={setListSearch}
        statusFilter={listStatusFilter}
        onStatusFilterChange={setListStatusFilter}
        now={now}
      />
    ) : (
      <StudentWorkspaceList
        project={project}
        students={studentList.students}
        onSelectStudent={handleSelectSubject}
        loading={studentList.loading}
        error={studentList.error}
        onRetry={studentList.retry}
        search={listSearch}
        onSearchChange={setListSearch}
        statusFilter={listStatusFilter}
        onStatusFilterChange={setListStatusFilter}
        now={now}
      />
    );
  }

  let subjectDisplayName: string | undefined;
  let subjectEmail: string | undefined;
  let subjectMemberNames: string[] | undefined;
  let groupNavigation: GroupNavigation | undefined;
  if (viewingTarget) {
    if (isGroupProject) {
      const sortedGroups = sortGroupWorkspaces(groupList.groups);
      const activeGroup = sortedGroups.find((group) => group.id === activeView.subjectId);
      subjectDisplayName = activeGroup?.name;
      subjectMemberNames = activeGroup?.members.map((member) => member.name);
      const filteredGroups = filterGroupWorkspaces(sortedGroups, {
        search: listSearch,
        status: listStatusFilter,
        dueDate: project.dueDate,
        now,
      });
      const navList = filteredGroups.some((group) => group.id === activeView.subjectId)
        ? filteredGroups
        : sortedGroups;
      const currentIndex = navList.findIndex((group) => group.id === activeView.subjectId);
      if (currentIndex >= 0) {
        const prevGroup = currentIndex > 0 ? navList[currentIndex - 1] : undefined;
        const nextGroup = currentIndex < navList.length - 1 ? navList[currentIndex + 1] : undefined;
        groupNavigation = {
          currentIndex,
          total: navList.length,
          previousName: prevGroup?.name,
          nextName: nextGroup?.name,
          onPrevious: prevGroup ? () => handleSelectSubject(prevGroup.id) : undefined,
          onNext: nextGroup ? () => handleSelectSubject(nextGroup.id) : undefined,
        };
      }
    } else {
      const sortedStudents = sortStudentWorkspaces(studentList.students);
      const activeStudent = sortedStudents.find((student) => student.id === activeView.subjectId);
      subjectDisplayName = activeStudent?.name;
      subjectEmail = activeStudent?.email;
      const filteredStudents = filterStudentWorkspaces(sortedStudents, {
        search: listSearch,
        status: listStatusFilter,
        dueDate: project.dueDate,
        now,
      });
      const navList = filteredStudents.some((student) => student.id === activeView.subjectId)
        ? filteredStudents
        : sortedStudents;
      const currentIndex = navList.findIndex((student) => student.id === activeView.subjectId);
      if (currentIndex >= 0) {
        const prevStudent = currentIndex > 0 ? navList[currentIndex - 1] : undefined;
        const nextStudent =
          currentIndex < navList.length - 1 ? navList[currentIndex + 1] : undefined;
        groupNavigation = {
          currentIndex,
          total: navList.length,
          previousName: prevStudent?.name,
          nextName: nextStudent?.name,
          onPrevious: prevStudent ? () => handleSelectSubject(prevStudent.id) : undefined,
          onNext: nextStudent ? () => handleSelectSubject(nextStudent.id) : undefined,
        };
      }
    }
  }

  const deadlineLocked =
    !isAdmin && !viewingTarget && (serverDeadlineLocked || isProjectOverdue(project.dueDate, now));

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
      groupName={
        viewingTarget
          ? (subjectDisplayName ?? (isGroupProject ? snapshot.groupName : undefined))
          : undefined
      }
      subjectEmail={viewingTarget && !isGroupProject ? subjectEmail : undefined}
      subjectMemberNames={viewingTarget && isGroupProject ? subjectMemberNames : undefined}
      groupNavigation={groupNavigation}
      closeHref={
        viewingTarget
          ? `/projects/${encodeURIComponent(project.id)}?${isGroupProject ? "groups=1" : "students=1"}`
          : undefined
      }
      onClose={viewingTarget ? () => handleSelectSubject("") : undefined}
      onActiveTabChange={viewingTarget ? setTargetTab : setSelfTab}
      onDesignTabChange={setDesignTab}
      now={now}
    />
  );
}
