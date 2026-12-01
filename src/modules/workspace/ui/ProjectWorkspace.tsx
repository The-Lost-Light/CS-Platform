import {
  C4Architect,
  C4FileActions,
  type DesignTab,
  DesignTabs,
  useC4ModelFile,
} from "@modules/c4-editor";
import { useI18n } from "@modules/i18n";
import {
  formatTaipeiDateTime,
  isWorkspaceLate,
  toTaipeiIsoString,
  type Project,
} from "@modules/projects";
import { GitHubRepoDashboard, RepositoryConnection } from "@modules/repository";
import type { WorkspaceSnapshot } from "@modules/workspace-model";
import { downloadJson } from "@shared/downloadJson";
import {
  Chip,
  Button,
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
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Eye,
  FileText,
  FolderGit2,
  GitBranch,
  History,
  LayoutDashboard,
  Lock,
  X,
} from "lucide-react";
import { lazy, Suspense, useId, useState, type ReactNode } from "react";

import { useProjectWorkspace, type WorkspaceTab } from "../hooks/useProjectWorkspace";
import { useWorkspaceAutosave } from "../hooks/useWorkspaceAutosave";
import { AssignmentPanel } from "./AssignmentPanel";
import type { HistoryTab } from "./DesignHistory";
import { SaveWorkspace } from "./SaveWorkspace";

const LazyDesignHistory = lazy(() =>
  import("./DesignHistory").then((m) => ({ default: m.DesignHistory })),
);

const toolbarRowClass = "mt-4 -mx-5 sm:-mx-6 border-t border-outline-subtle px-5 sm:px-6 pt-4";

