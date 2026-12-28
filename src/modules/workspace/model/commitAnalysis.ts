import type { C4File, C4Node } from "@modules/c4-model";
import { formatTaipeiDateTime } from "@modules/projects";
import { parseGitHubRepoUrl, type RepoCommit, type RepoCommitDetails } from "@modules/repository";
import type { PersonalWorkspace, SessionDocument } from "@modules/workspace-model";
import {
  AnalysisError,
  createAnalysisAnonymizer,
  MAX_ANALYSIS_COMMITS,
  MAX_ANALYSIS_REPO_FILES,
  parseRawAnalysisContent,
  type AnalysisIdentityHints,
  type RawArchitectureGraph,
  type RawRadarDimensions,
  type SavedCommitAnalysis,
} from "@shared/analysisApi";
import { isGitCommitSha } from "@shared/githubRepoUrl";

import { compareC4 } from "./c4Diff";

export interface AnalysisSubjectIdentity {
  groupName?: string;
  personName?: string;
  personEmail?: string;
  memberNames?: readonly string[];
}

export interface InitialC4Snapshot {
  version: number;
  editedAt: number;
  model: C4File;
}

export interface C4BaselineSummary {
  hasDistinctInitial: boolean;
  initialVersion: number | null;
  initialCapturedAt: string;
  initialNodes: number;
  initialEdges: number;
  currentNodes: number;
  currentEdges: number;
  added: number;
  modified: number;
  removed: number;
}

export interface C4HistoryContext {
  initialSnapshot?: InitialC4Snapshot | null;
  diagramSessions?: readonly SessionDocument[];
}

export interface BuildEvidenceOptions {
  assignment?: { title: string; content: string };
  repoFiles?: readonly string[];
  identities?: AnalysisIdentityHints;
  c4History?: C4HistoryContext;
}

export function getInitialDiagramCandidateVersions(
  diagramSessions: readonly SessionDocument[],
): number[] {
  if (!diagramSessions.length) return [];
  const first = diagramSessions[0];
  if (diagramSessions.length === 1) {
    return first.firstVersion > 0 && first.firstVersion < first.version ? [first.firstVersion] : [];
  }
  const latestVersion = diagramSessions[diagramSessions.length - 1].version;
  const raw = [
    first.version,
    ...(first.firstVersion > 0 && first.firstVersion < first.version ? [first.firstVersion] : []),
    ...diagramSessions.slice(1, 3).map((session) => session.version),
  ];
  const seen = new Set<number>();
  const candidates: number[] = [];
  for (const version of raw) {
    if (version <= 0 || version === latestVersion || seen.has(version)) continue;
    seen.add(version);
    candidates.push(version);
    if (candidates.length >= 3) break;
  }
  return candidates;
}

function countByKind<T extends { kind: string }>(items: Map<string, T>, kind: string): number {
  let count = 0;
  for (const item of items.values()) {
    if (item.kind === kind) count++;
  }
  return count;
}

