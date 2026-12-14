import type { DesignTab } from "@modules/c4-editor";
import { useI18n } from "@modules/i18n";
import { formatTaipeiDateTime, type ProjectMode } from "@modules/projects";
import type {
  DesignEditor,
  DesignSession,
  SessionDocument,
  DesignVersion,
} from "@modules/workspace-model";
import { Button, Card, Chip, EmptyState, IconBadge, LoadingPanel, Panel } from "@shared/ui";
import { ArrowRight, CalendarClock, FileText, Network } from "lucide-react";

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
    <div
      aria-hidden="true"
      className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container"
    >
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
    <Card as="section" className="p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <IconBadge icon={CalendarClock} tone="tonal" size="sm" />
          <h2 className="text-base font-bold text-on-surface truncate">
            {t("history.dashboard.activityTitle")}
          </h2>
        </div>
        {dueDate && (
          <Chip size="sm" variant={cadence.lateSessions > 0 ? "danger" : "success"}>
            {cadence.lateSessions > 0
              ? t("history.dashboard.lateSessions", { count: cadence.lateSessions })
              : t("history.dashboard.onTime")}
          </Chip>
        )}
      </div>

      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
        <div className="space-y-3 xl:min-w-72 shrink-0">
          <div className="grid grid-cols-3 gap-2.5">
            <Panel className="p-3 space-y-1">
              <p className="text-xs text-on-muted">{t("history.dashboard.activeDays")}</p>
              <p className="text-2xl font-bold text-on-surface tabular-nums">
                {cadence.activeDays}
              </p>
            </Panel>
            <Panel className="p-3 space-y-1">
              <p className="text-xs text-on-muted">{t("history.dashboard.sessions")}</p>
              <p className="text-2xl font-bold text-on-surface tabular-nums">
                {cadence.totalSessions}
              </p>
            </Panel>
            <Panel className="p-3 space-y-1">
              <p className="text-xs text-on-muted">{t("history.dashboard.totalEdits")}</p>
              <p className="text-2xl font-bold text-on-surface tabular-nums">
                {cadence.totalEdits}
              </p>
            </Panel>
          </div>
          {startText && (
            <p className="text-xs text-on-muted font-mono">
              {startText === endText ? `${startText} (UTC+8)` : `${startText} – ${endText} (UTC+8)`}
            </p>
          )}
        </div>

        <div className="min-w-0 flex-1 xl:flex xl:justify-end">
          <ContributionGraph sessions={sessions} dueDate={dueDate} />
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
  const isPersonal = projectMode === "personal";
  if (!sessions.length && (isPersonal || !members.length)) {
    return (
      <Card as="section" className="p-6">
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
    ? "min-w-0 p-4 sm:p-5 grid gap-4 content-start lg:row-span-3 lg:grid-rows-subgrid lg:items-start"
    : "p-4 sm:p-5 space-y-4";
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
    <div className="space-y-4">
      {sessions.length > 0 && <ActivityOverview sessions={sessions} dueDate={dueDate} />}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card as="section" className={cardLayout}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <IconBadge icon={FileText} tone="tonal" size="sm" />
              <h3 className="text-base font-bold text-on-surface">README.md</h3>
            </div>
            {onOpenTab && readmeEntries.length > 0 && (
              <Button
                size="sm"
                variant="tonal"
                icon={ArrowRight}
                onClick={() => onOpenTab("readme")}
              >
                {t("history.dashboard.viewDiff")}
              </Button>
            )}
          </div>

          {!readmeEntries.length ? (
            <p className="text-sm text-on-muted">
              {t(isPersonal ? "history.studentEmpty" : "history.empty", { document: "README.md" })}
            </p>
          ) : loading || !latestReadme ? (
            <LoadingPanel label={t("common.loading")} />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="text-2xl font-bold text-on-surface tabular-nums">
                  {`${latestReadme.chars.toLocaleString("en-US")} ${t("history.dashboard.charsUnit")}`}
                </span>
                {baselineReadme && <DeltaPill delta={latestReadme.chars - baselineReadme.chars} />}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <Panel className="p-3 space-y-1">
                  <p className="text-xs text-on-muted">{t("history.dashboard.headings")}</p>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-lg font-bold text-on-surface tabular-nums">
                      {latestReadme.headings}
                    </span>
                    {baselineReadme && (
                      <DeltaPill delta={latestReadme.headings - baselineReadme.headings} />
                    )}
                  </div>
                </Panel>
                <Panel className="p-3 space-y-1">
                  <p className="text-xs text-on-muted">{t("history.dashboard.blocks")}</p>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-lg font-bold text-on-surface tabular-nums">
                      {latestReadme.blocks}
                    </span>
                    {baselineReadme && (
                      <DeltaPill delta={latestReadme.blocks - baselineReadme.blocks} />
                    )}
                  </div>
                </Panel>
                <Panel className="p-3 space-y-1">
                  <p className="text-xs text-on-muted">{t("history.dashboard.sessions")}</p>
                  <span className="block text-lg font-bold text-on-surface tabular-nums">
                    {readmeEntries.length}
                  </span>
                </Panel>
              </div>
            </div>
          )}
          {contributions && (
            <MemberContributions
              document="README.md"
              summary={contributions.readme}
              legend={contributions.legend}
            />
          )}
        </Card>

        <Card as="section" className={cardLayout}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <IconBadge icon={Network} tone="tonal" size="sm" />
              <h3 className="text-base font-bold text-on-surface">C4 Model</h3>
            </div>
            {onOpenTab && diagramEntries.length > 0 && (
              <Button
                size="sm"
                variant="tonal"
                icon={ArrowRight}
                onClick={() => onOpenTab("diagram")}
              >
                {t("history.dashboard.viewDiff")}
              </Button>
            )}
          </div>

          {!diagramEntries.length ? (
            <p className="text-sm text-on-muted">
              {t(isPersonal ? "history.studentEmpty" : "history.empty", { document: "C4 Model" })}
            </p>
          ) : loading || !latestC4 ? (
            <LoadingPanel label={t("common.loading")} />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="text-2xl font-bold text-on-surface tabular-nums">
                  {t("history.dashboard.nodesEdges", {
                    nodes: latestC4.nodes,
                    edges: latestC4.relationships,
                  })}
                </span>
                {baselineC4 && <DeltaPill delta={latestC4.nodes - baselineC4.nodes} />}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <Panel className="p-3 space-y-1">
                  <p className="text-xs text-on-muted">{t("history.dashboard.maxDepth")}</p>
                  <p className="text-lg font-bold text-on-surface tabular-nums">
                    {baselineC4 && baselineC4.maxLevel !== latestC4.maxLevel
                      ? `${formatLevel(baselineC4.maxLevel)} → ${formatLevel(latestC4.maxLevel)}`
                      : formatLevel(latestC4.maxLevel)}
                  </p>
                </Panel>
                <Panel className="p-3 space-y-1.5">
                  <p className="text-xs text-on-muted">{t("history.dashboard.completeness")}</p>
                  <p className="text-lg font-bold text-on-surface tabular-nums">
                    {latestC4.completenessPercent !== null
                      ? `${latestC4.completenessPercent}%`
                      : "—"}
                  </p>
                  {latestC4.completenessPercent !== null && (
                    <MetricProgressBar percent={latestC4.completenessPercent} />
                  )}
                </Panel>
                <Panel className="p-3 space-y-1.5">
                  <p className="text-xs text-on-muted">{t("history.dashboard.techCoverage")}</p>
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
          {contributions && (
            <MemberContributions
              document="C4 Model"
              summary={contributions.diagram}
              legend={contributions.legend}
            />
          )}
        </Card>
      </div>
      {contributions && (
        <p className="px-1 text-xs leading-relaxed text-on-muted">
          {t("history.members.method")}
          {(contributions.readme.rows.some((row) => !row.editor) ||
            contributions.diagram.rows.some((row) => !row.editor)) &&
            ` ${t("history.members.unknownHint")}`}
        </p>
      )}
    </div>
  );
}
