import { useI18n, type MessageKey } from "@modules/i18n";
import { formatTaipeiDateTime, isWorkspaceLate, type Project } from "@modules/projects";
import { COMMITS_PER_PAGE, createLatestRequestRunner, type RepoBundle } from "@modules/repository";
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
import { Button, Card, CardHeader, Chip, EmptyState, FeedbackBanner, Panel } from "@shared/ui";
import { Compass, GitCommitHorizontal, GraduationCap, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import {
  collectCommitIdentities,
  commitTimeline,
  restoreSavedReport,
  type AnalysisSubjectIdentity,
  type StoredAnalysisReport,
  type TimelineEntry,
} from "../model/commitAnalysis";
import {
  analyzeTimeline,
  loadTimelineBatch,
  type PlatformProvider,
} from "../services/commitAnalysis";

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
  repoControls: ReactNode;
  statusNotices: ReactNode;
}

export function AnalysisTimeline(props: TimelineProps) {
  const { t, locale } = useI18n();
  const { project, bundle, savedAnalysis, workspaceRevision, subjectIdentity } = props;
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
        ],
      }),
    [commits, repo, bundle.repo.owner?.login, subjectIdentity],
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
  useEffect(() => () => runner.abort(), [runner]);
  const repo = bundle.repo.full_name;
  const dueDate = project.dueDate;
  const activeReport = report ?? restoredReport;
  const samples = new Map(activeReport?.samples.map((entry, i) => [entry.sha, i + 1]));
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
            <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-on-muted">
              <span className="font-mono">{entry.time || t("analysis.unknown")}</span>
              {isWorkspaceLate(dueDate, entry.timestamp) && (
                <Chip size="sm" variant="warning">
                  {t("analysis.late")}
                </Chip>
              )}
              <bdi>{entry.author}</bdi>
              <a
                className="text-primary font-mono hover:underline"
                target="_blank"
                rel="noopener noreferrer"
                href={`https://github.com/${repo}/commit/${entry.sha}`}
              >
                {entry.sha.slice(0, 8)}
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
            <div className="grid md:grid-cols-2 gap-4">
              <Panel className="p-4 space-y-2">
                <h3 className="flex items-center gap-2 font-bold text-sm text-primary">
                  <Compass className="size-4" />
                  {t("analysis.effort")}
                </h3>
                <p className="text-sm leading-relaxed wrap-anywhere whitespace-pre-line">
                  {anonymizer.restore(activeReport.effort)}
                </p>
              </Panel>
              <Panel className="p-4 space-y-2">
                <h3 className="flex items-center gap-2 font-bold text-sm text-primary">
                  <GraduationCap className="size-4" />
                  {t("analysis.knowledge")}
                </h3>
                <p className="text-sm leading-relaxed wrap-anywhere whitespace-pre-line">
                  {anonymizer.restore(activeReport.knowledge)}
                </p>
              </Panel>
            </div>
            <ol className="ml-3 border-l-2 border-primary-outline">
              {activeReport.stages.map((stage, i) => (
                <li
                  key={stage.entries[0].sha}
                  className="relative pl-6 pb-7 last:pb-0 space-y-2 text-sm leading-relaxed wrap-anywhere"
                >
                  <span className="absolute -left-[13px] flex items-center justify-center size-6 rounded-full bg-primary text-on-primary text-xs font-bold">
                    {i + 1}
                  </span>
                  <h3 className="text-base font-bold">{anonymizer.restore(stage.title)}</h3>
                  <div className="text-xs text-on-muted font-mono">
                    {stage.entries[0].time || t("analysis.unknown")} →{" "}
                    {stage.entries.at(-1)?.time || t("analysis.unknown")}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[...new Set(stage.entries.map((entry) => entry.author).filter(Boolean))].map(
                      (author) => (
                        <Chip key={author} size="sm" variant="neutral" className="max-w-full">
                          <bdi>{author}</bdi>
                        </Chip>
                      ),
                    )}
                    {stage.entries.some((entry) => isWorkspaceLate(dueDate, entry.timestamp)) && (
                      <Chip size="sm" variant="warning">
                        {t("analysis.lateStage")}
                      </Chip>
                    )}
                  </div>
                  {stage.concepts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {stage.concepts.map((concept) => (
                        <Chip key={concept} size="sm" variant="primary" className="max-w-full">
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
              ))}
            </ol>
          </>
        )}
      </div>
    </Card>
  );
}
