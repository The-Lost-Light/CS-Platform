import type { DesignTab } from "@modules/c4-editor";
import { useI18n } from "@modules/i18n";
import { formatTaipeiDateTime, type ProjectMode } from "@modules/projects";
import type {
  DesignEditor,
  DesignSession,
  SessionDocument,
  DesignVersion,
} from "@modules/workspace-model";
import { Button, Card, CardHeader, Chip, cn, EmptyState, LoadingPanel } from "@shared/ui";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  LayoutDashboard,
  Network,
} from "lucide-react";

import {
  analyzeC4,
  analyzeCadence,
  analyzeMemberContributions,
  analyzeReadme,
  editorLabels,
} from "../model/progressMetrics";
import { ContributionGraph, ContributionLegend } from "./ContributionGraph";
import { contributionLegend, MemberContributions } from "./MemberContributions";

export function HistoryDashboard({
  sessions,
  members = [],
  readmeEntries,
  diagramEntries,
  latest,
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

  const cadence = sessions.length > 0 ? analyzeCadence(sessions, dueDate) : null;
  const startText =
    cadence && cadence.firstAt !== null ? formatTaipeiDateTime(cadence.firstAt) : "";
  const endText = cadence && cadence.lastAt !== null ? formatTaipeiDateTime(cadence.lastAt) : "";

  const contributions = isPersonal
    ? null
    : {
        legend: contributionLegend(editorLabels(sessions, members)),
        readme: analyzeMemberContributions(sessions, members, "readme"),
        diagram: analyzeMemberContributions(sessions, members, "diagram"),
      };
  const latestReadme = latest ? analyzeReadme(latest.designDoc) : null;
  const latestC4 = latest ? analyzeC4(latest.model) : null;

  const formatLevel = (level: 0 | 1 | 2 | 3 | 4) =>
    level === 0 ? t("history.dashboard.emptyLevel") : `C${level}`;

  const completenessText =
    latestC4 && latestC4.completenessPercent !== null ? `${latestC4.completenessPercent}%` : "—";
  const techText =
    latestC4 && latestC4.techEligibleNodes > 0
      ? `${latestC4.techFilledNodes}/${latestC4.techEligibleNodes}`
      : "—";

  const viewDiffButtonClass =
    "-my-1 -mr-2.5 shrink-0 gap-1 text-primary hover:bg-primary-container hover:text-on-primary-container";

  return (
    <Card as="section" overflowHidden>
      <CardHeader
        icon={LayoutDashboard}
        title={t("history.dashboard.title")}
        layoutClassName="flex flex-wrap items-center justify-between gap-3"
        actions={
          cadence && (startText || dueDate) ? (
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-on-muted">
              {startText && (
                <span className="inline-flex max-w-full items-center gap-1.5">
                  <Clock aria-hidden="true" className="size-3.5 shrink-0 text-secondary" />
                  <span className="truncate font-mono tabular-nums">
                    {startText === endText
                      ? `${startText} (UTC+8)`
                      : `${startText} – ${endText} (UTC+8)`}
                  </span>
                </span>
              )}
              {dueDate && (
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
              )}
            </div>
          ) : undefined
        }
      />

      <div
        className={cn(
          "grid grid-cols-1 divide-y divide-outline-subtle lg:divide-y-0 lg:divide-x",
          cadence ? "lg:grid-cols-3" : "lg:grid-cols-2",
        )}
      >
        {cadence && (
          <div className="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
            <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <CalendarClock aria-hidden="true" className="size-4 shrink-0 text-primary" />
                <h3 className="truncate text-sm font-bold text-on-surface">
                  {t("history.dashboard.activityTitle")}
                </h3>
              </div>
              <ContributionLegend />
            </div>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-on-muted tabular-nums">
              <span className="whitespace-nowrap">
                {t("history.dashboard.activeDays")}{" "}
                <strong className="ml-0.5 text-base font-bold text-on-surface">
                  {cadence.activeDays}
                </strong>
              </span>
              <span className="whitespace-nowrap">
                {t("history.dashboard.sessions")}{" "}
                <strong className="ml-0.5 text-base font-bold text-on-surface">
                  {cadence.totalSessions}
                </strong>
              </span>
              <span className="whitespace-nowrap">
                {t("history.dashboard.totalEdits")}{" "}
                <strong className="ml-0.5 text-base font-bold text-on-surface">
                  {cadence.totalEdits}
                </strong>
              </span>
            </div>
            <ContributionGraph sessions={sessions} dueDate={dueDate} />
          </div>
        )}

        <div data-document="readme" className="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
          <div className="flex min-h-6 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <FileText aria-hidden="true" className="size-4 shrink-0 text-primary" />
              <h3 className="truncate text-sm font-bold text-on-surface">{designDocTitle}</h3>
            </div>
            {onOpenTab && readmeEntries.length > 0 && (
              <Button
                size="sm"
                variant="ghost"
                trailingIcon={ArrowRight}
                onClick={() => onOpenTab("readme")}
                className={viewDiffButtonClass}
              >
                {t("history.dashboard.viewDiff")}
              </Button>
            )}
          </div>

          <div>
            {!readmeEntries.length ? (
              <p className="py-1 text-xs text-on-muted">
                {t(isPersonal ? "history.studentEmpty" : "history.empty", {
                  document: designDocTitle,
                })}
              </p>
            ) : loading || !latestReadme ? (
              <LoadingPanel label={t("common.loading")} />
            ) : (
              <>
                <div className="text-lg font-bold leading-snug tracking-tight text-on-surface tabular-nums">
                  {`${latestReadme.chars.toLocaleString("en-US")} ${t("history.dashboard.charsUnit")}`}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-on-muted tabular-nums">
                  <span className="whitespace-nowrap">
                    {`${t("history.dashboard.headings")} ${latestReadme.headings}`}
                  </span>
                  <span aria-hidden="true" className="text-outline">
                    ·
                  </span>
                  <span className="whitespace-nowrap">
                    {`${t("history.dashboard.blocks")} ${latestReadme.blocks}`}
                  </span>
                  <span aria-hidden="true" className="text-outline">
                    ·
                  </span>
                  <span className="whitespace-nowrap">
                    {`${t("history.dashboard.sessions")} ${readmeEntries.length}`}
                  </span>
                </div>
              </>
            )}
          </div>
          {contributions && (
            <div className="mt-auto border-t border-outline-subtle/80 pt-3">
              <MemberContributions
                document={designDocTitle}
                summary={contributions.readme}
                legend={contributions.legend}
              />
            </div>
          )}
        </div>

        <div data-document="diagram" className="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
          <div className="flex min-h-6 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Network aria-hidden="true" className="size-4 shrink-0 text-primary" />
              <h3 className="truncate text-sm font-bold text-on-surface">C4 Model</h3>
            </div>
            {onOpenTab && diagramEntries.length > 0 && (
              <Button
                size="sm"
                variant="ghost"
                trailingIcon={ArrowRight}
                onClick={() => onOpenTab("diagram")}
                className={viewDiffButtonClass}
              >
                {t("history.dashboard.viewDiff")}
              </Button>
            )}
          </div>

          <div>
            {!diagramEntries.length ? (
              <p className="py-1 text-xs text-on-muted">
                {t(isPersonal ? "history.studentEmpty" : "history.empty", {
                  document: "C4 Model",
                })}
              </p>
            ) : loading || !latestC4 ? (
              <LoadingPanel label={t("common.loading")} />
            ) : (
              <>
                <div className="text-lg font-bold leading-snug tracking-tight text-on-surface tabular-nums">
                  {t("history.dashboard.nodesEdges", {
                    nodes: latestC4.nodes,
                    edges: latestC4.relationships,
                  })}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-on-muted tabular-nums">
                  <span className="whitespace-nowrap">
                    {`${t("history.dashboard.maxDepth")} ${formatLevel(latestC4.maxLevel)}`}
                  </span>
                  <span aria-hidden="true" className="text-outline">
                    ·
                  </span>
                  <span className="whitespace-nowrap">
                    {`${t("history.dashboard.completeness")} ${completenessText}`}
                  </span>
                  <span aria-hidden="true" className="text-outline">
                    ·
                  </span>
                  <span className="whitespace-nowrap">
                    {`${t("history.dashboard.techCoverage")} ${techText}`}
                  </span>
                </div>
              </>
            )}
          </div>
          {contributions && (
            <div className="mt-auto border-t border-outline-subtle/80 pt-3">
              <MemberContributions
                document="C4 Model"
                summary={contributions.diagram}
                legend={contributions.legend}
              />
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
