import type { DesignTab } from "@modules/c4-editor";
import { useI18n } from "@modules/i18n";
import { isProjectOverdue, useLiveNow, type Project } from "@modules/projects";
import { Button, Card, FeedbackBanner, LoadingPanel, PageContainer } from "@shared/ui";
import { useState } from "react";

import type { WorkspaceTab } from "../hooks/useProjectWorkspace";
import { useGroupWorkspaces, useWorkspaceSnapshot } from "../hooks/useWorkspaceData";
import {
  filterGroupWorkspaces,
  sortGroupWorkspaces,
  type GroupStatusFilter,
} from "../model/groupList";
import type { HistoryTab } from "./DesignHistory";
import { GroupWorkspaceList } from "./GroupWorkspaceList";
import { ProjectWorkspace, type GroupNavigation } from "./ProjectWorkspace";

export function PersonalProject({
  project,
  accountId,
  isAdmin = false,
  initialShowGroupList = false,
  initialGroupId = "",
  onGroupChange,
  onWorkspaceSaved,
}: {
  project: Project;
  accountId: string;
  isAdmin?: boolean;
  initialShowGroupList?: boolean;
  initialGroupId?: string;
  onGroupChange?: (groupId: string) => void;
  onWorkspaceSaved?: (projectId: string, updatedAt: number, groupId?: string) => void;
}) {
  const { t } = useI18n();
  const urlKey = `${initialShowGroupList}:${initialGroupId}`;
  const [viewOverride, setViewOverride] = useState<{
    base: string;
    mode: "self" | "list" | "group";
    groupId: string;
  } | null>(null);
  const defaultMode: "self" | "list" | "group" = !isAdmin
    ? "self"
    : initialGroupId
      ? "group"
      : initialShowGroupList
        ? "list"
        : "self";
  const activeView =
    isAdmin && viewOverride && viewOverride.base === urlKey
      ? viewOverride
      : { mode: defaultMode, groupId: isAdmin ? initialGroupId : "" };

  const [selfTab, setSelfTab] = useState<WorkspaceTab>("assignment");
  const [groupTab, setGroupTab] = useState<WorkspaceTab>("design");
  const [designTab, setDesignTab] = useState<DesignTab>("readme");
  const [groupSearch, setGroupSearch] = useState("");
  const [groupStatusFilter, setGroupStatusFilter] = useState<GroupStatusFilter>("all");
  const [showHistory, setShowHistory] = useState(false);
  const [historyTab, setHistoryTab] = useState<HistoryTab>("dashboard");
  const now = useLiveNow([project.dueDate]);
  const [serverDeadlineLocked, setServerDeadlineLocked] = useState(false);

  const viewingGroup = activeView.mode === "group" && Boolean(activeView.groupId);
  const showingList = isAdmin && activeView.mode === "list";
  const targetAccountId = viewingGroup ? activeView.groupId : accountId;

  const { snapshot, error, retry } = useWorkspaceSnapshot(
    project.id,
    targetAccountId,
    !showingList,
    accountId,
  );
  const groupList = useGroupWorkspaces(project.id, isAdmin && (showingList || viewingGroup));

  function handleSelectGroup(nextGroupId: string) {
    if (!nextGroupId) {
      setShowHistory(false);
      setHistoryTab("dashboard");
    }
    setViewOverride({
      base: urlKey,
      mode: nextGroupId ? "group" : "list",
      groupId: nextGroupId,
    });
    onGroupChange?.(nextGroupId);
  }

  if (showingList) {
    return (
      <GroupWorkspaceList
        project={project}
        groups={groupList.groups}
        onSelectGroup={handleSelectGroup}
        loading={groupList.loading}
        error={groupList.error}
        onRetry={groupList.retry}
        search={groupSearch}
        onSearchChange={setGroupSearch}
        statusFilter={groupStatusFilter}
        onStatusFilterChange={setGroupStatusFilter}
        now={now}
      />
    );
  }

  const sortedGroups = sortGroupWorkspaces(groupList.groups);
  const selectedGroup = viewingGroup
    ? sortedGroups.find((group) => group.id === activeView.groupId)
    : undefined;
  const filteredGroups = filterGroupWorkspaces(sortedGroups, {
    search: groupSearch,
    status: groupStatusFilter,
    dueDate: project.dueDate,
    now,
  });

  let groupNavigation: GroupNavigation | undefined;
  if (viewingGroup) {
    const navList = filteredGroups.some((group) => group.id === activeView.groupId)
      ? filteredGroups
      : sortedGroups;
    const currentIndex = navList.findIndex((group) => group.id === activeView.groupId);
    if (currentIndex >= 0) {
      const prevGroup = currentIndex > 0 ? navList[currentIndex - 1] : undefined;
      const nextGroup = currentIndex < navList.length - 1 ? navList[currentIndex + 1] : undefined;
      groupNavigation = {
        currentIndex,
        total: navList.length,
        previousName: prevGroup?.name,
        nextName: nextGroup?.name,
        onPrevious: prevGroup ? () => handleSelectGroup(prevGroup.id) : undefined,
        onNext: nextGroup ? () => handleSelectGroup(nextGroup.id) : undefined,
      };
    }
  }

  const deadlineLocked =
    !isAdmin && !viewingGroup && (serverDeadlineLocked || isProjectOverdue(project.dueDate, now));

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
                {viewingGroup && (
                  <Button variant="outlined" onClick={() => handleSelectGroup("")}>
                    {t("workspace.backToGroupList")}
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
      key={JSON.stringify([project.id, snapshot.accountId, viewingGroup])}
      project={project}
      snapshot={snapshot}
      actorId={accountId}
      initialActiveTab={viewingGroup ? groupTab : selfTab}
      initialDesignTab={designTab}
      initialShowHistory={viewingGroup && showHistory}
      onShowHistoryChange={viewingGroup ? setShowHistory : undefined}
      initialHistoryTab={viewingGroup ? historyTab : "dashboard"}
      onHistoryTabChange={viewingGroup ? setHistoryTab : undefined}
      readOnly={viewingGroup}
      deadlineLocked={deadlineLocked}
      onDeadlineLocked={() => setServerDeadlineLocked(true)}
      onWorkspaceSaved={viewingGroup || snapshot.groupRequired ? undefined : onWorkspaceSaved}
      groupName={viewingGroup ? (selectedGroup?.name ?? snapshot.groupName) : undefined}
      groupNavigation={groupNavigation}
      closeHref={viewingGroup ? `/projects/${encodeURIComponent(project.id)}?groups=1` : undefined}
      onClose={viewingGroup ? () => handleSelectGroup("") : undefined}
      onActiveTabChange={viewingGroup ? setGroupTab : setSelfTab}
      onDesignTabChange={setDesignTab}
      now={now}
    />
  );
}
