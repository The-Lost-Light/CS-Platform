import { isGitCommitSha, parseGitHubRepoUrl } from "./githubRepoUrl";
import { isRecord } from "./isRecord";

export {
  createAnalysisAnonymizer,
  type AnalysisAnonymizer,
  type AnalysisIdentityHints,
  type AnalysisPersonIdentity,
  type AnalysisRestoreFallbacks,
} from "./anonymizeAnalysis";

export const MAX_ANALYSIS_COMMITS = 120;
export const MAX_ANALYSIS_REPO_FILES = 80;

export class AnalysisError extends Error {
  constructor(
    readonly code: "credentials" | "limited" | "format" | "connection" | "config" | "timeout",
  ) {
    super(code);
  }
}

export interface CommitAnalysisTarget {
  projectId: string;
  subjectId: string;
  workspaceRevision: string;
  repo: string;
  branch: string;
  headSha: string;
  commitCount: number;
  fileCount: number;
  shortened: boolean;
}

export interface SavedCommitAnalysis {
  workspaceRevision: string;
  repo: string;
  branch: string;
  headSha: string;
  commitCount: number;
  fileCount: number;
  shortened: boolean;
  model: string;
  content: string;
  analyzedAt: number;
}

function trimmedString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : null;
}

function integerInRange(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : null;
}

export function parseCommitAnalysisTarget(value: unknown): CommitAnalysisTarget | null {
  if (!isRecord(value)) return null;
  const projectId = trimmedString(value.projectId, 128);
  const subjectId = trimmedString(value.subjectId, 128);
  const workspaceRevision = trimmedString(value.workspaceRevision, 128);
  const branch = trimmedString(value.branch, 255);
  const parsedRepo = typeof value.repo === "string" ? parseGitHubRepoUrl(value.repo) : null;
  const headSha = typeof value.headSha === "string" ? value.headSha.trim() : "";
  const commitCount = integerInRange(value.commitCount, 1, 100_000);
  const fileCount = integerInRange(value.fileCount, 0, 6);
  if (
    !projectId ||
    !subjectId ||
    !workspaceRevision ||
    !branch ||
    !parsedRepo ||
    !isGitCommitSha(headSha) ||
    commitCount === null ||
    fileCount === null ||
    typeof value.shortened !== "boolean"
  ) {
    return null;
  }
  return {
    projectId,
    subjectId,
    workspaceRevision,
    repo: parsedRepo.fullKey,
    branch,
    headSha,
    commitCount,
    fileCount,
    shortened: value.shortened,
  };
}

export function isSavedCommitAnalysis(value: unknown): value is SavedCommitAnalysis {
  if (!isRecord(value)) return false;
  return Boolean(
    trimmedString(value.workspaceRevision, 128) &&
    typeof value.repo === "string" &&
    parseGitHubRepoUrl(value.repo) !== null &&
    trimmedString(value.branch, 255) &&
    typeof value.headSha === "string" &&
    isGitCommitSha(value.headSha) &&
    integerInRange(value.commitCount, 1, 100_000) !== null &&
    integerInRange(value.fileCount, 0, 6) !== null &&
    typeof value.shortened === "boolean" &&
    typeof value.model === "string" &&
    value.model.trim().length > 0 &&
    typeof value.content === "string" &&
    value.content.trim().length > 0 &&
    typeof value.analyzedAt === "number" &&
    Number.isFinite(value.analyzedAt) &&
    value.analyzedAt >= 0,
  );
}

export function isSavedAnalysisCurrent(
  saved: SavedCommitAnalysis | null | undefined,
  current: {
    workspaceRevision: string | null;
    repo: string;
    branch: string;
    headSha: string;
    commitCount?: number;
  },
): saved is SavedCommitAnalysis {
  if (!saved || !current.workspaceRevision) return false;
  return (
    saved.workspaceRevision === current.workspaceRevision &&
    saved.repo.toLowerCase() === current.repo.toLowerCase() &&
    saved.branch === current.branch &&
    saved.headSha.toLowerCase() === current.headSha.toLowerCase() &&
    (current.commitCount === undefined || saved.commitCount === current.commitCount)
  );
}