export interface StudentNavigation {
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
  studentName,
  studentNavigation,
  closeHref,
  onClose,
  onActiveTabChange,
  onDesignTabChange,
  now,
}: {
  project: Project;
  snapshot: WorkspaceSnapshot;
  initialActiveTab?: WorkspaceTab;
  initialDesignTab?: DesignTab;
  initialShowHistory?: boolean;
  onShowHistoryChange?: (show: boolean) => void;
  initialHistoryTab?: HistoryTab;
  onHistoryTabChange?: (tab: HistoryTab) => void;
  readOnly?: boolean;
  deadlineLocked?: boolean;
  onDeadlineLocked?: () => void;
  onWorkspaceSaved?: (projectId: string, updatedAt: number) => void;
  studentName?: string;
  studentNavigation?: StudentNavigation;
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
  const historyButtonId = useId();
  const autosave = useWorkspaceAutosave(
    project.id,
    snapshot,
    !readOnly && !deadlineLocked,
    (_, time) => setLastSavedAt(time),
    onDeadlineLocked,
    (_, time) => onWorkspaceSaved?.(project.id, time),
  );
  const conflicted = autosave.status === "draft.conflict";
  const effectiveReadOnly = readOnly || deadlineLocked || conflicted;
  const { repository, draft, activeTab, setActiveTab, designTab, setDesignTab } =
    useProjectWorkspace(
      snapshot,
      undefined,
      initialActiveTab,
      initialDesignTab,
      autosave.update,
      readOnly && showHistory,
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
    setHistoryTab(tab);
    onHistoryTabChange?.(tab);
    if (tab !== "dashboard") handleDesignTabChange(tab);
  }
  const c4File = useC4ModelFile({
    readOnly: effectiveReadOnly,
    nodes: history.present.nodes,
    relationships: history.present.relationships,
    dispatchModel,
    onChangeDesignTab: handleDesignTabChange,
  });

  const backLabel = t(onClose || closeHref ? "workspace.backToStudentList" : "common.backHome");
  const lateSaved = lastSavedAt !== null && isWorkspaceLate(project.dueDate, lastSavedAt);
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
        onShowHistoryChange?.(false);
        requestAnimationFrame(() => document.getElementById(historyButtonId)?.focus());
      }}
    />
  );

  const readOnlyChips = readOnly && (
    <>
      <Chip variant="secondary" icon={Eye} className="shrink-0">
        <span>
          {studentName
            ? t("workspace.viewingStudent", { name: studentName })
            : t("workspace.readOnlyBadge")}
        </span>
      </Chip>
      {lastSavedAt !== null && (
        <Chip
          variant={lateSaved ? "danger" : "neutral"}
          icon={lateSaved ? AlertCircle : Clock}
          className="shrink-0"
        >
          <time dateTime={toTaipeiIsoString(lastSavedAt)}>
            {t(lateSaved ? "workspace.lateSavedAt" : "workspace.lastUpdatedAt", {
              time: formatTaipeiDateTime(lastSavedAt),
            })}
          </time>
        </Chip>
      )}
      {studentNavigation && studentNavigation.total > 1 && (
        <div className="inline-flex items-center gap-1 rounded-full border border-outline-subtle bg-surface-container px-1.5 py-0.5 shrink-0">
          <IconButton
            icon={ChevronLeft}
            size="sm"
            disabled={!studentNavigation.onPrevious}
            onClick={studentNavigation.onPrevious}
            label={
              studentNavigation.previousName
                ? t("workspace.previousStudentNamed", {
                    name: studentNavigation.previousName,
                  })
                : t("workspace.previousStudent")
            }
            withTitle
          />
          <span className="px-1.5 font-mono text-xs font-semibold text-on-muted tabular-nums">
            {studentNavigation.currentIndex + 1} / {studentNavigation.total}
          </span>
          <IconButton
            icon={ChevronRight}
            size="sm"
            disabled={!studentNavigation.onNext}
            onClick={studentNavigation.onNext}
            label={
              studentNavigation.nextName
                ? t("workspace.nextStudentNamed", { name: studentNavigation.nextName })
                : t("workspace.nextStudent")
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
        className="relative z-10 mb-5"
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
          />
          {slots?.toolbarActions && (
            <div className="flex flex-wrap items-center gap-2">{slots.toolbarActions}</div>
          )}
        </div>
        {slots?.rangeBar && <div className={toolbarRowClass}>{slots.rangeBar}</div>}
      </PageHeaderCard>
    );

    return (
      <PageContainer variant="workspace" className="w-full px-3 sm:px-6 xl:w-[90%]">
        <Suspense
          fallback={
            <>
              {renderHistoryHeader()}
              <div
                role="tabpanel"
                id="design-history-panel"
                aria-labelledby={`design-tab-${historyTab}`}
              >
                <LoadingPanel label={t("common.loading")} />
              </div>
            </>
          }
        >
          <LazyDesignHistory
            projectId={project.id}
            accountId={snapshot.accountId}
            tab={historyTab}
            dueDate={project.dueDate}
            onSelectTab={handleHistoryTabChange}
            renderHeader={renderHistoryHeader}
          />
        </Suspense>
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
            ) : deadlineLocked ? (
              <Chip variant="danger" icon={Lock} className="shrink-0">
                <span>{t("workspace.deadlineLockedBadge")}</span>
              </Chip>
            ) : (
              <SaveWorkspace status={autosave.status} updatedAt={lastSavedAt} />
            )}
            <SegmentedControl
              role="tablist"
              ariaLabel={t("workspace.tabs.label")}
              value={activeTab}
              onChange={handleActiveTabChange}
              className="shrink-0"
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
              deadlineLocked && !readOnly ? t("workspace.lockedNoRepo") : undefined
            }
          />
        </div>
      </PageHeaderCard>

      {conflicted && (
        <FeedbackBanner
          kind="error"
          className="mt-4"
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outlined"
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
              <Button variant="outlined" onClick={() => window.location.reload()}>
                {t("draft.reloadLatest")}
              </Button>
            </div>
          }
        >
          {t("draft.conflict")}
        </FeedbackBanner>
      )}
      {!readOnly && deadlineLocked && (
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
            deadlineLocked && !readOnly ? t("workspace.lockedNoReadme") : undefined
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
