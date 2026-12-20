import { isGitCommitSha, parseGitHubRepoUrl } from "./githubRepoUrl";
import { isRecord } from "./isRecord";

export const MAX_ANALYSIS_COMMITS = 120;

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

export interface RawAnalysisStage {
  end: number;
  title: string;
  work: string;
  designDoc: string;
  c4: string;
}

export interface RawAnalysisReport {
  designDoc: string;
  c4: string;
  stages: RawAnalysisStage[];
}

export function parseRawAnalysisContent(
  content: string,
  sampleCount: number,
  options: { hasDesignDoc: boolean; hasC4: boolean },
): RawAnalysisReport {
  function invalid(): never {
    throw new AnalysisError("format");
  }
  function prose(value: unknown) {
    if (typeof value !== "string" || !value.trim() || value.length > 4000) return invalid();
    return value.trim();
  }
  function comparison(value: Record<string, unknown>) {
    return {
      designDoc: options.hasDesignDoc ? prose(value.designDoc) : "",
      c4: options.hasC4 ? prose(value.c4) : "",
    };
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
      title: prose(stage.title),
      work: prose(stage.work),
      ...comparison(stage),
    };
  });
  if (prevEnd !== sampleCount) return invalid();
  return { ...comparison(data), stages };
}
