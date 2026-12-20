import {
  C4Architect,
  C4FileActions,
  type DesignTab,
  DesignTabs,
  useC4ModelFile,
} from "@modules/c4-editor";
import { useI18n } from "@modules/i18n";
import { formatTaipeiDateTime, type Project } from "@modules/projects";
import { GitHubRepoDashboard, RepositoryConnection } from "@modules/repository";
import type { PersonalWorkspace, WorkspaceSnapshot } from "@modules/workspace-model";
import { downloadJson } from "@shared/downloadJson";
import {
  Chip,
  Button,
  ButtonLink,
  Dialog,
  FeedbackBanner,
  IconButton,
  IconLink,
  LoadingPanel,
  PageContainer,
  PageHeaderCard,
  SegmentedControl,
  cn,
} from "@shared/ui";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  Eye,
  FileText,
  FolderGit2,
  GitBranch,
  History,
  LayoutDashboard,
  Lock,
  RefreshCw,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffectEvent, useId, useState, type ReactNode } from "react";

import { useProjectWorkspace, type WorkspaceTab } from "../hooks/useProjectWorkspace";
import { useWorkspaceAutosave } from "../hooks/useWorkspaceAutosave";
import { AssignmentPanel } from "./AssignmentPanel";
import type { HistoryTab } from "./DesignHistory";
import { SaveWorkspace } from "./SaveWorkspace";

const LazyDesignHistory = lazy(() =>
  import("./DesignHistory").then((m) => ({ default: m.DesignHistory })),
);
const LazyCommitAnalysis = lazy(() => import("./CommitAnalysis"));

const toolbarRowClass = "mt-4 -mx-5 sm:-mx-6 border-t border-outline-subtle px-5 sm:px-6 pt-4";

export interface GroupNavigation {
  currentIndex: number;
  total: number;
  previousName?: string;
  nextName?: string;
  onPrevious?: () => void;
  onNext?: () => void;
}

