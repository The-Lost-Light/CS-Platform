import {
  C4_MAX_LEVELS,
  toC4NodeMap,
  type C4File,
  type C4Node,
  type C4NodeMap,
} from "@modules/c4-model";
import {
  formatTaipeiDateTime,
  isWorkspaceLate,
  parseProjectDueDate,
  TAIPEI_OFFSET_MS,
} from "@modules/projects";
import type { DesignEditor, DesignSession } from "@modules/workspace-model";

interface ReadmeMetrics {
  chars: number;
  headings: number;
  codeBlocks: number;
  tables: number;
  blocks: number;
}

interface C4Metrics {
  nodes: number;
  relationships: number;
  maxLevel: 0 | 1 | 2 | 3 | 4;
  describedNodes: number;
  completenessPercent: number | null;
  techEligibleNodes: number;
  techFilledNodes: number;
}

interface CadenceMetrics {
  totalSessions: number;
  totalEdits: number;
  activeDays: number;
  firstAt: number | null;
  lastAt: number | null;
  lateSessions: number;
}

type ContributionLevel = 0 | 1 | 2 | 3 | 4;

export interface ContributionDay {
  date: string;
  edits: number;
  readme: boolean;
  diagram: boolean;
  late: boolean;
  isDeadline: boolean;
  level: ContributionLevel;
}

interface ContributionMonthLabel {
  weekIndex: number;
  month: number;
}

interface ContributionGraphData {
  weeks: ContributionDay[][];
  months: ContributionMonthLabel[];
  deadlineDate: string | null;
}

const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/;
const HEADING_RE = /^\s{0,3}#{1,6}\s+\S/;
const TABLE_DELIMITER_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

export function analyzeReadme(doc: string): ReadmeMetrics {
  const chars = Array.from(doc.replace(/\s+/g, "")).length;
  let headings = 0;
  let codeBlocks = 0;
  let tables = 0;
  let fenceChar: "`" | "~" | null = null;
  let fenceLength = 0;
  let inTable = false;

  const lines = doc.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fenceChar) {
      const closeMatch = line.match(FENCE_RE);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceChar &&
        closeMatch[1].length >= fenceLength &&
        line.trim().length === closeMatch[1].length
      ) {
        fenceChar = null;
        fenceLength = 0;
      }
      continue;
    }
    const openMatch = line.match(FENCE_RE);
    if (openMatch) {
      fenceChar = openMatch[1][0] as "`" | "~";
      fenceLength = openMatch[1].length;
      inTable = false;
      codeBlocks++;
      continue;
    }
    if (HEADING_RE.test(line)) {
      headings++;
      inTable = false;
      continue;
    }
    const nextLine = lines[i + 1];
    if (
      !inTable &&
      line.includes("|") &&
      nextLine !== undefined &&
      TABLE_DELIMITER_RE.test(nextLine) &&
      nextLine.includes("|")
    ) {
      tables++;
      inTable = true;
      continue;
    }
    if (!line.includes("|")) {
      inTable = false;
    }
  }

  return { chars, headings, codeBlocks, tables, blocks: codeBlocks + tables };
}

function resolveC4NodeDepth(node: C4Node, byId: C4NodeMap, depths: Map<string, number>): number {
  const cached = depths.get(node.id);
  if (cached !== undefined) return cached;

  let depth = 1;
  let current = node;
  const trail = [node.id];
  let hitCycle = false;

  while (current.parentId && depth < C4_MAX_LEVELS) {
    const parentDepth = depths.get(current.parentId);
    if (parentDepth !== undefined) {
      depth = Math.min(C4_MAX_LEVELS, depth + parentDepth);
      break;
    }
    if (trail.includes(current.parentId)) {
      hitCycle = true;
      break;
    }
    const parent = byId.get(current.parentId);
    if (!parent) break;
    trail.push(parent.id);
    depth++;
    current = parent;
  }

  if (!hitCycle) depths.set(node.id, depth);
  return depth;
}

export function analyzeC4(model: C4File): C4Metrics {
  const byId = toC4NodeMap(model.nodes);
  const depths = new Map<string, number>();
  let maxLevel: 0 | 1 | 2 | 3 | 4 = 0;
  let describedNodes = 0;
  let techEligibleNodes = 0;
  let techFilledNodes = 0;

  for (const node of model.nodes) {
    const depth = resolveC4NodeDepth(node, byId, depths);
    if (depth > maxLevel) maxLevel = depth as 1 | 2 | 3 | 4;
    if (node.description.trim().length > 0) describedNodes++;
    if (depth === 2 || depth === 3) {
      techEligibleNodes++;
      if (node.technology.trim().length > 0) techFilledNodes++;
    }
  }

  const nodes = model.nodes.length;
  return {
    nodes,
    relationships: model.relationships.length,
    maxLevel,
    describedNodes,
    completenessPercent: nodes ? Math.round((describedNodes / nodes) * 100) : null,
    techEligibleNodes,
    techFilledNodes,
  };
}