export type RawArchitectureStatus = "matched" | "modified" | "added" | "unimplemented";
export type RawArchitectureKind = "person" | "system" | "container" | "component" | "code";

export interface RawArchitectureNode {
  id: string;
  parentId: string | null;
  kind: RawArchitectureKind;
  label: string;
  technology: string;
  description: string;
  status: RawArchitectureStatus;
  stage: number | null;
}

export interface RawArchitectureRelationship {
  source: string;
  target: string;
  label: string;
  technology: string;
  status: RawArchitectureStatus;
  stage: number | null;
}

export interface RawArchitectureGraph {
  nodes: RawArchitectureNode[];
  relationships: RawArchitectureRelationship[];
}

export const RADAR_DIMENSION_KEYS = [
  "agency",
  "thinking",
  "problemSolving",
  "architecture",
  "knowledge",
] as const;
export type RadarDimensionKey = (typeof RADAR_DIMENSION_KEYS)[number];
export const RADAR_MAX_SCORE = 5;

export interface RawRadarDimension {
  score: number;
  note: string;
}

export type RawRadarDimensions = Record<RadarDimensionKey, RawRadarDimension>;

export interface RawAnalysisStage {
  end: number;
  title: string;
  work: string;
  concepts: string[];
}

export interface RawAnalysisReport {
  effort: string;
  knowledge: string;
  dimensions: RawRadarDimensions;
  stages: RawAnalysisStage[];
  architectureGraph: RawArchitectureGraph;
}

export function isValidAnalysisEvidence(value: unknown): value is Record<string, unknown> {
  if (
    !isRecord(value) ||
    !Array.isArray(value.commits) ||
    !value.commits.length ||
    value.commits.length > MAX_ANALYSIS_COMMITS ||
    typeof value.designDoc !== "string" ||
    !isRecord(value.c4)
  ) {
    return false;
  }
  if (value.assignment !== undefined) {
    if (
      !isRecord(value.assignment) ||
      typeof value.assignment.title !== "string" ||
      value.assignment.title.length > 300 ||
      typeof value.assignment.description !== "string" ||
      value.assignment.description.length > 5000
    ) {
      return false;
    }
  }
  if (value.repoFiles !== undefined) {
    if (
      !Array.isArray(value.repoFiles) ||
      value.repoFiles.length > MAX_ANALYSIS_REPO_FILES ||
      !value.repoFiles.every((file) => typeof file === "string" && file.length <= 200)
    ) {
      return false;
    }
  }
  if (value.c4Evolution !== undefined) {
    if (!isRecord(value.c4Evolution) || JSON.stringify(value.c4Evolution).length > 40_000) {
      return false;
    }
  }
  return true;
}

