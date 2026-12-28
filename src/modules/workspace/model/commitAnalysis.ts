import { formatTaipeiDateTime } from "@modules/projects";
import { parseGitHubRepoUrl, type RepoCommit, type RepoCommitDetails } from "@modules/repository";
import type { PersonalWorkspace } from "@modules/workspace-model";
import {
  AnalysisError,
  createAnalysisAnonymizer,
  MAX_ANALYSIS_COMMITS,
  MAX_ANALYSIS_REPO_FILES,
  parseRawAnalysisContent,
  type AnalysisIdentityHints,
  type SavedCommitAnalysis,
} from "@shared/analysisApi";
import { isGitCommitSha } from "@shared/githubRepoUrl";

export interface AnalysisSubjectIdentity {
  groupName?: string;
  personName?: string;
  personEmail?: string;
  memberNames?: readonly string[];
}

export interface BuildEvidenceOptions {
  assignment?: { title: string; content: string };
  repoFiles?: readonly string[];
  identities?: AnalysisIdentityHints;
}

export interface TimelineEntry {
  sha: string;
  timestamp: number | null;
  time: string;
  author: string;
  message: string;
}

export function commitTimeline(commits: RepoCommit[]): TimelineEntry[] {
  const seen = new Set<string>();
  const rows: TimelineEntry[] = [];
  for (const { sha, commit, author } of commits) {
    if (!isGitCommitSha(sha) || seen.has(sha)) continue;
    seen.add(sha);
    const committed = Date.parse(commit?.committer?.date);
    const timestamp = Number.isFinite(committed) ? committed : Date.parse(commit?.author?.date);
    rows.push({
      sha,
      timestamp: Number.isFinite(timestamp) ? timestamp : null,
      time: Number.isFinite(timestamp) ? formatTaipeiDateTime(timestamp) : "",
      author: commit?.author?.name || author?.login || "",
      message: commit?.message?.trim() || "",
    });
  }
  // GitHub returns newest first. Reverse the tie order for commits made in the same second.
  return rows.reverse().sort((a, b) => (a.timestamp ?? Infinity) - (b.timestamp ?? Infinity));
}

export function sampleRange<T>(rows: T[], limit: number): T[] {
  if (rows.length <= limit) return rows;
  return Array.from(
    { length: limit },
    (_, i) => rows[Math.round((i * (rows.length - 1)) / (limit - 1))],
  );
}

export function collectCommitIdentities(
  commits: readonly RepoCommit[],
  base?: AnalysisIdentityHints,
): AnalysisIdentityHints {
  const people = [...(base?.people ?? [])];
  for (const commit of commits) {
    const authorName = commit.commit?.author?.name;
    const authorEmail = commit.commit?.author?.email;
    const authorLogin = commit.author?.login;
    if (authorName || authorEmail || authorLogin) {
      people.push({
        displayName: authorName || authorLogin || "",
        aliases: [authorName, authorLogin, authorEmail],
      });
    }
    const committerName = commit.commit?.committer?.name;
    const committerEmail = commit.commit?.committer?.email;
    const committerLogin = commit.committer?.login;
    if (committerName || committerEmail || committerLogin) {
      people.push({
        displayName: committerName || committerLogin || "",
        aliases: [committerName, committerLogin, committerEmail],
      });
    }
  }
  return { ...base, people };
}