// Include past editors so a name has the same label on the dashboard and in both comparisons.
export function editorLabels(sessions: DesignSession[], members: DesignEditor[] = []) {
  const labels = new Map<string, string>();
  for (const { editor } of sessions) {
    if (editor) labels.set(editor.id, editor.name);
  }
  for (const member of members) labels.set(member.id, member.name);
  const byName = new Map<string, string[]>();
  for (const [id, name] of labels) {
    const ids = byName.get(name) ?? [];
    ids.push(id);
    byName.set(name, ids);
  }
  for (const [name, ids] of byName) {
    if (ids.length === 1) continue;
    const uniquePrefixes = new Set(ids.map((id) => id.slice(0, 8))).size === ids.length;
    for (const id of ids) labels.set(id, `${name} · ${uniquePrefixes ? id.slice(0, 8) : id}`);
  }
  return labels;
}

export function analyzeMemberContributions(
  sessions: DesignSession[],
  members: DesignEditor[],
  document: "readme" | "diagram",
) {
  const createRow = (editor: DesignEditor | null, former: boolean) => ({
    editor,
    former,
    edits: 0,
    sessions: 0,
  });
  const rows = new Map<string | null, ReturnType<typeof createRow>>();
  for (const member of members) rows.set(member.id, createRow(member, false));
  let total = 0;
  for (const session of sessions) {
    const edits = session[document]?.count;
    if (!edits) continue;
    const editor = session.editor ?? null;
    const key = editor?.id ?? null;
    const row = rows.get(key) ?? createRow(editor, editor !== null);
    row.edits += edits;
    row.sessions++;
    rows.set(key, row);
    total += edits;
  }
  return {
    total,
    rows: [...rows.values()]
      .sort((a, b) => Number(!a.editor) - Number(!b.editor) || b.edits - a.edits)
      .map((row) => ({ ...row, percent: total ? (row.edits / total) * 100 : 0 })),
  };
}

export function analyzeCadence(sessions: DesignSession[], dueDate?: string): CadenceMetrics {
  if (!sessions.length) {
    return {
      totalSessions: 0,
      totalEdits: 0,
      activeDays: 0,
      firstAt: null,
      lastAt: null,
      lateSessions: 0,
    };
  }
  const days = new Set<string>();
  let firstAt = sessions[0].startedAt;
  let lastAt = sessions[0].endedAt;
  let lateSessions = 0;
  let totalEdits = 0;

  for (const session of sessions) {
    if (session.startedAt < firstAt) firstAt = session.startedAt;
    if (session.endedAt > lastAt) lastAt = session.endedAt;
    days.add(formatTaipeiDateTime(session.startedAt).slice(0, 10));
    days.add(formatTaipeiDateTime(session.endedAt).slice(0, 10));
    if (dueDate && isWorkspaceLate(dueDate, session.endedAt)) lateSessions++;
    totalEdits += (session.readme?.count ?? 0) + (session.diagram?.count ?? 0) || 1;
  }

  return {
    totalSessions: sessions.length,
    totalEdits,
    activeDays: days.size,
    firstAt,
    lastAt,
    lateSessions,
  };
}

const DAY_MS = 86_400_000;

function toTaipeiDayIndex(timestamp: number): number {
  return Math.floor((timestamp + TAIPEI_OFFSET_MS) / DAY_MS);
}

function dayOfWeekFromIndex(dayIndex: number): number {
  // 1970-01-01 (index 0) was Thursday (4); normalize to 0 (Sun) .. 6 (Sat)
  return ((dayIndex % 7) + 11) % 7;
}

function formatDayIndex(dayIndex: number): string {
  return new Date(dayIndex * DAY_MS).toISOString().slice(0, 10);
}