export function parseRawAnalysisContent(content: string, sampleCount: number): RawAnalysisReport {
  function invalid(): never {
    throw new AnalysisError("format");
  }
  function prose(value: unknown, maxLength = 4000) {
    if (typeof value !== "string" || !value.trim() || value.length > maxLength) return invalid();
    return value.trim();
  }
  function optionalString(value: unknown, maxLength: number): string {
    if (value === undefined || value === null) return "";
    if (typeof value !== "string") return invalid();
    const trimmed = value.trim();
    if (trimmed.length > maxLength) return invalid();
    return trimmed;
  }
  function parseStatus(value: unknown): RawArchitectureStatus {
    if (
      value === "matched" ||
      value === "modified" ||
      value === "added" ||
      value === "unimplemented"
    ) {
      return value;
    }
    if (value === "removed") return "unimplemented";
    return invalid();
  }
  function parseKind(value: unknown): RawArchitectureKind {
    if (typeof value !== "string") return invalid();
    const normalized = value.trim().toLowerCase();
    if (
      normalized === "person" ||
      normalized === "system" ||
      normalized === "container" ||
      normalized === "component" ||
      normalized === "code"
    ) {
      return normalized;
    }
    return invalid();
  }
  function parseStage(
    value: unknown,
    status: RawArchitectureStatus,
    stageCount: number,
  ): number | null {
    if (status === "unimplemented") {
      if (value === null || value === undefined || value === 0) return null;
    }
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > stageCount) {
      return invalid();
    }
    return value;
  }
  function parseArchitectureGraph(value: unknown, stageCount: number): RawArchitectureGraph {
    if (
      !isRecord(value) ||
      !Array.isArray(value.nodes) ||
      !value.nodes.length ||
      value.nodes.length > 120 ||
      !Array.isArray(value.relationships) ||
      value.relationships.length > 200
    ) {
      return invalid();
    }
    const seenNodeIds = new Set<string>();
    const nodes: RawArchitectureNode[] = [];
    for (const rawNode of value.nodes) {
      if (!isRecord(rawNode)) return invalid();
      const id = prose(rawNode.id, 128);
      if (id === "__c4_boundary__") return invalid();
      if (seenNodeIds.has(id)) continue;
      seenNodeIds.add(id);
      const rawParent = optionalString(rawNode.parentId, 128);
      const parentId = !rawParent || rawParent === id ? null : rawParent;
      const status = parseStatus(rawNode.status);
      nodes.push({
        id,
        parentId,
        kind: parseKind(rawNode.kind),
        label: prose(rawNode.label, 200),
        technology: optionalString(rawNode.technology, 200),
        description: optionalString(rawNode.description, 600),
        status,
        stage: parseStage(rawNode.stage, status, stageCount),
      });
    }
    if (!nodes.length) return invalid();
    const relationships: RawArchitectureRelationship[] = [];
    for (const rawRel of value.relationships) {
      if (!isRecord(rawRel)) return invalid();
      const source = prose(rawRel.source, 128);
      const target = prose(rawRel.target, 128);
      if (source === target) continue;
      const status = parseStatus(rawRel.status);
      relationships.push({
        source,
        target,
        label: prose(rawRel.label, 200),
        technology: optionalString(rawRel.technology, 200),
        status,
        stage: parseStage(rawRel.stage, status, stageCount),
      });
    }
    return { nodes, relationships };
  }
  function parseDimensions(value: unknown): RawRadarDimensions {
    if (!isRecord(value)) return invalid();
    const result = {} as RawRadarDimensions;
    for (const key of RADAR_DIMENSION_KEYS) {
      const entry = value[key];
      if (!isRecord(entry)) return invalid();
      const score = integerInRange(entry.score, 1, RADAR_MAX_SCORE);
      if (score === null) return invalid();
      result[key] = {
        score,
        note: prose(entry.note, 300),
      };
    }
    return result;
  }
  function concepts(value: unknown): string[] {
    if (!Array.isArray(value)) return invalid();
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of value) {
      if (typeof item !== "string") return invalid();
      const trimmed = item.trim();
      if (trimmed.length > 120) return invalid();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      result.push(trimmed);
    }
    return result.slice(0, 5);
  }
  let data: unknown;
  try {
    data = JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""));
  } catch {
    return invalid();
  }
  if (
    !isRecord(data) ||
    !Array.isArray(data.stages) ||
    !data.stages.length ||
    data.stages.length > 8
  ) {
    return invalid();
  }
  let prevEnd = 0;
  const stages = data.stages.map((stage: unknown) => {
    if (
      !isRecord(stage) ||
      typeof stage.end !== "number" ||
      !Number.isInteger(stage.end) ||
      stage.end <= prevEnd ||
      stage.end > sampleCount
    ) {
      return invalid();
    }
    prevEnd = stage.end;
    return {
      end: stage.end,
      title: prose(stage.title, 300),
      work: prose(stage.work, 4000),
      concepts: concepts(stage.concepts),
    };
  });
  if (prevEnd !== sampleCount) return invalid();
  return {
    effort: prose(data.effort, 4000),
    knowledge: prose(data.knowledge, 4000),
    dimensions: parseDimensions(data.dimensions),
    stages,
    architectureGraph: parseArchitectureGraph(data.architectureGraph, stages.length),
  };
}
