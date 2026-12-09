import type { RepoBranch, RepoCommit, RepoTag } from "./repository";

export const GIT_GRAPH_COLORS = [
  "var(--primary)",
  "var(--git-graph-branch-1)",
  "var(--git-graph-branch-2)",
  "var(--git-graph-branch-3)",
  "var(--git-graph-branch-4)",
  "var(--git-graph-branch-5)",
] as const;

export interface GitGraphBranchRef {
  name: string;
  isDefault: boolean;
  isSelected: boolean;
}

export interface GitGraphTagRef {
  name: string;
}

export interface GitGraphLaneSegment {
  col: number;
  colorIndex: number;
  branchName: string;
}

export interface GitGraphCurveSegment {
  fromCol: number;
  toCol: number;
  colorIndex: number;
  branchName: string;
  extendBottom: boolean;
}

export interface GitGraphRow {
  commit: RepoCommit;
  column: number;
  colorIndex: number;
  branchName: string;
  isMerge: boolean;
  passThroughLanes: GitGraphLaneSegment[];
  hasIncomingStraight: boolean;
  incomingCurves: GitGraphCurveSegment[];
  hasOutgoingStraight: boolean;
  hasTruncatedParent: boolean;
  outgoingMergeCurves: GitGraphCurveSegment[];
  branches: GitGraphBranchRef[];
  tags: GitGraphTagRef[];
}

export interface GitGraphModel {
  rows: GitGraphRow[];
  maxColumns: number;
}

export interface BuildGitGraphInput {
  commits: readonly RepoCommit[];
  branches?: readonly RepoBranch[];
  knownBranches?: readonly RepoBranch[];
  tags?: readonly RepoTag[];
  defaultBranch?: string;
  selectedBranch?: string;
}

function stripRemotePrefix(raw: string): string {
  const withoutRefs = raw.startsWith("refs/remotes/") ? raw.slice("refs/remotes/".length) : raw;
  for (const prefix of ["origin/", "upstream/"]) {
    if (withoutRefs.startsWith(prefix) && withoutRefs.length > prefix.length) {
      return withoutRefs.slice(prefix.length);
    }
  }
  return withoutRefs;
}

