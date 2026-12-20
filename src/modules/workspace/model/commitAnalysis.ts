import { formatTaipeiDateTime } from "@modules/projects";
import type { RepoCommit, RepoCommitDetails } from "@modules/repository";
import type { PersonalWorkspace } from "@modules/workspace-model";
import {
  AnalysisError,
  MAX_ANALYSIS_COMMITS,
  parseRawAnalysisContent,
  type SavedCommitAnalysis,
} from "@shared/analysisApi";
import { isGitCommitSha } from "@shared/githubRepoUrl";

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

export function buildEvidence(
  samples: TimelineEntry[],
  draft: PersonalWorkspace,
  details: Map<string, RepoCommitDetails>,
  loadedCount: number,
) {
  let shortened = false;
  function clip(text: string, length: number) {
    if (text.length <= length) return text;
    shortened = true;
    return text.slice(0, length) + "…";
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
  const designDoc = clip(draft.designDoc.trim(), 14000);
  const c4 = {
    nodes: withinBudget(
      nodes.map(({ id, parentId, label, kind, category, technology, description }) => ({
        id,
        parentId,
        kind,
        category,
        label,
        technology,
        description: clip(description, 350),
      })),
      18000,
    ),
    relationships: withinBudget(
      relationships.map(({ source, target, label, technology }) => ({
        source,
        target,
        label,
        technology,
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
      message: clip(message, 180),
      files: files?.slice(0, 8).map(({ filename, status, additions, deletions }) => ({
        filename: clip(filename, 140),
        status,
        additions,
        deletions,
      })),
    };
  });
  return {
    timeZone: "Asia/Taipei",
    loadedCount,
    commits,
    designDoc,
    c4,
    shortened,
  };
}

interface Comparison {
  designDoc: string;
  c4: string;
}

export interface AnalysisStage extends Comparison {
  title: string;
  work: string;
  entries: TimelineEntry[];
}

export interface AnalysisReport extends Comparison {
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
  draft: PersonalWorkspace,
): AnalysisReport {
  const data = parseRawAnalysisContent(content, samples.length, {
    hasDesignDoc: Boolean(draft.designDoc.trim()),
    hasC4: draft.model.nodes.length > 0,
  });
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
      entries,
      designDoc: stage.designDoc,
      c4: stage.c4,
    };
  });
  if (start !== rows.length) throw new AnalysisError("format");
  return { stages, designDoc: data.designDoc, c4: data.c4 };
}

export function restoreSavedReport(
  saved: SavedCommitAnalysis,
  rows: TimelineEntry[],
  draft: PersonalWorkspace,
): StoredAnalysisReport | null {
  const samples = sampleRange(rows, MAX_ANALYSIS_COMMITS);
  try {
    return {
      ...parseReport(saved.content, rows, samples, draft),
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