export function buildEvidence(
  samples: TimelineEntry[],
  draft: PersonalWorkspace,
  details: Map<string, RepoCommitDetails>,
  loadedCount: number,
  options?: BuildEvidenceOptions,
) {
  const parsedRepo = parseGitHubRepoUrl(draft.repoUrl);
  const anonymizer = createAnalysisAnonymizer({
    ...options?.identities,
    repoFullName: options?.identities?.repoFullName || parsedRepo?.fullKey || null,
    repoOwner: options?.identities?.repoOwner || parsedRepo?.owner || null,
    people: [
      ...(options?.identities?.people ?? []),
      ...samples.map((entry) => ({
        displayName: entry.author,
        aliases: [entry.author],
      })),
    ],
  });

  let shortened = false;
  function clip(text: string, length: number) {
    if (text.length <= length) return text;
    shortened = true;
    return text.slice(0, length) + "…";
  }
  function clean(text: string, length: number) {
    return clip(anonymizer.scrub(text), length);
  }
  function withinBudget<T>(items: T[], budget: number) {
    const included = [];
    for (const item of items) {
      budget -= JSON.stringify(item).length;
      if (budget < 0) {
        shortened = true;
        break;
      }
      included.push(item);
    }
    return included;
  }

  const { nodes, relationships } = draft.model;
  const designDoc = clean(draft.designDoc.trim(), 14000);
  const assignmentTitle = options?.assignment?.title.trim() ?? "";
  const assignmentContent = options?.assignment?.content.trim() ?? "";
  const assignment =
    assignmentTitle || assignmentContent
      ? {
          title: clean(assignmentTitle, 200),
          description: clean(assignmentContent, 4000),
        }
      : undefined;
  let repoFiles: string[] | undefined;
  if (options?.repoFiles) {
    if (options.repoFiles.length > MAX_ANALYSIS_REPO_FILES) shortened = true;
    repoFiles = options.repoFiles
      .slice(0, MAX_ANALYSIS_REPO_FILES)
      .map((filePath) => clean(filePath, 140));
  }
  const c4 = {
    nodes: withinBudget(
      nodes.map(({ id, parentId, label, kind, category, technology, description }) => ({
        id: anonymizer.scrub(id),
        parentId: parentId === null ? null : anonymizer.scrub(parentId),
        kind,
        category: anonymizer.scrub(category),
        label: anonymizer.scrub(label),
        technology: anonymizer.scrub(technology),
        description: clean(description, 350),
      })),
      18000,
    ),
    relationships: withinBudget(
      relationships.map(({ source, target, label, technology }) => ({
        source: anonymizer.scrub(source),
        target: anonymizer.scrub(target),
        label: anonymizer.scrub(label),
        technology: anonymizer.scrub(technology),
      })),
      10000,
    ),
  };
  const commits = samples.map(({ sha, time, message }, i) => {
    const data = details.get(sha);
    const files = data?.files;
    if (data?.hasMoreFiles || (files && files.length > 8)) shortened = true;
    return {
      number: i + 1,
      time,
      message: clean(message, 180),
      files: files?.slice(0, 8).map(({ filename, status, additions, deletions }) => ({
        filename: clean(filename, 140),
        status,
        additions,
        deletions,
      })),
    };
  });
  return anonymizer.scrubValue({
    timeZone: "Asia/Taipei",
    loadedCount,
    ...(assignment ? { assignment } : {}),
    ...(repoFiles ? { repoFiles } : {}),
    commits,
    designDoc,
    c4,
    shortened,
  });
}

interface AnalysisStage {
  title: string;
  work: string;
  concepts: string[];
  entries: TimelineEntry[];
}

interface AnalysisReport {
  effort: string;
  knowledge: string;
  stages: AnalysisStage[];
}

export interface StoredAnalysisReport extends AnalysisReport {
  shortened: boolean;
  fileCount: number;
  samples: TimelineEntry[];
  model: string;
  analyzedAt?: number;
}

export function parseReport(
  content: string,
  rows: TimelineEntry[],
  samples: TimelineEntry[],
): AnalysisReport {
  const data = parseRawAnalysisContent(content, samples.length);
  let start = 0;
  const stages = data.stages.map((stage) => {
    const last = samples[stage.end - 1];
    const end = last ? rows.findIndex((entry) => entry.sha === last.sha) + 1 : 0;
    if (end <= start) throw new AnalysisError("format");
    const entries = rows.slice(start, end);
    start = end;
    return {
      title: stage.title,
      work: stage.work,
      concepts: stage.concepts,
      entries,
    };
  });
  if (start !== rows.length) throw new AnalysisError("format");
  return { effort: data.effort, knowledge: data.knowledge, stages };
}

export function restoreSavedReport(
  saved: SavedCommitAnalysis,
  rows: TimelineEntry[],
): StoredAnalysisReport | null {
  const samples = sampleRange(rows, MAX_ANALYSIS_COMMITS);
  try {
    return {
      ...parseReport(saved.content, rows, samples),
      shortened: saved.shortened,
      fileCount: saved.fileCount,
      samples,
      model: saved.model,
      analyzedAt: saved.analyzedAt,
    };
  } catch {
    return null;
  }
}
