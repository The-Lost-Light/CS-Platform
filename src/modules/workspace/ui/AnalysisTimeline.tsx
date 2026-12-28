import { useI18n, type MessageKey } from "@modules/i18n";
import { formatTaipeiDateTime, isWorkspaceLate, type Project } from "@modules/projects";
import {
  CommitDiffDialog,
  COMMITS_PER_PAGE,
  createLatestRequestRunner,
  type RepoBundle,
} from "@modules/repository";
import type { PersonalWorkspace } from "@modules/workspace-model";
import {
  AnalysisError,
  createAnalysisAnonymizer,
  isSavedAnalysisCurrent,
  type AnalysisAnonymizer,
  type AnalysisIdentityHints,
  type SavedCommitAnalysis,
} from "@shared/analysisApi";
import { isGitCommitSha } from "@shared/githubRepoUrl";
import { Button, Card, CardHeader, Chip, cn, EmptyState, FeedbackBanner, Panel } from "@shared/ui";
import { useAsyncLoad } from "@shared/useAsyncLoad";
import { Compass, ExternalLink, GitCommitHorizontal, GraduationCap, Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import {
  collectCommitIdentities,
  commitTimeline,
  getInitialDiagramCandidateVersions,
  restoreSavedReport,
  summarizeC4Baseline,
  type AnalysisSubjectIdentity,
  type C4BaselineSummary,
  type InitialC4Snapshot,
  type StoredAnalysisReport,
  type TimelineEntry,
} from "../model/commitAnalysis";
import {
  analyzeTimeline,
  loadInitialC4Baseline,
  loadTimelineBatch,
  type PlatformProvider,
} from "../services/commitAnalysis";
import type { DesignHistorySessions } from "../services/workspaceApi";
import { ArchitectureEvolutionFlow } from "./ArchitectureEvolutionFlow";
import { LearningRadarChart } from "./LearningRadarChart";

interface TimelineProps {
  project: Project;
  subjectId: string;
  workspaceRevision: string | null;
  bundle: RepoBundle;
  draft: PersonalWorkspace;
  provider: PlatformProvider | null;
  savedAnalysis: SavedCommitAnalysis | null;
  onSavedAnalysis?: (saved: SavedCommitAnalysis) => void;
  subjectIdentity?: AnalysisSubjectIdentity;
  designSessions?: DesignHistorySessions | null;
  onOpenC4Compare?: () => void;
  repoControls: ReactNode;
  statusNotices: ReactNode;
}

export function AnalysisTimeline(props: TimelineProps) {
  const { t, locale } = useI18n();
  const {
    project,
    subjectId,
    bundle,
    draft,
    savedAnalysis,
    workspaceRevision,
    subjectIdentity,
    designSessions,
  } = props;
  const repo = bundle.repo.full_name;
  const head = bundle.commits[0]?.sha;
  const [commits, setCommits] = useState(bundle.commits);
  const [next, setNext] = useState<number | null>(() =>
    head &&
    isGitCommitSha(head) &&
    (commits.length === COMMITS_PER_PAGE || (bundle.totalCommits ?? 0) > commits.length)
      ? 1
      : null,
  );
  const [page, setPage] = useState(next);
  const [failed, setFailed] = useState(false);
  const rows = commitTimeline(commits);
  const diagramEntries = useMemo(() => designSessions?.diagram ?? [], [designSessions]);
  const candidateVersions = useMemo(
    () => getInitialDiagramCandidateVersions(diagramEntries),
    [diagramEntries],
  );
  const initialC4 = useAsyncLoad(
    (signal) => loadInitialC4Baseline(project.id, subjectId, diagramEntries, project.mode, signal),
    {
      key: JSON.stringify([project.id, subjectId, candidateVersions]),
      enabled: candidateVersions.length > 0,
    },
  );
  const c4Summary = useMemo(
    () => summarizeC4Baseline(initialC4.data, draft.model),
    [initialC4.data, draft.model],
  );
  const identities = useMemo(
    () =>
      collectCommitIdentities(commits, {
        groupName: subjectIdentity?.groupName,
        repoFullName: repo,
        repoOwner: bundle.repo.owner?.login ?? repo.split("/")[0],
        people: [
          ...(subjectIdentity?.personName || subjectIdentity?.personEmail
            ? [
                {
                  displayName: subjectIdentity.personName,
                  aliases: [subjectIdentity.personName, subjectIdentity.personEmail],
                },
              ]
            : []),
          ...(subjectIdentity?.memberNames ?? []).map((name) => ({
            displayName: name,
            aliases: [name],
          })),
          ...(designSessions?.members ?? []).map((member) => ({
            displayName: member.name,
            aliases: [member.name],
          })),
          ...(designSessions?.sessions ?? [])
            .map((session) => session.editor?.name)
            .filter((name): name is string => Boolean(name))
            .map((name) => ({
              displayName: name,
              aliases: [name],
            })),
        ],
      }),
    [commits, repo, bundle.repo.owner?.login, subjectIdentity, designSessions],
  );
  const anonymizer = useMemo(
    () =>
      createAnalysisAnonymizer(identities, {
        group: locale === "zh-TW" ? "本組" : "the team",
        person:
          locale === "zh-TW"
            ? project.mode === "group"
              ? "組員"
              : "學生"
            : project.mode === "group"
              ? "team member"
              : "the student",
        repo,
      }),
    [identities, locale, project.mode, repo],
  );
  const matchingHeadAnalysis =
    head &&
    isSavedAnalysisCurrent(savedAnalysis, {
      workspaceRevision,
      repo,
      branch: bundle.selectedBranch,
      headSha: head,
    })
      ? savedAnalysis
      : null;
  const autoLoadingMore = Boolean(
    matchingHeadAnalysis &&
    page === null &&
    !failed &&
    next !== null &&
    next <= 10 &&
    rows.length < matchingHeadAnalysis.commitCount &&
    matchingHeadAnalysis.commitCount <= 1000,
  );
  const activePage = page ?? (autoLoadingMore ? next : null);
  useEffect(() => {
    if (!activePage) return;
    const controller = new AbortController();
    void loadTimelineBatch(repo, head, activePage, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setCommits((previous) =>
          activePage === 1 ? result.commits : [...previous, ...result.commits],
        );
        setNext(result.next);
        setPage(null);
        setFailed(false);
      },
      () => {
        if (controller.signal.aborted) return;
        setPage(null);
        setFailed(true);
      },
    );
    return () => controller.abort();
  }, [repo, head, activePage]);
  const restoredReport =
    activePage === null && matchingHeadAnalysis && matchingHeadAnalysis.commitCount === rows.length
      ? restoreSavedReport(matchingHeadAnalysis, rows)
      : null;
  if (!rows.length) {
    return (
      <Card as="section">
        <CardHeader icon={Sparkles} title={t("analysis.title")} truncateTitle={false} />
        <div className="p-5 sm:p-6 space-y-5">
          <Panel className="p-4 space-y-3">
            {props.repoControls}
            {props.statusNotices}
          </Panel>
          <EmptyState>{t("analysis.noCommits")}</EmptyState>
        </div>
      </Card>
    );
  }
  return (
    <Review
      key={rows.length}
      {...props}
      rows={rows}
      identities={identities}
      anonymizer={anonymizer}
      initialC4Snapshot={initialC4.loading ? undefined : (initialC4.data ?? null)}
      c4Summary={c4Summary}
      diagramEntries={diagramEntries}
      loading={activePage !== null}
      failed={failed}
      restoredReport={restoredReport}
      loadEarlier={next ? () => setPage(next) : undefined}
    />
  );
}