/** Extracts merged branch names from standard Git and GitHub merge commit messages. */
export function parseMergedBranchNames(message: string | undefined): string[] {
  const subject = (message ?? "").split(/\r?\n/)[0]?.trim() ?? "";
  if (!subject) return [];

  const prMatch = subject.match(/^Merge pull request #\d+ from ([^\s]+)$/i);
  if (prMatch?.[1]) {
    const raw = prMatch[1];
    const slashIndex = raw.indexOf("/");
    const branch =
      slashIndex !== -1 && slashIndex < raw.length - 1 ? raw.slice(slashIndex + 1) : raw;
    return branch ? [branch] : [];
  }

  const remoteMatch = subject.match(/^Merge remote-tracking branch ['"]([^'"]+)['"]/i);
  if (remoteMatch?.[1]) {
    const branch = stripRemotePrefix(remoteMatch[1].trim());
    return branch ? [branch] : [];
  }

  const multiMatch = subject.match(/^Merge branches (.+?)(?: into [^\s'"]+)?$/i);
  if (multiMatch?.[1]) {
    const names = Array.from(multiMatch[1].matchAll(/['"]([^'"]+)['"]/g), (m) =>
      m[1].trim(),
    ).filter(Boolean);
    if (names.length > 0) return names;
  }

  const branchMatch = subject.match(/^Merge branch ['"]([^'"]+)['"]/i);
  if (branchMatch?.[1]) {
    const branch = branchMatch[1].trim();
    return branch ? [branch] : [];
  }

  const unquotedMatch = subject.match(/^Merge ([^\s'"]+) into [^\s'"]+$/i);
  if (unquotedMatch?.[1]) {
    const raw = unquotedMatch[1].trim();
    const branch = raw.startsWith("origin/") && raw.length > 7 ? raw.slice(7) : raw;
    return branch ? [branch] : [];
  }

  return [];
}

function getCommitTimestamp(commit: RepoCommit): number {
  const rawDate = commit.commit?.committer?.date || commit.commit?.author?.date || "";
  if (!rawDate) return Number.NEGATIVE_INFINITY;
  const parsed = Date.parse(rawDate);
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

function extractUniqueParents(commit: RepoCommit): string[] {
  const parents: string[] = [];
  const seen = new Set<string>();
  for (const parent of commit.parents ?? []) {
    const sha = parent?.sha;
    if (!sha || sha === commit.sha || seen.has(sha)) continue;
    seen.add(sha);
    parents.push(sha);
  }
  return parents;
}

function sortCommitsTopologically(
  uniqueCommits: readonly RepoCommit[],
  commitBySha: ReadonlyMap<string, RepoCommit>,
  firstSeenIndex: ReadonlyMap<string, number>,
): {
  orderedCommits: RepoCommit[];
  uniqueParentsBySha: Map<string, string[]>;
} {
  const uniqueParentsBySha = new Map<string, string[]>();
  const knownParentsBySha = new Map<string, string[]>();
  const unplacedChildCount = new Map<string, number>();

  for (const commit of uniqueCommits) {
    unplacedChildCount.set(commit.sha, 0);
    const allParents = extractUniqueParents(commit);
    uniqueParentsBySha.set(commit.sha, allParents);
    knownParentsBySha.set(
      commit.sha,
      allParents.filter((sha) => commitBySha.has(sha)),
    );
  }

  for (const commit of uniqueCommits) {
    for (const parentSha of knownParentsBySha.get(commit.sha) ?? []) {
      unplacedChildCount.set(parentSha, (unplacedChildCount.get(parentSha) ?? 0) + 1);
    }
  }

  const ready: RepoCommit[] = [];
  for (const commit of uniqueCommits) {
    if ((unplacedChildCount.get(commit.sha) ?? 0) === 0) {
      ready.push(commit);
    }
  }

  const orderedCommits: RepoCommit[] = [];
  const placed = new Set<string>();

  while (ready.length > 0) {
    let bestIndex = 0;
    let bestTime = getCommitTimestamp(ready[0]);
    let bestSeen = firstSeenIndex.get(ready[0].sha) ?? Number.MAX_SAFE_INTEGER;

    for (let i = 1; i < ready.length; i++) {
      const candidate = ready[i];
      const candidateTime = getCommitTimestamp(candidate);
      const candidateSeen = firstSeenIndex.get(candidate.sha) ?? Number.MAX_SAFE_INTEGER;
      if (candidateTime > bestTime || (candidateTime === bestTime && candidateSeen < bestSeen)) {
        bestIndex = i;
        bestTime = candidateTime;
        bestSeen = candidateSeen;
      }
    }

    const [nextCommit] = ready.splice(bestIndex, 1);
    orderedCommits.push(nextCommit);
    placed.add(nextCommit.sha);

    for (const parentSha of knownParentsBySha.get(nextCommit.sha) ?? []) {
      const remaining = (unplacedChildCount.get(parentSha) ?? 0) - 1;
      unplacedChildCount.set(parentSha, remaining);
      if (remaining === 0) {
        const parentCommit = commitBySha.get(parentSha);
        if (parentCommit && !placed.has(parentSha)) {
          ready.push(parentCommit);
        }
      }
    }
  }

  if (orderedCommits.length < uniqueCommits.length) {
    for (const commit of uniqueCommits) {
      if (!placed.has(commit.sha)) {
        orderedCommits.push(commit);
      }
    }
  }

  return { orderedCommits, uniqueParentsBySha };
}

function groupBranchesBySha(
  branches: readonly RepoBranch[],
  defaultBranch: string,
  selectedBranch?: string,
): Map<string, GitGraphBranchRef[]> {
  const bySha = new Map<string, GitGraphBranchRef[]>();
  const seenNames = new Set<string>();

  for (const branch of branches) {
    const sha = branch.commit?.sha;
    if (!sha || !branch.name || seenNames.has(branch.name)) continue;
    seenNames.add(branch.name);
    const list = bySha.get(sha) ?? [];
    list.push({
      name: branch.name,
      isDefault: branch.name === defaultBranch,
      isSelected: selectedBranch !== undefined && branch.name === selectedBranch,
    });
    bySha.set(sha, list);
  }

  for (const list of bySha.values()) {
    list.sort((a, b) => {
      if (a.isSelected !== b.isSelected) return a.isSelected ? -1 : 1;
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  return bySha;
}

function groupTagsBySha(tags: readonly RepoTag[]): Map<string, GitGraphTagRef[]> {
  const bySha = new Map<string, GitGraphTagRef[]>();
  const seenNames = new Set<string>();

  for (const tag of tags) {
    const sha = tag.commit?.sha;
    if (!sha || !tag.name || seenNames.has(tag.name)) continue;
    seenNames.add(tag.name);
    const list = bySha.get(sha) ?? [];
    list.push({ name: tag.name });
    bySha.set(sha, list);
  }

  for (const list of bySha.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name));
  }

  return bySha;
}

/** Builds a topological DAG swimlane layout for repository commits, branches, and tags. */
export function buildGitGraph({
  commits,
  branches = [],
  knownBranches,
  tags = [],
  defaultBranch = "main",
  selectedBranch,
}: BuildGitGraphInput): GitGraphModel {
  const commitBySha = new Map<string, RepoCommit>();
  const firstSeenIndex = new Map<string, number>();
  const uniqueCommits: RepoCommit[] = [];

  for (const commit of commits) {
    if (!commit?.sha || commitBySha.has(commit.sha)) continue;
    commitBySha.set(commit.sha, commit);
    firstSeenIndex.set(commit.sha, uniqueCommits.length);
    uniqueCommits.push(commit);
  }

  if (uniqueCommits.length === 0) {
    return { rows: [], maxColumns: 1 };
  }

  const { orderedCommits, uniqueParentsBySha } = sortCommitsTopologically(
    uniqueCommits,
    commitBySha,
    firstSeenIndex,
  );
  const branchesBySha = groupBranchesBySha(branches, defaultBranch, selectedBranch);
  const lookupBranchesBySha =
    knownBranches && knownBranches !== branches
      ? groupBranchesBySha(knownBranches, defaultBranch, selectedBranch)
      : branchesBySha;
  const tagsBySha = groupTagsBySha(tags);

  interface ActiveLane {
    sha: string;
    colorIndex: number;
    branchName: string;
    isFallbackName: boolean;
  }

  const activeLanes: Array<ActiveLane | null> = [];
  let nextFeatureColor = 1;
  let maxColumns = 1;

  function allocateColor(isDefaultBranch: boolean): number {
    if (isDefaultBranch) return 0;
    const paletteSize = GIT_GRAPH_COLORS.length - 1;
    const color = 1 + ((nextFeatureColor - 1) % paletteSize);
    nextFeatureColor += 1;
    return color;
  }

  function allocateLane(entry: ActiveLane): number {
    const emptyIndex = activeLanes.indexOf(null);
    if (emptyIndex !== -1) {
      activeLanes[emptyIndex] = entry;
      return emptyIndex;
    }
    activeLanes.push(entry);
    return activeLanes.length - 1;
  }

  function resolveKnownBranchName(sha: string, avoidName?: string): string | undefined {
    const refs = lookupBranchesBySha.get(sha);
    if (!refs || refs.length === 0) return undefined;
    if (avoidName) {
      const preferred = refs.find((ref) => ref.name !== avoidName);
      if (preferred) return preferred.name;
    }
    return refs[0]?.name;
  }

  const rows: GitGraphRow[] = [];

  for (const commit of orderedCommits) {
    const branchRefs = branchesBySha.get(commit.sha) ?? [];
    const tagRefs = tagsBySha.get(commit.sha) ?? [];

    const matchingCols: number[] = [];
    for (let col = 0; col < activeLanes.length; col++) {
      if (activeLanes[col]?.sha === commit.sha) {
        matchingCols.push(col);
      }
    }

    let column: number;
    let colorIndex: number;
    let branchName: string;
    let isFallbackName: boolean;
    let hasIncomingStraight: boolean;
    const incomingCurves: GitGraphCurveSegment[] = [];

    if (matchingCols.length > 0) {
      column = matchingCols[0];
      const matchedLane = activeLanes[column]!;
      colorIndex = matchedLane.colorIndex;
      branchName = matchedLane.branchName;
      isFallbackName = matchedLane.isFallbackName;
      hasIncomingStraight = true;

      if (isFallbackName) {
        const upgraded = resolveKnownBranchName(commit.sha, selectedBranch || defaultBranch);
        if (upgraded && (colorIndex === 0 || upgraded !== defaultBranch)) {
          branchName = upgraded;
          isFallbackName = false;
        }
      }

      for (const otherCol of matchingCols.slice(1)) {
        const otherLane = activeLanes[otherCol]!;
        incomingCurves.push({
          fromCol: otherCol,
          toCol: column,
          colorIndex: otherLane.colorIndex,
          branchName: otherLane.branchName,
          extendBottom: false,
        });
        activeLanes[otherCol] = null;
      }
    } else {
      branchName =
        branchRefs[0]?.name ??
        resolveKnownBranchName(commit.sha) ??
        selectedBranch ??
        defaultBranch;
      isFallbackName = false;
      colorIndex = allocateColor(branchName === defaultBranch);
      column = allocateLane({ sha: commit.sha, colorIndex, branchName, isFallbackName });
      hasIncomingStraight = false;
    }

    const passThroughLanes: GitGraphLaneSegment[] = [];
    for (let col = 0; col < activeLanes.length; col++) {
      const lane = activeLanes[col];
      if (col !== column && lane !== null) {
        passThroughLanes.push({
          col,
          colorIndex: lane.colorIndex,
          branchName: lane.branchName,
        });
      }
    }

    const uniqueParents = uniqueParentsBySha.get(commit.sha) ?? [];
    const isMerge = uniqueParents.length > 1;
    const firstParent = uniqueParents[0];
    let hasOutgoingStraight = false;
    let hasTruncatedParent = false;

    if (!firstParent) {
      activeLanes[column] = null;
    } else if (commitBySha.has(firstParent)) {
      activeLanes[column] = { sha: firstParent, colorIndex, branchName, isFallbackName };
      hasOutgoingStraight = true;
    } else {
      activeLanes[column] = null;
      hasTruncatedParent = true;
    }

    const outgoingMergeCurves: GitGraphCurveSegment[] = [];
    const mergeParents = uniqueParents.slice(1);
    const parsedMergeBranches =
      mergeParents.length > 0 ? parseMergedBranchNames(commit.commit?.message) : [];

    for (let idx = 0; idx < mergeParents.length; idx++) {
      const parentSha = mergeParents[idx];
      if (!commitBySha.has(parentSha)) continue;
      const candidateName =
        parsedMergeBranches[idx] || resolveKnownBranchName(parentSha, branchName);
      const existingCol = activeLanes.findIndex((lane) => lane?.sha === parentSha);

      if (existingCol !== -1) {
        const existingLane = activeLanes[existingCol]!;
        if (
          existingLane.isFallbackName &&
          candidateName &&
          (existingLane.colorIndex === 0 || candidateName !== defaultBranch)
        ) {
          existingLane.branchName = candidateName;
          existingLane.isFallbackName = false;
        }
        outgoingMergeCurves.push({
          fromCol: column,
          toCol: existingCol,
          colorIndex: existingLane.colorIndex,
          branchName: existingLane.branchName,
          // The existing lane already draws its own vertical segment.
          extendBottom: false,
        });
      } else {
        const mergeBranchName = candidateName ?? `merge/${parentSha.slice(0, 7)}`;
        const mergeColor = allocateColor(mergeBranchName === defaultBranch);
        const mergeCol = allocateLane({
          sha: parentSha,
          colorIndex: mergeColor,
          branchName: mergeBranchName,
          isFallbackName: !candidateName,
        });
        outgoingMergeCurves.push({
          fromCol: column,
          toCol: mergeCol,
          colorIndex: mergeColor,
          branchName: mergeBranchName,
          extendBottom: true,
        });
      }
    }

    while (activeLanes.length > 0 && activeLanes[activeLanes.length - 1] === null) {
      activeLanes.pop();
    }

    maxColumns = Math.max(
      maxColumns,
      column + 1,
      activeLanes.length,
      ...incomingCurves.map((curve) => curve.fromCol + 1),
      ...outgoingMergeCurves.map((curve) => curve.toCol + 1),
    );

    rows.push({
      commit,
      column,
      colorIndex,
      branchName,
      isMerge,
      passThroughLanes,
      hasIncomingStraight,
      incomingCurves,
      hasOutgoingStraight,
      hasTruncatedParent,
      outgoingMergeCurves,
      branches: branchRefs,
      tags: tagRefs,
    });
  }

  return { rows, maxColumns };
}