export function summarizeC4Baseline(
  initialSnapshot: InitialC4Snapshot | null | undefined,
  currentModel: C4File,
): C4BaselineSummary {
  const diff =
    initialSnapshot && initialSnapshot.model.nodes.length > 0
      ? compareC4(initialSnapshot.model, currentModel)
      : null;
  const hasDistinctInitial = Boolean(diff && !diff.identical && !diff.layoutOnly);
  if (!hasDistinctInitial || !diff || !initialSnapshot) {
    return {
      hasDistinctInitial: false,
      initialVersion: null,
      initialCapturedAt: "",
      initialNodes: 0,
      initialEdges: 0,
      currentNodes: currentModel.nodes.length,
      currentEdges: currentModel.relationships.length,
      added: 0,
      modified: 0,
      removed: 0,
    };
  }
  return {
    hasDistinctInitial: true,
    initialVersion: initialSnapshot.version,
    initialCapturedAt: formatTaipeiDateTime(initialSnapshot.editedAt),
    initialNodes: initialSnapshot.model.nodes.length,
    initialEdges: initialSnapshot.model.relationships.length,
    currentNodes: currentModel.nodes.length,
    currentEdges: currentModel.relationships.length,
    added: countByKind(diff.right.nodes, "added") + countByKind(diff.right.relationships, "added"),
    modified:
      countByKind(diff.right.nodes, "modified") + countByKind(diff.right.relationships, "modified"),
    removed:
      countByKind(diff.left.nodes, "removed") + countByKind(diff.left.relationships, "removed"),
  };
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
  let c4Evolution: Record<string, unknown> | undefined;
  if (options?.c4History !== undefined) {
    const { initialSnapshot, diagramSessions = [] } = options.c4History;
    const summary = summarizeC4Baseline(initialSnapshot, draft.model);
    const sessions = sampleRange([...diagramSessions], 12).map((session, idx) => ({
      order: idx + 1,
      startedAt: formatTaipeiDateTime(session.startedAt),
      endedAt: formatTaipeiDateTime(session.endedAt),
      edits: session.count,
    }));
    if (summary.hasDistinctInitial && initialSnapshot) {
      const diff = compareC4(initialSnapshot.model, draft.model);
      const beforeById = new Map<string, C4Node>(
        initialSnapshot.model.nodes.map((node) => [node.id, node]),
      );
      const afterById = new Map<string, C4Node>(nodes.map((node) => [node.id, node]));
      const beforeRelById = new Map(
        initialSnapshot.model.relationships.map((rel) => [rel.id, rel]),
      );
      const afterRelById = new Map(relationships.map((rel) => [rel.id, rel]));
      const labelOf = (map: Map<string, C4Node>, id: string) =>
        clean(map.get(id)?.label || id, 120);

      const addedNodes: string[] = [];
      const modifiedNodes: string[] = [];
      for (const [id, change] of diff.right.nodes) {
        const after = afterById.get(id);
        if (!after) continue;
        if (change.kind === "added" && addedNodes.length < 25) {
          addedNodes.push(`${clean(after.label || id, 120)} (${after.kind})`);
        } else if (change.kind === "modified" && modifiedNodes.length < 25) {
          const before = beforeById.get(id);
          const beforeLabel = clean(before?.label || id, 120);
          const afterLabel = clean(after.label || id, 120);
          const title = beforeLabel === afterLabel ? afterLabel : `${beforeLabel} -> ${afterLabel}`;
          modifiedNodes.push(`${title} [${change.fields.map((f) => f.field).join(", ")}]`);
        }
      }
      const removedNodes: string[] = [];
      for (const [id, change] of diff.left.nodes) {
        const before = beforeById.get(id);
        if (change.kind === "removed" && before && removedNodes.length < 25) {
          removedNodes.push(`${clean(before.label || id, 120)} (${before.kind})`);
        }
      }
      const addedRelationships: string[] = [];
      for (const [id, change] of diff.right.relationships) {
        const rel = afterRelById.get(id);
        if (change.kind === "added" && rel && addedRelationships.length < 20) {
          addedRelationships.push(
            `${labelOf(afterById, rel.source)} -> ${labelOf(afterById, rel.target)}: ${clean(rel.label, 120)}`,
          );
        }
      }
      const removedRelationships: string[] = [];
      for (const [id, change] of diff.left.relationships) {
        const rel = beforeRelById.get(id);
        if (change.kind === "removed" && rel && removedRelationships.length < 20) {
          removedRelationships.push(
            `${labelOf(beforeById, rel.source)} -> ${labelOf(beforeById, rel.target)}: ${clean(rel.label, 120)}`,
          );
        }
      }
      c4Evolution = {
        hasDistinctInitial: true,
        sessions,
        initial: {
          version: initialSnapshot.version,
          capturedAt: summary.initialCapturedAt,
          nodes: withinBudget(
            initialSnapshot.model.nodes.map(
              ({ id, parentId, label, kind, category, technology, description }) => ({
                id: anonymizer.scrub(id),
                parentId: parentId === null ? null : anonymizer.scrub(parentId),
                kind,
                category: anonymizer.scrub(category),
                label: anonymizer.scrub(label),
                technology: anonymizer.scrub(technology),
                description: clean(description, 220),
              }),
            ),
            10000,
          ),
          relationships: withinBudget(
            initialSnapshot.model.relationships.map(({ source, target, label, technology }) => ({
              source: anonymizer.scrub(source),
              target: anonymizer.scrub(target),
              label: anonymizer.scrub(label),
              technology: anonymizer.scrub(technology),
            })),
            6000,
          ),
        },
        changes: {
          counts: {
            initialNodes: summary.initialNodes,
            currentNodes: summary.currentNodes,
            initialRelationships: summary.initialEdges,
            currentRelationships: summary.currentEdges,
            added: summary.added,
            modified: summary.modified,
            removed: summary.removed,
          },
          addedNodes,
          removedNodes,
          modifiedNodes,
          addedRelationships,
          removedRelationships,
        },
      };
    } else {
      c4Evolution = {
        hasDistinctInitial: false,
        sessions,
      };
    }
  }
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
    ...(c4Evolution ? { c4Evolution } : {}),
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
  dimensions: RawRadarDimensions;
  stages: AnalysisStage[];
  architectureGraph: RawArchitectureGraph;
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
  return {
    effort: data.effort,
    knowledge: data.knowledge,
    dimensions: data.dimensions,
    stages,
    architectureGraph: data.architectureGraph,
  };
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
