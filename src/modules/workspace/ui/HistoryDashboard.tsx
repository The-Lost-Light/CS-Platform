import type { DesignTab } from "@modules/c4-editor";
import { useI18n } from "@modules/i18n";
import { formatTaipeiDateTime, type ProjectMode } from "@modules/projects";
import type {
  DesignEditor,
  DesignSession,
  SessionDocument,
  DesignVersion,
} from "@modules/workspace-model";
import { Button, Card, CardHeader, Chip, EmptyState, LoadingPanel, Panel } from "@shared/ui";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  Info,
  Network,
} from "lucide-react";

import {
  analyzeC4,
  analyzeCadence,
  analyzeMemberContributions,
  analyzeReadme,
  editorLabels,
} from "../model/progressMetrics";
import { ContributionGraph } from "./ContributionGraph";
import { contributionLegend, MemberContributions } from "./MemberContributions";

function DeltaPill({ delta }: { delta: number }) {
  if (!delta) return null;
  return (
    <span className="history-nested-pill" data-nested-change={delta > 0 ? "added" : "removed"}>
      {delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`}
    </span>
  );
}

function MetricProgressBar({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div aria-hidden="true" className="h-2 w-full overflow-hidden rounded-full bg-surface-high">
      <div
        className="h-full rounded-full bg-primary transition-all"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

function ActivityOverview({ sessions, dueDate }: { sessions: DesignSession[]; dueDate?: string }) {
  const { t } = useI18n();
  const cadence = analyzeCadence(sessions, dueDate);
  const startText = cadence.firstAt !== null ? formatTaipeiDateTime(cadence.firstAt) : "";
  const endText = cadence.lastAt !== null ? formatTaipeiDateTime(cadence.lastAt) : "";

  return (
    <Card as="section" overflowHidden>
      <CardHeader
        icon={CalendarClock}
        title={t("history.dashboard.activityTitle")}
        layoutClassName="flex flex-wrap items-center justify-between gap-3"
        actions={
          dueDate ? (
            <Chip
              size="sm"
              variant={cadence.lateSessions > 0 ? "danger" : "success"}
              icon={cadence.lateSessions > 0 ? AlertCircle : CheckCircle2}
            >
              <span>
                {cadence.lateSessions > 0
                  ? t("history.dashboard.lateSessions", { count: cadence.lateSessions })
                  : t("history.dashboard.onTime")}
              </span>
            </Chip>
          ) : undefined
        }
      />

      <div className="p-5 sm:p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-6">
        <div className="space-y-3 xl:min-w-72 shrink-0">
          <div className="grid grid-cols-3 gap-2.5">
            <Panel className="p-3.5 space-y-1">
              <p className="text-xs font-semibold text-on-muted">
                {t("history.dashboard.activeDays")}
              </p>
              <p className="text-2xl font-bold tracking-tight text-on-surface tabular-nums">
                {cadence.activeDays}
              </p>
            </Panel>
            <Panel className="p-3.5 space-y-1">
              <p className="text-xs font-semibold text-on-muted">
                {t("history.dashboard.sessions")}
              </p>
              <p className="text-2xl font-bold tracking-tight text-on-surface tabular-nums">
                {cadence.totalSessions}
              </p>
            </Panel>
            <Panel className="p-3.5 space-y-1">
              <p className="text-xs font-semibold text-on-muted">
                {t("history.dashboard.totalEdits")}
              </p>
              <p className="text-2xl font-bold tracking-tight text-on-surface tabular-nums">
                {cadence.totalEdits}
              </p>
            </Panel>
          </div>
          {startText && (
            <div className="ui-meta-pill max-w-full text-xs text-on-muted">
              <Clock aria-hidden="true" className="size-3.5 shrink-0 text-secondary" />
              <span className="font-mono tabular-nums truncate">
                {startText === endText
                  ? `${startText} (UTC+8)`
                  : `${startText} – ${endText} (UTC+8)`}
              </span>
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 xl:flex xl:justify-end">
          <Panel className="min-w-0 max-w-full p-3.5 sm:p-4">
            <ContributionGraph sessions={sessions} dueDate={dueDate} />
          </Panel>
        </div>
      </div>
    </Card>
  );
}

export function HistoryDashboard({
  sessions,
  members = [],
  readmeEntries,
  diagramEntries,
  latest,
  firstReadme,
  firstDiagram,
  loading,
  dueDate,
  projectMode = "group",
  onOpenTab,
}: {
  sessions: DesignSession[];
  members?: DesignEditor[];
  readmeEntries: SessionDocument[];
  diagramEntries: SessionDocument[];
  latest: DesignVersion | null;
  firstReadme: DesignVersion | null;
  firstDiagram: DesignVersion | null;
  loading: boolean;
  dueDate?: string;
  projectMode?: ProjectMode;
  onOpenTab?: (tab: DesignTab) => void;
}) {
  const { t } = useI18n();
  const designDocTitle = t("c4.designDoc");
  const isPersonal = projectMode === "personal";
  if (!sessions.length && (isPersonal || !members.length)) {
    return (
      <Card as="section" padded>
        <EmptyState>
          {t(isPersonal ? "history.dashboard.studentEmpty" : "history.dashboard.empty")}
        </EmptyState>
      </Card>
    );
  }

  const contributions = isPersonal
    ? null
    : {
        legend: contributionLegend(editorLabels(sessions, members)),
        readme: analyzeMemberContributions(sessions, members, "readme"),
        diagram: analyzeMemberContributions(sessions, members, "diagram"),
      };
  const cardLayout = contributions
    ? "min-w-0 flex flex-col lg:grid lg:row-span-3 lg:grid-rows-subgrid"
    : "min-w-0 flex flex-col lg:grid lg:row-span-2 lg:grid-rows-subgrid";
  const latestReadme = latest ? analyzeReadme(latest.designDoc) : null;
  const baselineReadme = firstReadme ? analyzeReadme(firstReadme.designDoc) : null;
  const latestC4 = latest ? analyzeC4(latest.model) : null;
  const baselineC4 = firstDiagram ? analyzeC4(firstDiagram.model) : null;

  const formatLevel = (level: 0 | 1 | 2 | 3 | 4) =>
    level === 0 ? t("history.dashboard.emptyLevel") : `C${level}`;

  const techPercent =
    latestC4 && latestC4.techEligibleNodes > 0
      ? Math.round((latestC4.techFilledNodes / latestC4.techEligibleNodes) * 100)
      : null;

  return (
    <div className="space-y-6">
      {sessions.length > 0 && <ActivityOverview sessions={sessions} dueDate={dueDate} />}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-y-6 lg:gap-y-0 lg:gap-x-6">
        <Card as="section" overflowHidden className={cardLayout}>
          <CardHeader
            icon={FileText}
            headingAs="h3"
            title={designDocTitle}
            layoutClassName="flex flex-wrap items-center justify-between gap-3"
            actions={
              onOpenTab && readmeEntries.length > 0 ? (
                <Button
                  size="sm"
                  variant="outlined"
                  icon={ArrowRight}
                  onClick={() => onOpenTab("readme")}
                  className="bg-surface border-primary-outline text-primary hover:bg-primary-container hover:text-on-primary-container"
                >
                  {t("history.dashboard.viewDiff")}
                </Button>
              ) : undefined
            }
          />

          <div className="p-5 sm:p-6">
            {!readmeEntries.length ? (
              <EmptyState className="py-8">
                {t(isPersonal ? "history.studentEmpty" : "history.empty", {
                  document: designDocTitle,
                })}
              </EmptyState>
            ) : loading || !latestReadme ? (
              <LoadingPanel label={t("common.loading")} />
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <span className="text-2xl font-bold tracking-tight text-on-surface tabular-nums">
                    {`${latestReadme.chars.toLocaleString("en-US")} ${t("history.dashboard.charsUnit")}`}
                  </span>
                  {baselineReadme && (
                    <DeltaPill delta={latestReadme.chars - baselineReadme.chars} />
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <Panel className="p-3.5 space-y-1">
                    <p className="text-xs font-semibold text-on-muted">
                      {t("history.dashboard.headings")}
                    </p>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-lg font-bold text-on-surface tabular-nums">
                        {latestReadme.headings}
                      </span>
                      {baselineReadme && (
                        <DeltaPill delta={latestReadme.headings - baselineReadme.headings} />
                      )}
                    </div>
                  </Panel>
                  <Panel className="p-3.5 space-y-1">
                    <p className="text-xs font-semibold text-on-muted">
                      {t("history.dashboard.blocks")}
                    </p>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-lg font-bold text-on-surface tabular-nums">
                        {latestReadme.blocks}
                      </span>
                      {baselineReadme && (
                        <DeltaPill delta={latestReadme.blocks - baselineReadme.blocks} />
                      )}
                    </div>
                  </Panel>
                  <Panel className="p-3.5 space-y-1">
                    <p className="text-xs font-semibold text-on-muted">
                      {t("history.dashboard.sessions")}
                    </p>
                    <span className="block text-lg font-bold text-on-surface tabular-nums">
                      {readmeEntries.length}
                    </span>
                  </Panel>
                </div>
              </div>
            )}
          </div>
          {contributions && (
            <div className="border-t border-outline-subtle bg-surface-sunken/60 px-5 sm:px-6 py-5">
              <MemberContributions
                document={designDocTitle}
                summary={contributions.readme}
                legend={contributions.legend}
              />
            </div>
          )}
        </Card>

        <Card as="section" overflowHidden className={cardLayout}>
          <CardHeader
            icon={Network}
            headingAs="h3"
            title="C4 Model"
            layoutClassName="flex flex-wrap items-center justify-between gap-3"
            actions={
              onOpenTab && diagramEntries.length > 0 ? (
                <Button
                  size="sm"
                  variant="outlined"
                  icon={ArrowRight}
                  onClick={() => onOpenTab("diagram")}
                  className="bg-surface border-primary-outline text-primary hover:bg-primary-container hover:text-on-primary-container"
                >
                  {t("history.dashboard.viewDiff")}
                </Button>
              ) : undefined
            }
          />

          <div className="p-5 sm:p-6">
            {!diagramEntries.length ? (
              <EmptyState className="py-8">
                {t(isPersonal ? "history.studentEmpty" : "history.empty", {
                  document: "C4 Model",
                })}
              </EmptyState>
            ) : loading || !latestC4 ? (
              <LoadingPanel label={t("common.loading")} />
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <span className="text-2xl font-bold tracking-tight text-on-surface tabular-nums">
                    {t("history.dashboard.nodesEdges", {
                      nodes: latestC4.nodes,
                      edges: latestC4.relationships,
                    })}
                  </span>
                  {baselineC4 && <DeltaPill delta={latestC4.nodes - baselineC4.nodes} />}
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <Panel className="p-3.5 space-y-1">
                    <p className="text-xs font-semibold text-on-muted">
                      {t("history.dashboard.maxDepth")}
                    </p>
                    <p className="text-lg font-bold text-on-surface tabular-nums">
                      {baselineC4 && baselineC4.maxLevel !== latestC4.maxLevel
                        ? `${formatLevel(baselineC4.maxLevel)} → ${formatLevel(latestC4.maxLevel)}`
                        : formatLevel(latestC4.maxLevel)}
                    </p>
                  </Panel>
                  <Panel className="p-3.5 space-y-1.5">
                    <p className="text-xs font-semibold text-on-muted">
                      {t("history.dashboard.completeness")}
                    </p>
                    <p className="text-lg font-bold text-on-surface tabular-nums">
                      {latestC4.completenessPercent !== null
                        ? `${latestC4.completenessPercent}%`
                        : "—"}
                    </p>
                    {latestC4.completenessPercent !== null && (
                      <MetricProgressBar percent={latestC4.completenessPercent} />
                    )}
                  </Panel>
                  <Panel className="p-3.5 space-y-1.5">
                    <p className="text-xs font-semibold text-on-muted">
                      {t("history.dashboard.techCoverage")}
                    </p>
                    <p className="text-lg font-bold text-on-surface tabular-nums">
                      {latestC4.techEligibleNodes > 0
                        ? `${latestC4.techFilledNodes} / ${latestC4.techEligibleNodes}`
                        : "—"}
                    </p>
                    {techPercent !== null && <MetricProgressBar percent={techPercent} />}
                  </Panel>
                </div>
              </div>
            )}
          </div>
          {contributions && (
            <div className="border-t border-outline-subtle bg-surface-sunken/60 px-5 sm:px-6 py-5">
              <MemberContributions
                document="C4 Model"
                summary={contributions.diagram}
                legend={contributions.legend}
              />
            </div>
          )}
        </Card>
      </div>
      {contributions && (
        <div className="flex items-start gap-2.5 rounded-xl border border-outline-subtle bg-surface-sunken/75 px-4 py-3 text-xs leading-relaxed text-on-muted">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-secondary" />
          <p>
            {t("history.members.method")}
            {(contributions.readme.rows.some((row) => !row.editor) ||
              contributions.diagram.rows.some((row) => !row.editor)) &&
              ` ${t("history.members.unknownHint")}`}
          </p>
        </div>
      )}
    </div>
  );
}
