import type { Locale } from "@modules/i18n";
import type { ProjectMode } from "@modules/projects";
import {
  fetchGitHubCommitDetails,
  fetchTimelinePage,
  type RepoCommit,
  type RepoCommitDetails,
} from "@modules/repository";
import type { PersonalWorkspace, SessionDocument } from "@modules/workspace-model";
import {
  AnalysisError,
  isSavedCommitAnalysis,
  MAX_ANALYSIS_COMMITS,
  type CommitAnalysisTarget,
  type SavedCommitAnalysis,
} from "@shared/analysisApi";
import { isGitCommitSha } from "@shared/githubRepoUrl";
import { isRecord } from "@shared/isRecord";

import {
  buildEvidence,
  getInitialDiagramCandidateVersions,
  parseReport,
  sampleRange,
  type BuildEvidenceOptions,
  type InitialC4Snapshot,
  type StoredAnalysisReport,
  type TimelineEntry,
} from "../model/commitAnalysis";
import { loadDesignVersion } from "./workspaceApi";

const ADMIN_API = "/api/admin/analysis";
export interface PlatformProvider {
  origin: string;
  model: string;
}

interface PlatformAnalysisState {
  provider: PlatformProvider | null;
  analyses: SavedCommitAnalysis[];
}

interface AnalysisContext {
  projectId: string;
  subjectId: string;
  projectMode?: ProjectMode;
  workspaceRevision: string | null;
  branch: string;
  headSha: string;
}

export async function loadInitialC4Baseline(
  projectId: string,
  subjectId: string,
  diagramSessions: readonly SessionDocument[],
  mode: ProjectMode,
  signal: AbortSignal,
): Promise<InitialC4Snapshot | null> {
  for (const version of getInitialDiagramCandidateVersions(diagramSessions)) {
    signal.throwIfAborted();
    try {
      const snapshot = await loadDesignVersion(projectId, subjectId, version, signal, mode);
      if (snapshot.model.nodes.length > 0) {
        return {
          version: snapshot.version,
          editedAt: snapshot.editedAt,
          model: snapshot.model,
        };
      }
    } catch {
      if (signal.aborted) throw signal.reason;
    }
  }
  return null;
}

export async function loadPlatformAnalysis(
  projectId: string,
  subjectId: string,
  signal: AbortSignal,
): Promise<PlatformAnalysisState> {
  const query = `?${new URLSearchParams({ projectId, subjectId })}`;
  const response = await fetch(ADMIN_API + query, { signal, cache: "no-store" });
  if (!response.ok) throw new AnalysisError("config");
  const data = await response.json();
  const rawProvider = isRecord(data) ? data.provider : undefined;
  let provider: PlatformProvider | null;
  if (rawProvider === null) {
    provider = null;
  } else if (
    isRecord(rawProvider) &&
    typeof rawProvider.origin === "string" &&
    typeof rawProvider.model === "string"
  ) {
    provider = { origin: rawProvider.origin, model: rawProvider.model };
  } else {
    throw new AnalysisError("config");
  }
  const analyses =
    isRecord(data) && Array.isArray(data.analyses)
      ? data.analyses.filter(isSavedCommitAnalysis)
      : [];
  return { provider, analyses };
}

export async function loadTimelineBatch(
  repo: string,
  head: string,
  page: number,
  signal: AbortSignal,
) {
  const commits: RepoCommit[] = [];
  for (let i = 0; i < 3; i++) {
    const result = await fetchTimelinePage(repo, head, page + i, signal);
    signal.throwIfAborted();
    commits.push(...result.commits);
    if (!result.hasMore || !result.commits.length) return { commits, next: null };
  }
  return { commits, next: page + 3 };
}