export function ProjectWorkspace({
  project,
  snapshot,
  actorId = snapshot.accountId,
  initialActiveTab,
  initialDesignTab,
  initialShowHistory = false,
  onShowHistoryChange,
  initialHistoryTab = "dashboard",
  onHistoryTabChange,
  readOnly = false,
  deadlineLocked = false,
  onDeadlineLocked,
  onWorkspaceSaved,
  groupName,
  groupNavigation,
  closeHref,
  onClose,
  onActiveTabChange,
  onDesignTabChange,
  now,
}: {
  project: Project;
  snapshot: WorkspaceSnapshot;
  actorId?: string;
  initialActiveTab?: WorkspaceTab;
  initialDesignTab?: DesignTab;
  initialShowHistory?: boolean;
  onShowHistoryChange?: (show: boolean) => void;
  initialHistoryTab?: HistoryTab;
  onHistoryTabChange?: (tab: HistoryTab) => void;
  readOnly?: boolean;
  deadlineLocked?: boolean;
  onDeadlineLocked?: () => void;
  onWorkspaceSaved?: (projectId: string, updatedAt: number, groupId?: string) => void;
  groupName?: string;
  groupNavigation?: GroupNavigation;
  closeHref?: string;
  onClose?: () => void;
  onActiveTabChange?: (tab: WorkspaceTab) => void;
  onDesignTabChange?: (tab: DesignTab) => void;
  now?: number;
}) {
  const { t } = useI18n();
  const [lastSavedAt, setLastSavedAt] = useState(snapshot.updatedAt);
  const [showHistory, setShowHistory] = useState(initialShowHistory);
  const [historyTab, setHistoryTab] = useState<HistoryTab>(initialHistoryTab);
  const [visitedHistoryAnalysis, setVisitedHistoryAnalysis] = useState(
    () => readOnly && initialShowHistory && initialHistoryTab === "analysis",
  );
  if (readOnly && showHistory && historyTab === "analysis" && !visitedHistoryAnalysis) {
    setVisitedHistoryAnalysis(true);
  }
  const historyButtonId = useId();
  const conflictDescriptionId = useId();
  const [dismissedConflict, setDismissedConflict] = useState<typeof autosave.status | null>(null);
  const receive = useEffectEvent(
    (next: PersonalWorkspace, previous: PersonalWorkspace, time: number): void => {
      applyRemote(next, previous);
      setLastSavedAt(time);
      onWorkspaceSaved?.(project.id, time, snapshot.groupId);
    },
  );
  const autosave = useWorkspaceAutosave(
    project.id,
    snapshot,
    !readOnly && !deadlineLocked && !snapshot.groupRequired,
    (_, time) => setLastSavedAt(time),
    onDeadlineLocked,
    (_, time) => onWorkspaceSaved?.(project.id, time, snapshot.groupId),
    actorId,
    receive,
  );
  const conflicted =
    autosave.status === "draft.conflict" ||
    autosave.status === "draft.accessLost" ||
    autosave.status === "draft.session";
  const conflictTitleKey =
    autosave.status === "draft.accessLost"
      ? "draft.accessLostTitle"
      : autosave.status === "draft.session"
        ? "draft.sessionTitle"
        : "draft.conflictTitle";
  const effectiveReadOnly =
    Boolean(snapshot.groupRequired) || readOnly || deadlineLocked || conflicted;
  const { repository, draft, activeTab, setActiveTab, designTab, setDesignTab, applyRemote } =
    useProjectWorkspace(
      snapshot,
      undefined,
      initialActiveTab,
      initialDesignTab,
      autosave.update,
      readOnly && showHistory,
      historyTab,
    );
  const { history, dispatchModel, designDoc, setDesignDoc } = draft;
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<WorkspaceTab>>(
    () => new Set([activeTab]),
  );
  if (!visitedTabs.has(activeTab)) {
    setVisitedTabs((previous) => new Set([...previous, activeTab]));
  }
  const hasVisited = (tab: WorkspaceTab) => activeTab === tab || visitedTabs.has(tab);

  function handleActiveTabChange(tab: WorkspaceTab) {
    setVisitedTabs((previous) => (previous.has(tab) ? previous : new Set([...previous, tab])));
    setActiveTab(tab);
    onActiveTabChange?.(tab);
  }
  function handleDesignTabChange(tab: DesignTab) {
    setDesignTab(tab);
    onDesignTabChange?.(tab);
  }
  function handleHistoryTabChange(tab: HistoryTab) {
    if (tab === "analysis") setVisitedHistoryAnalysis(true);
    setHistoryTab(tab);
    onHistoryTabChange?.(tab);
    if (tab === "readme" || tab === "diagram") handleDesignTabChange(tab);
  }
  const c4File = useC4ModelFile({
    readOnly: effectiveReadOnly,
    nodes: history.present.nodes,
    relationships: history.present.relationships,
    dispatchModel,
    onChangeDesignTab: handleDesignTabChange,
  });

  const isGroupProject = project.mode === "group";
  const backLabel = t(
    onClose || closeHref
      ? isGroupProject
        ? "workspace.backToGroupList"
        : "workspace.backToStudentList"
      : "common.backHome",
  );
  const historyButton = (
    <Button
      id={historyButtonId}
      icon={History}
      variant="outlined"
      onClick={() => {
        setHistoryTab("dashboard");
        onHistoryTabChange?.("dashboard");
        setShowHistory(true);
        onShowHistoryChange?.(true);
      }}
    >
      {t("history.open")}
    </Button>
  );
  const exitHistoryButton = (
    <IconButton
      icon={X}
      label={t("history.exit")}
      withTitle
      onClick={() => {
        setShowHistory(false);
        setVisitedHistoryAnalysis(false);
        onShowHistoryChange?.(false);
        requestAnimationFrame(() => document.getElementById(historyButtonId)?.focus());
      }}
    />
  );

  const displayGroupName = groupName ?? snapshot.groupName;
  const readOnlyChips = readOnly && (
    <>
      <Chip variant="secondary" icon={Eye} className="shrink-0">
        <span>
          {displayGroupName
            ? t("workspace.viewingGroup", { name: displayGroupName })
            : t("workspace.readOnlyBadge")}
        </span>
      </Chip>
      {groupNavigation && groupNavigation.total > 1 && (
        <div className="inline-flex items-center gap-1 rounded-full border border-outline-subtle bg-surface-container px-1.5 py-0.5 shrink-0">
          <IconButton
            icon={ChevronLeft}
            size="sm"
            disabled={!groupNavigation.onPrevious}
            onClick={groupNavigation.onPrevious}
            label={
              groupNavigation.previousName
                ? t(
                    isGroupProject
                      ? "workspace.previousGroupNamed"
                      : "workspace.previousStudentNamed",
                    {
                      name: groupNavigation.previousName,
                    },
                  )
                : t(isGroupProject ? "workspace.previousGroup" : "workspace.previousStudent")
            }
            withTitle
          />
          <span className="px-1.5 font-mono text-xs font-semibold text-on-muted tabular-nums">
            {groupNavigation.currentIndex + 1} / {groupNavigation.total}
          </span>
          <IconButton
            icon={ChevronRight}
            size="sm"
            disabled={!groupNavigation.onNext}
            onClick={groupNavigation.onNext}
            label={
              groupNavigation.nextName
                ? t(isGroupProject ? "workspace.nextGroupNamed" : "workspace.nextStudentNamed", {
                    name: groupNavigation.nextName,
                  })
                : t(isGroupProject ? "workspace.nextGroup" : "workspace.nextStudent")
            }
            withTitle
          />
        </div>
      )}
    </>
  );

  const closeLink = (
    <IconLink
      href={closeHref ?? "/"}
      icon={X}
      label={backLabel}
      withTitle
      onClick={
        onClose
          ? (event) => {
              event.preventDefault();
              onClose();
            }
          : undefined
      }
    />
  );

  if (readOnly && showHistory) {
    const renderHistoryHeader = (slots?: { toolbarActions?: ReactNode; rangeBar?: ReactNode }) => (
      <PageHeaderCard
        compact
        icon={History}
        title={project.title}
        titleAttr={project.title}
        className="relative z-10"
        actionsClassName="max-w-full self-start lg:self-auto"
        actions={
          <>
            {readOnlyChips}
            {exitHistoryButton}
          </>
        }
      >
        <div className={cn(toolbarRowClass, "flex flex-wrap items-center justify-between gap-3")}>
          <DesignTabs
            designTab={historyTab}
            onChangeDesignTab={handleHistoryTabChange}
            panelId="design-history-panel"
            leadingOptions={[
              {
                value: "dashboard",
                label: t("history.tab.dashboard"),
                icon: LayoutDashboard,
                id: "design-tab-dashboard",
                ariaControls: "design-history-panel",
              },
            ]}
            trailingOptions={[
              {
                value: "analysis",
                label: t("analysis.tab"),
                icon: Sparkles,
                id: "design-tab-analysis",
                ariaControls: "design-history-panel",
              },
            ]}
          />
          {slots?.toolbarActions && (
            <div className="flex flex-wrap items-center gap-2">{slots.toolbarActions}</div>
          )}
        </div>
        {slots?.rangeBar && <div className={toolbarRowClass}>{slots.rangeBar}</div>}
      </PageHeaderCard>
    );

    const isAnalysisTab = historyTab === "analysis";
    const showAnalysisPanel = isAnalysisTab || visitedHistoryAnalysis;

    return (
      <PageContainer variant="workspace">
        {isAnalysisTab ? (
          renderHistoryHeader()
        ) : (
          <Suspense
            fallback={
              <>
                {renderHistoryHeader()}
                <div
                  role="tabpanel"
                  id="design-history-panel"
                  aria-labelledby={`design-tab-${historyTab}`}
                  className="mt-6"
                >
                  <LoadingPanel label={t("common.loading")} />
                </div>
              </>
            }
          >
            <LazyDesignHistory
              projectId={project.id}
              accountId={snapshot.accountId}
              projectMode={project.mode}
              tab={historyTab}
              dueDate={project.dueDate}
              onSelectTab={handleHistoryTabChange}
              renderHeader={renderHistoryHeader}
            />
          </Suspense>
        )}
        {showAnalysisPanel && (
          <div
            role={isAnalysisTab ? "tabpanel" : undefined}
            id={isAnalysisTab ? "design-history-panel" : undefined}
            aria-labelledby={isAnalysisTab ? "design-tab-analysis" : undefined}
            className="mt-6"
            hidden={!isAnalysisTab}
          >
            <Suspense fallback={<LoadingPanel label={t("common.loading")} />}>
              <LazyCommitAnalysis
                projectId={project.id}
                repository={repository}
                snapshot={snapshot}
                dueDate={project.dueDate}
              />
            </Suspense>
          </div>
        )}
      </PageContainer>
    );
  }

  return (
    <PageContainer variant="workspace">
      <PageHeaderCard
        compact
        icon={FolderGit2}
        title={project.title}
        titleAttr={project.title}
        className="relative z-10"
        actionsClassName="max-w-full self-start lg:self-auto"
        actions={
          <>
            {readOnly ? (
              readOnlyChips
            ) : snapshot.groupRequired ? (
              <Chip variant="warning" icon={Users} className="shrink-0">
                <span>{t("groups.statusUngrouped")}</span>
              </Chip>
            ) : deadlineLocked ? (
              <Chip variant="danger" icon={Lock} className="shrink-0">
                <span>{t("workspace.deadlineLockedBadge")}</span>
              </Chip>
            ) : (
              <SaveWorkspace
                status={autosave.status}
                updatedAt={lastSavedAt}
                shared={actorId !== snapshot.accountId}
                onClick={conflicted ? () => setDismissedConflict(null) : undefined}
              />
            )}
            <SegmentedControl
              role="tablist"
              ariaLabel={t("workspace.tabs.label")}
              value={activeTab}
              onChange={handleActiveTabChange}
              className="max-w-full flex-wrap"
              options={[
                {
                  value: "assignment",
                  label: t("workspace.tabs.assignment"),
                  icon: FileText,
                  id: "workspace-tab-assignment",
                  ariaControls: "workspace-panel-assignment",
                },
                {
                  value: "design",
                  label: t("workspace.tabs.design"),
                  icon: Compass,
                  id: "workspace-tab-design",
                  ariaControls: "workspace-panel-design",
                },
                {
                  value: "github",
                  label: t("workspace.tabs.github"),
                  icon: GitBranch,
                  id: "workspace-tab-github",
                  ariaControls: "workspace-panel-github",
                },
              ]}
            />
            {closeLink}
          </>
        }
      >
        {activeTab === "design" && (
          <div className={cn(toolbarRowClass, "flex flex-wrap items-center justify-between gap-3")}>
            <DesignTabs designTab={designTab} onChangeDesignTab={handleDesignTabChange} />
            <div className="flex flex-wrap items-center gap-2">
              {readOnly && historyButton}
              {designTab === "diagram" && (
                <C4FileActions file={c4File} readOnly={effectiveReadOnly} />
              )}
            </div>
          </div>
        )}
        <div className={toolbarRowClass} hidden={activeTab !== "github"}>
          <RepositoryConnection
            repository={repository}
            readOnly={effectiveReadOnly}
            emptyReadOnlyMessage={
              snapshot.groupRequired && !readOnly
                ? t("groups.required")
                : deadlineLocked && !readOnly
                  ? t("workspace.lockedNoRepo")
                  : readOnly
                    ? t(isGroupProject ? "workspace.groupNoRepo" : "workspace.studentNoRepo")
                    : undefined
            }
          />
        </div>
      </PageHeaderCard>

      {snapshot.groupRequired && !readOnly && (
        <FeedbackBanner
          kind="warning"
          className="mt-4"
          action={
            <ButtonLink
              href={`/groups?project=${encodeURIComponent(project.id)}`}
              variant="tonal"
              icon={Users}
            >
              {t("groups.goToGroups")}
            </ButtonLink>
          }
        >
          {t("groups.required")}
        </FeedbackBanner>
      )}
      {conflicted && dismissedConflict !== autosave.status && (
        <Dialog
          role="alertdialog"
          describedBy={conflictDescriptionId}
          title={t(conflictTitleKey)}
          icon={AlertTriangle}
          iconTone="danger"
          closeLabel={t("common.close")}
          onDismiss={() => setDismissedConflict(autosave.status)}
        >
          <p id={conflictDescriptionId} className="text-sm leading-relaxed text-on-muted">
            {t(autosave.status)}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <Button
              variant="outlined"
              icon={Download}
              className="py-2.5 sm:text-sm"
              onClick={() =>
                downloadJson(
                  "workspace-draft.json",
                  JSON.stringify(
                    {
                      designDoc,
                      model: { format: "cap-c4", version: 1, ...history.present },
                      repoUrl: repository.repoUrlInput,
                    },
                    null,
                    2,
                  ),
                )
              }
            >
              {t("draft.downloadCopy")}
            </Button>
            <Button variant="primary" icon={RefreshCw} onClick={() => window.location.reload()}>
              {t("draft.reloadLatest")}
            </Button>
          </div>
        </Dialog>
      )}
      {!readOnly && !snapshot.groupRequired && deadlineLocked && (
        <FeedbackBanner kind="error" className="mt-4">
          {t("workspace.deadlineLockedNotice", { deadline: project.dueDate })}
          {lastSavedAt !== null &&
            ` · ${t("workspace.lastUpdatedAt", { time: formatTaipeiDateTime(lastSavedAt) })}`}
        </FeedbackBanner>
      )}

      <div
        role="tabpanel"
        id="workspace-panel-assignment"
        aria-labelledby="workspace-tab-assignment"
        className="mt-6"
        hidden={activeTab !== "assignment"}
      >
        {hasVisited("assignment") && <AssignmentPanel project={project} now={now} />}
      </div>
      <div
        role="tabpanel"
        id="workspace-panel-design"
        aria-labelledby="workspace-tab-design"
        className="mt-6"
        hidden={activeTab !== "design"}
      >
        <C4Architect
          key={project.id}
          active={hasVisited("design")}
          history={history}
          dispatchModel={dispatchModel}
          designDoc={designDoc}
          onChangeDesignDoc={setDesignDoc}
          designTab={designTab}
          onChangeDesignTab={handleDesignTabChange}
          importing={c4File.importing}
          importRevision={c4File.importRevision}
          readOnly={effectiveReadOnly}
          emptyReadOnlyMessage={
            snapshot.groupRequired && !readOnly
              ? t("groups.required")
              : deadlineLocked && !readOnly
                ? t("workspace.lockedNoReadme")
                : readOnly
                  ? t(isGroupProject ? "workspace.groupNoReadme" : "workspace.studentNoReadme")
                  : undefined
          }
        />
      </div>
      <div
        role="tabpanel"
        id="workspace-panel-github"
        aria-labelledby="workspace-tab-github"
        className="mt-6"
        hidden={activeTab !== "github"}
      >
        {hasVisited("github") && (
          <GitHubRepoDashboard
            repoBundle={repository.repoBundle}
            onBranchChange={repository.handleBranchChange}
            isLoading={repository.isLoadingRepo}
          />
        )}
      </div>
    </PageContainer>
  );
}