function Review({
  project,
  subjectId,
  workspaceRevision,
  bundle,
  provider,
  draft,
  rows,
  identities,
  anonymizer,
  initialC4Snapshot,
  c4Summary,
  diagramEntries,
  onOpenC4Compare,
  loading,
  failed,
  restoredReport,
  onSavedAnalysis,
  loadEarlier,
  repoControls,
  statusNotices,
}: TimelineProps & {
  rows: TimelineEntry[];
  identities: AnalysisIdentityHints;
  anonymizer: AnalysisAnonymizer;
  initialC4Snapshot: InitialC4Snapshot | null | undefined;
  c4Summary: C4BaselineSummary;
  diagramEntries: DesignHistorySessions["diagram"];
  loading: boolean;
  failed: boolean;
  restoredReport: StoredAnalysisReport | null;
  loadEarlier?: () => void;
}) {
  const { t, locale } = useI18n();
  const [runner] = useState(createLatestRequestRunner);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [report, setReport] = useState<StoredAnalysisReport | null>(null);
  const [selectedStage, setSelectedStage] = useState<number | null>(null);
  const [activeCommit, setActiveCommit] = useState<TimelineEntry | null>(null);
  useEffect(() => () => runner.abort(), [runner]);
  const restoreText = useCallback((text: string) => anonymizer.restore(text), [anonymizer]);
  const repo = bundle.repo.full_name;
  const dueDate = project.dueDate;
  const activeReport = report ?? restoredReport;
  const visibleActiveCommit =
    activeCommit && rows.some((row) => row.sha === activeCommit.sha) ? activeCommit : null;
  const effectiveStage = activeReport
    ? selectedStage && selectedStage <= activeReport.stages.length
      ? selectedStage
      : activeReport.stages.length
    : 1;
  const baselineModel =
    c4Summary.hasDistinctInitial && initialC4Snapshot ? initialC4Snapshot.model : draft.model;
  const samples = new Map(activeReport?.samples.map((entry, i) => [entry.sha, i + 1]));
  const canOpenC4Compare = Boolean(
    onOpenC4Compare &&
    (diagramEntries.length > 1 ||
      (diagramEntries.length === 1 && diagramEntries[0].firstVersion < diagramEntries[0].version)),
  );
  function analyze() {
    if (!provider || busy || loading) return;
    void runner.run(
      (signal) =>
        analyzeTimeline(
          repo,
          rows,
          draft,
          provider,
          locale,
          signal,
          {
            projectId: project.id,
            subjectId,
            projectMode: project.mode,
            workspaceRevision,
            branch: bundle.selectedBranch,
            headSha: bundle.commits[0]?.sha ?? "",
          },
          {
            assignment: { title: project.title, content: project.content },
            repoFiles: bundle.fileTree
              .filter((file) => file.type === "blob")
              .map((file) => file.path),
            identities,
            c4History: {
              initialSnapshot: initialC4Snapshot,
              diagramSessions: diagramEntries,
            },
          },
        ),
      {
        onStart: () => {
          setError(null);
          setBusy(true);
        },
        onFinish: () => setBusy(false),
        onSuccess: (result) => {
          setReport(result);
          setSelectedStage(null);
          if (result.savedAnalysis) onSavedAnalysis?.(result.savedAnalysis);
        },
        onError: (reason) =>
          setError(
            reason instanceof AnalysisError ? `analysis.${reason.code}` : "analysis.connection",
          ),
      },
    );
  }

  function entries(list: TimelineEntry[]) {
    return (
      <ol className="ml-2 border-l-2 border-outline-subtle">
        {list.map((entry) => (
          <li key={entry.sha} className="relative pl-5 pb-5 last:pb-0 wrap-anywhere">
            <GitCommitHorizontal
              aria-hidden="true"
              className="absolute -left-[11px] top-0 size-5 bg-surface-elevated text-primary"
            />
            <div
              data-commit-entry={entry.sha}
              onClick={(event) => {
                if (event.target instanceof Element && event.target.closest("a, button")) {
                  return;
                }
                setActiveCommit(entry);
              }}
              className="group rounded-xl border border-transparent px-2.5 py-1.5 -mx-2.5 transition-colors cursor-pointer hover:border-outline-subtle hover:bg-surface-hover"
            >
              <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-on-muted">
                <span className="font-mono">{entry.time || t("analysis.unknown")}</span>
                {isWorkspaceLate(dueDate, entry.timestamp) && (
                  <Chip size="sm" variant="warning">
                    {t("analysis.late")}
                  </Chip>
                )}
                <bdi>{entry.author}</bdi>
                <button
                  type="button"
                  data-commit-diff-trigger={entry.sha}
                  aria-haspopup="dialog"
                  aria-label={t("github.diff.viewCommit", { sha: entry.sha.slice(0, 8) })}
                  onClick={() => setActiveCommit(entry)}
                  className="inline-flex items-center gap-1 font-mono font-semibold text-primary hover:underline cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {entry.sha.slice(0, 8)}
                </button>
                <a
                  className="inline-flex items-center gap-1 text-on-muted hover:text-primary transition-colors"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("github.viewOnGitHub")}
                  title={t("github.viewOnGitHub")}
                  href={`https://github.com/${repo}/commit/${entry.sha}`}
                >
                  <ExternalLink aria-hidden="true" className="size-3.5" />
                </a>
                {samples.has(entry.sha) && (
                  <Chip size="sm" variant="secondary">
                    #{samples.get(entry.sha)}
                  </Chip>
                )}
              </div>
              <p className="mt-1 text-sm text-on-surface whitespace-pre-wrap">
                {entry.message || "—"}
              </p>
            </div>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <Card as="section">
      <CardHeader
        icon={Sparkles}
        title={t("analysis.title")}
        truncateTitle={false}
        layoutClassName="flex flex-wrap items-center justify-between gap-3"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {loadEarlier && (
              <Button
                variant="outlined"
                size="sm"
                loading={loading}
                disabled={loading || busy}
                onClick={loadEarlier}
              >
                {failed ? t("auth.retry") : t("analysis.earlier")}
              </Button>
            )}
            {busy && (
              <Button
                variant="ghost"
                onClick={() => {
                  runner.abort();
                  setBusy(false);
                }}
              >
                {t("admin.cancel")}
              </Button>
            )}
            <Button
              icon={busy ? undefined : Sparkles}
              loading={busy}
              disabled={!provider || loading || busy}
              onClick={analyze}
            >
              {busy ? t("analysis.busy") : activeReport ? t("analysis.again") : t("analysis.start")}
            </Button>
          </div>
        }
      />
      <div className="p-5 sm:p-6 space-y-5">
        <Panel className="p-4 space-y-3">
          {repoControls}
          <div className="flex flex-wrap gap-2 items-center text-xs text-on-muted">
            <Chip variant="primary">{t("github.commitCount", { count: rows.length })}</Chip>
            <span className="font-mono">
              {rows[0].time || t("analysis.unknown")} → {rows.at(-1)?.time || t("analysis.unknown")}
            </span>
            <span>{t("analysis.zone")}</span>
            {dueDate && (
              <span>
                {t("project.deadline")} · {dueDate}
              </span>
            )}
          </div>
          {statusNotices}
        </Panel>
        {loading ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          loadEarlier && (
            <FeedbackBanner kind="warning">
              {failed ? t("analysis.pageError") : t("analysis.partial")}
            </FeedbackBanner>
          )
        )}
        {(!draft.designDoc.trim() || !draft.model.nodes.length) && (
          <FeedbackBanner kind="warning">
            {[
              !draft.designDoc.trim() && t("analysis.noDoc"),
              !draft.model.nodes.length && t("analysis.noModel"),
            ]
              .filter(Boolean)
              .join(" ")}
          </FeedbackBanner>
        )}
        {error && <FeedbackBanner kind="error">{t(error)}</FeedbackBanner>}
        {activeReport && (
          <>
            <p role="status" className="text-xs text-on-muted leading-relaxed wrap-anywhere">
              {t("analysis.coverage", {
                model: activeReport.model,
                count: activeReport.samples.length,
                files: activeReport.fileCount,
              })}
              {activeReport.shortened && " " + t("analysis.shortened")}
              {activeReport.analyzedAt !== undefined &&
                " " +
                  t("analysis.savedAt", { time: formatTaipeiDateTime(activeReport.analyzedAt) })}
            </p>
            <div className="grid lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-7 lg:sticky lg:top-4 min-w-0">
                <ArchitectureEvolutionFlow
                  baselineModel={baselineModel}
                  c4Summary={c4Summary}
                  graph={activeReport.architectureGraph}
                  stageTitles={activeReport.stages.map((stage) => anonymizer.restore(stage.title))}
                  selectedStage={effectiveStage}
                  onSelectStage={setSelectedStage}
                  onOpenC4Compare={canOpenC4Compare ? onOpenC4Compare : undefined}
                  restoreText={restoreText}
                />
              </div>
              <div className="lg:col-span-5 min-w-0">
                <ol className="ml-3 border-l-2 border-primary-outline">
                  {activeReport.stages.map((stage, i) => {
                    const stageNumber = i + 1;
                    const isSelected = stageNumber === effectiveStage;
                    return (
                      <li
                        key={stage.entries[0].sha}
                        data-active-stage={isSelected ? "true" : undefined}
                        onClick={(event) => {
                          if (
                            event.target instanceof Element &&
                            event.target.closest("a, button, summary, details")
                          ) {
                            return;
                          }
                          setSelectedStage(stageNumber);
                        }}
                        className={cn(
                          "relative cursor-pointer pl-6 pb-7 last:pb-0 space-y-2 text-sm leading-relaxed wrap-anywhere transition-colors",
                          isSelected && "text-on-surface",
                        )}
                      >
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          aria-label={t("analysis.stageBadge", { stage: stageNumber })}
                          onClick={() => setSelectedStage(stageNumber)}
                          className={cn(
                            "absolute -left-[13px] flex items-center justify-center size-6 rounded-full text-xs font-bold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                            isSelected
                              ? "bg-primary text-on-primary ring-4 ring-primary/20 shadow-m3-1"
                              : "border-2 border-primary-outline bg-surface-solid text-primary hover:bg-primary-container",
                          )}
                        >
                          {stageNumber}
                        </button>
                        <h3 className="text-base font-bold">
                          <button
                            type="button"
                            onClick={() => setSelectedStage(stageNumber)}
                            className={cn(
                              "text-left transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded",
                              isSelected ? "text-primary" : "text-on-surface",
                            )}
                          >
                            {anonymizer.restore(stage.title)}
                          </button>
                        </h3>
                        <div className="text-xs text-on-muted font-mono">
                          {stage.entries[0].time || t("analysis.unknown")} →{" "}
                          {stage.entries.at(-1)?.time || t("analysis.unknown")}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {[
                            ...new Set(stage.entries.map((entry) => entry.author).filter(Boolean)),
                          ].map((author) => (
                            <Chip key={author} size="sm" variant="neutral" className="max-w-full">
                              <bdi>{author}</bdi>
                            </Chip>
                          ))}
                          {stage.entries.some((entry) =>
                            isWorkspaceLate(dueDate, entry.timestamp),
                          ) && (
                            <Chip size="sm" variant="warning">
                              {t("analysis.lateStage")}
                            </Chip>
                          )}
                        </div>
                        {stage.concepts.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {stage.concepts.map((concept) => (
                              <Chip
                                key={concept}
                                size="sm"
                                variant="primary"
                                className="max-w-full"
                              >
                                {anonymizer.restore(concept)}
                              </Chip>
                            ))}
                          </div>
                        )}
                        <p className="whitespace-pre-line">{anonymizer.restore(stage.work)}</p>
                        <details>
                          <summary className="cursor-pointer py-1 font-semibold text-primary text-xs">
                            {t("analysis.evidence", { count: stage.entries.length })}
                          </summary>
                          <div className="pt-2">{entries(stage.entries)}</div>
                        </details>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <Panel className="p-4 space-y-2 min-w-0">
                <h3 className="flex items-center gap-2 font-bold text-sm text-primary">
                  <Compass className="size-4 shrink-0" />
                  {t("analysis.effort")}
                </h3>
                <p className="text-sm leading-relaxed wrap-anywhere whitespace-pre-line">
                  {anonymizer.restore(activeReport.effort)}
                </p>
              </Panel>
              <Panel className="p-4 space-y-2 min-w-0">
                <h3 className="flex items-center gap-2 font-bold text-sm text-primary">
                  <GraduationCap className="size-4 shrink-0" />
                  {t("analysis.knowledge")}
                </h3>
                <p className="text-sm leading-relaxed wrap-anywhere whitespace-pre-line">
                  {anonymizer.restore(activeReport.knowledge)}
                </p>
              </Panel>
            </div>
            <LearningRadarChart dimensions={activeReport.dimensions} restoreText={restoreText} />
          </>
        )}
      </div>
      {visibleActiveCommit && (
        <CommitDiffDialog
          key={`${repo}:${visibleActiveCommit.sha}`}
          repo={repo}
          commit={{
            sha: visibleActiveCommit.sha,
            message: visibleActiveCommit.message,
            author: visibleActiveCommit.author || undefined,
            time: visibleActiveCommit.time || t("analysis.unknown"),
            branchName: bundle.selectedBranch,
            isLate: isWorkspaceLate(dueDate, visibleActiveCommit.timestamp),
            lateLabel: t("analysis.late"),
          }}
          onDismiss={() => setActiveCommit(null)}
        />
      )}
    </Card>
  );
}