async function complete(
  provider: PlatformProvider,
  evidence: ReturnType<typeof buildEvidence>,
  locale: Locale,
  signal: AbortSignal,
  target?: CommitAnalysisTarget,
): Promise<{ content: string; analyzedAt?: number }> {
  const response = await fetch(ADMIN_API, {
    method: "POST",
    signal,
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      origin: provider.origin,
      model: provider.model,
      locale,
      evidence,
      ...(target ? { target } : {}),
    }),
  });
  const data: unknown = await response.json();
  if (isRecord(data)) {
    if (response.ok && typeof data.content === "string") {
      return {
        content: data.content,
        ...(typeof data.analyzedAt === "number" && Number.isFinite(data.analyzedAt)
          ? { analyzedAt: data.analyzedAt }
          : {}),
      };
    }
    const code = data.error;
    if (
      code === "credentials" ||
      code === "limited" ||
      code === "format" ||
      code === "config" ||
      code === "timeout"
    )
      throw new AnalysisError(code);
  }
  throw new AnalysisError("connection");
}

export async function analyzeTimeline(
  repo: string,
  rows: TimelineEntry[],
  draft: PersonalWorkspace,
  provider: PlatformProvider,
  locale: Locale,
  signal: AbortSignal,
  context?: AnalysisContext,
  evidenceOptions?: BuildEvidenceOptions,
): Promise<StoredAnalysisReport & { savedAnalysis?: SavedCommitAnalysis }> {
  const details = new Map<string, RepoCommitDetails>();
  const samples = sampleRange(rows, MAX_ANALYSIS_COMMITS);
  const targets = sampleRange(samples, 6);
  // Keep GitHub concurrency low. Messages still provide evidence when a diff is unavailable.
  for (let i = 0; i < targets.length; i += 2) {
    signal.throwIfAborted();
    await Promise.all(
      targets.slice(i, i + 2).map(async ({ sha }) => {
        const result = await fetchGitHubCommitDetails(repo, sha, 1, signal).catch(() => null);
        if (result?.sha === sha && !result.diffError && result.files) details.set(sha, result);
      }),
    );
  }
  signal.throwIfAborted();
  let resolvedEvidenceOptions = evidenceOptions;
  if (
    evidenceOptions?.c4History &&
    evidenceOptions.c4History.initialSnapshot === undefined &&
    evidenceOptions.c4History.diagramSessions?.length &&
    context?.projectId &&
    context.subjectId
  ) {
    const mode: ProjectMode =
      context.projectMode ?? (context.subjectId.startsWith("group-") ? "group" : "personal");
    const initialSnapshot = await loadInitialC4Baseline(
      context.projectId,
      context.subjectId,
      evidenceOptions.c4History.diagramSessions,
      mode,
      signal,
    );
    resolvedEvidenceOptions = {
      ...evidenceOptions,
      c4History: { ...evidenceOptions.c4History, initialSnapshot },
    };
  }
  const evidence = buildEvidence(samples, draft, details, rows.length, resolvedEvidenceOptions);
  const target: CommitAnalysisTarget | undefined =
    context?.projectId &&
    context.subjectId &&
    context.workspaceRevision &&
    context.branch &&
    isGitCommitSha(context.headSha)
      ? {
          projectId: context.projectId,
          subjectId: context.subjectId,
          workspaceRevision: context.workspaceRevision,
          repo,
          branch: context.branch,
          headSha: context.headSha,
          commitCount: rows.length,
          fileCount: details.size,
          shortened: evidence.shortened,
        }
      : undefined;
  const { content, analyzedAt } = await complete(provider, evidence, locale, signal, target);
  const parsed = parseReport(content, rows, samples);
  const savedAnalysis: SavedCommitAnalysis | undefined =
    target && typeof analyzedAt === "number"
      ? {
          workspaceRevision: target.workspaceRevision,
          repo: target.repo,
          branch: target.branch,
          headSha: target.headSha,
          commitCount: target.commitCount,
          fileCount: target.fileCount,
          shortened: target.shortened,
          model: provider.model,
          content,
          analyzedAt,
        }
      : undefined;
  return {
    ...parsed,
    shortened: evidence.shortened,
    fileCount: details.size,
    samples,
    model: provider.model,
    ...(typeof analyzedAt === "number" ? { analyzedAt } : {}),
    ...(savedAnalysis ? { savedAnalysis } : {}),
  };
}