function levelForEdits(edits: number, effectiveMax: number): ContributionLevel {
  if (edits <= 0) return 0;
  const ratio = edits / effectiveMax;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function buildContributionGraph(
  sessions: DesignSession[],
  dueDate?: string,
  options?: { minWeeks?: number; maxWeeks?: number },
): ContributionGraphData {
  const minWeeks = options?.minWeeks ?? 20;
  const maxWeeks = options?.maxWeeks ?? 52;

  interface DayBucket {
    edits: number;
    readme: boolean;
    diagram: boolean;
    late: boolean;
  }

  const buckets = new Map<number, DayBucket>();
  const ensureBucket = (dayIdx: number): DayBucket => {
    let bucket = buckets.get(dayIdx);
    if (!bucket) {
      bucket = { edits: 0, readme: false, diagram: false, late: false };
      buckets.set(dayIdx, bucket);
    }
    return bucket;
  };

  const addDocActivity = (
    startTs: number,
    endTs: number,
    count: number,
    kind: "readme" | "diagram" | "generic",
  ) => {
    const dStart = toTaipeiDayIndex(startTs);
    const dEnd = toTaipeiDayIndex(endTs);
    const lateEnd = Boolean(dueDate && isWorkspaceLate(dueDate, endTs));
    const lateStart = Boolean(dueDate && isWorkspaceLate(dueDate, startTs));
    const mark = (bucket: DayBucket, addCount: number, isLate: boolean) => {
      bucket.edits += addCount;
      if (kind === "readme") bucket.readme = true;
      if (kind === "diagram") bucket.diagram = true;
      if (isLate) bucket.late = true;
    };
    if (dStart === dEnd || count <= 1) {
      mark(ensureBucket(dEnd), count, lateEnd);
    } else {
      const startPart = Math.ceil(count / 2);
      const endPart = Math.floor(count / 2);
      mark(ensureBucket(dStart), startPart, lateStart);
      mark(ensureBucket(dEnd), endPart, lateEnd);
    }
  };

  for (const session of sessions) {
    if (session.readme || session.diagram) {
      if (session.readme) {
        addDocActivity(
          session.readme.startedAt,
          session.readme.endedAt,
          session.readme.count,
          "readme",
        );
      }
      if (session.diagram) {
        addDocActivity(
          session.diagram.startedAt,
          session.diagram.endedAt,
          session.diagram.count,
          "diagram",
        );
      }
    } else {
      addDocActivity(session.startedAt, session.endedAt, 1, "generic");
    }
  }

  const dueTimestamp = dueDate ? parseProjectDueDate(dueDate) : null;
  const dueDayIdx = dueTimestamp !== null ? toTaipeiDayIndex(dueTimestamp) : null;
  const deadlineDate = dueDayIdx !== null ? formatDayIndex(dueDayIdx) : null;

  let startAnchor: number;
  let endAnchor: number;
  if (buckets.size > 0) {
    const keys = [...buckets.keys()];
    const firstDayIdx = Math.min(...keys);
    const lastDayIdx = Math.max(...keys);
    endAnchor =
      dueDayIdx !== null && dueDayIdx > lastDayIdx && dueDayIdx - lastDayIdx <= 21
        ? dueDayIdx
        : lastDayIdx;
    startAnchor =
      dueDayIdx !== null && dueDayIdx < firstDayIdx && firstDayIdx - dueDayIdx <= 21
        ? dueDayIdx
        : firstDayIdx;
  } else {
    endAnchor = toTaipeiDayIndex(dueTimestamp ?? 0);
    startAnchor = endAnchor;
  }

  const gridEnd = endAnchor + (6 - dayOfWeekFromIndex(endAnchor));
  const minStart = gridEnd - (minWeeks * 7 - 1);
  let rawStart = Math.min(startAnchor, minStart);
  const maxStart = gridEnd - (maxWeeks * 7 - 1);
  if (rawStart < maxStart) rawStart = maxStart;
  const gridStart = rawStart - dayOfWeekFromIndex(rawStart);

  let maxDailyEdits = 0;
  for (let dayIdx = gridStart; dayIdx <= gridEnd; dayIdx++) {
    const bucket = buckets.get(dayIdx);
    if (bucket && bucket.edits > maxDailyEdits) maxDailyEdits = bucket.edits;
  }

  const effectiveMax = Math.max(4, maxDailyEdits);
  const weeks: ContributionDay[][] = [];
  const months: ContributionMonthLabel[] = [];

  for (let dayIdx = gridStart; dayIdx <= gridEnd; dayIdx += 7) {
    const weekIndex = weeks.length;
    const week: ContributionDay[] = [];
    for (let offset = 0; offset < 7; offset++) {
      const currentIdx = dayIdx + offset;
      const bucket = buckets.get(currentIdx);
      const edits = bucket?.edits ?? 0;
      week.push({
        date: formatDayIndex(currentIdx),
        edits,
        readme: bucket?.readme ?? false,
        diagram: bucket?.diagram ?? false,
        late: bucket?.late ?? false,
        isDeadline: dueDayIdx !== null && currentIdx === dueDayIdx,
        level: levelForEdits(edits, effectiveMax),
      });
    }
    weeks.push(week);

    const monthStartDay = week.find((day) => day.date.endsWith("-01"));
    const labelSource = monthStartDay ?? (weekIndex === 0 ? week[0] : undefined);
    if (labelSource) {
      const month = Number(labelSource.date.slice(5, 7));
      const prev = months.at(-1);
      if (!prev) {
        months.push({ weekIndex, month });
      } else if (prev.weekIndex === 0 && weekIndex === 1) {
        months[months.length - 1] = { weekIndex, month };
      } else if (weekIndex - prev.weekIndex >= 2) {
        months.push({ weekIndex, month });
      }
    }
  }

  return {
    weeks,
    months,
    deadlineDate,
  };
}
