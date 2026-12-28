import type { C4Change, C4Highlights, C4NodeStageBadge, SubtreeChanges } from "@modules/c4-editor";
import { C4_MAX_LEVELS, type C4File, type C4Node, type C4Relationship } from "@modules/c4-model";
import type { RawArchitectureGraph, RawArchitectureStatus } from "@shared/analysisApi";

const CARD_WIDTH = 280;
const CARD_HEIGHT = 220;
const GAP_X = 60;
const GAP_Y = 60;

interface EvolutionNode {
  node: C4Node;
  status: RawArchitectureStatus;
  stage: number | null;
  needsLayout: boolean;
}

interface EvolutionRelationship {
  relationship: C4Relationship;
  status: RawArchitectureStatus;
  stage: number | null;
}

export interface EvolutionArchitecture {
  nodes: EvolutionNode[];
  relationships: EvolutionRelationship[];
  stageCount: number;
  hasBaseline: boolean;
}

export interface EvolutionStageProjection {
  model: C4File;
  highlights: C4Highlights;
  stats: {
    matched: number;
    added: number;
    modified: number;
    unimplemented: number;
    activeInStage: number;
  };
}

function clampStage(stage: number | null, stageCount: number): number | null {
  if (stage === null) return null;
  return Math.max(1, Math.min(stageCount, stage));
}

function normalizeParentLabelKey(parentId: string | null, label: string): string {
  return `${parentId ?? ""}::${label.trim().toLowerCase()}`;
}

export function buildEvolutionArchitecture(
  baselineModel: C4File,
  graph: RawArchitectureGraph,
  stageCount: number,
  restoreText: (text: string) => string = (text) => text,
): EvolutionArchitecture {
  const safeStageCount = Math.max(1, stageCount);
  const baselineById = new Map<string, C4Node>();
  const baselineByParentLabel = new Map<string, C4Node>();
  for (const node of baselineModel.nodes) {
    baselineById.set(node.id, node);
    const key = normalizeParentLabelKey(node.parentId, node.label);
    if (!baselineByParentLabel.has(key)) baselineByParentLabel.set(key, node);
  }

  const claimedBaselineIds = new Set<string>();
  const canonicalIdMap = new Map<string, string>();
  const mergedNodes: Array<EvolutionNode & { rawParentId: string | null }> = [];
  const mergedById = new Map<string, EvolutionNode & { rawParentId: string | null }>();

  for (const raw of graph.nodes) {
    let base = baselineById.get(raw.id);
    if (base && claimedBaselineIds.has(base.id)) base = undefined;
    if (!base && raw.status !== "added") {
      const fallback = baselineByParentLabel.get(
        normalizeParentLabelKey(raw.parentId, restoreText(raw.label)),
      );
      if (fallback && !claimedBaselineIds.has(fallback.id)) base = fallback;
    }

    if (base) {
      claimedBaselineIds.add(base.id);
      canonicalIdMap.set(raw.id, base.id);
      const status: RawArchitectureStatus = raw.status;
      const stage =
        status === "unimplemented" ? null : (clampStage(raw.stage, safeStageCount) ?? 1);
      const entry: EvolutionNode & { rawParentId: string | null } = {
        node: {
          ...base,
          label: restoreText(raw.label) || base.label,
          technology: restoreText(raw.technology),
          description: restoreText(raw.description),
        },
        status,
        stage,
        needsLayout: false,
        rawParentId: raw.parentId,
      };
      mergedNodes.push(entry);
      mergedById.set(base.id, entry);
      continue;
    }

    if (raw.status === "unimplemented") continue;
    if (mergedById.has(raw.id)) continue;
    canonicalIdMap.set(raw.id, raw.id);
    const entry: EvolutionNode & { rawParentId: string | null } = {
      node: {
        id: raw.id,
        parentId: raw.parentId,
        kind: raw.kind,
        category: raw.kind,
        label: restoreText(raw.label),
        technology: restoreText(raw.technology),
        description: restoreText(raw.description),
        x: 0,
        y: 0,
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
      },
      status: "added",
      stage: clampStage(raw.stage, safeStageCount) ?? 1,
      needsLayout: true,
      rawParentId: raw.parentId,
    };
    mergedNodes.push(entry);
    mergedById.set(raw.id, entry);
  }

  for (const base of baselineModel.nodes) {
    if (claimedBaselineIds.has(base.id)) continue;
    const entry: EvolutionNode & { rawParentId: string | null } = {
      node: { ...base },
      status: "unimplemented",
      stage: null,
      needsLayout: false,
      rawParentId: base.parentId,
    };
    mergedNodes.push(entry);
    mergedById.set(base.id, entry);
  }

  // Remap parentId references through canonical IDs before checking hierarchy constraints.
  for (const entry of mergedNodes) {
    const mappedParent = entry.rawParentId
      ? (canonicalIdMap.get(entry.rawParentId) ?? entry.rawParentId)
      : null;
    const nextParentId =
      mappedParent && mappedParent !== entry.node.id && mergedById.has(mappedParent)
        ? mappedParent
        : null;
    if (nextParentId !== entry.node.parentId) {
      entry.node.parentId = nextParentId;
      entry.needsLayout = true;
    }
  }

  // Repair invalid parent chains (cycles, code parents, or depth > C4_MAX_LEVELS).
  for (const entry of mergedNodes) {
    const chain: string[] = [];
    const seen = new Set<string>([entry.node.id]);
    let currentParentId = entry.node.parentId;
    while (currentParentId && !seen.has(currentParentId)) {
      const parent = mergedById.get(currentParentId);
      if (!parent) break;
      seen.add(currentParentId);
      chain.unshift(currentParentId);
      currentParentId = parent.node.parentId;
    }
    const maxAncestors = C4_MAX_LEVELS - 1;
    let validParentId: string | null = null;
    for (let i = Math.min(chain.length - 1, maxAncestors - 1); i >= 0; i--) {
      const candidate = mergedById.get(chain[i]);
      if (candidate && candidate.node.kind !== "code") {
        validParentId = candidate.node.id;
        break;
      }
    }
    if (validParentId !== entry.node.parentId) {
      entry.node.parentId = validParentId;
      entry.needsLayout = true;
    }
  }

  // Propagate active stage upward so parent scopes exist whenever any descendant is active.
  for (const entry of mergedNodes) {
    if (entry.stage === null) continue;
    let currentParentId = entry.node.parentId;
    const seen = new Set<string>();
    while (currentParentId && !seen.has(currentParentId)) {
      seen.add(currentParentId);
      const parent = mergedById.get(currentParentId);
      if (!parent) break;
      if (parent.stage === null || parent.stage > entry.stage) {
        parent.stage = entry.stage;
        if (parent.status === "unimplemented") parent.status = "matched";
      }
      currentParentId = parent.node.parentId;
    }
  }

  // Auto-layout nodes needing positions inside each scope without overlapping fixed siblings.
  const byScope = new Map<string, EvolutionNode[]>();
  for (const entry of mergedNodes) {
    const key = entry.node.parentId ?? "";
    const list = byScope.get(key) ?? [];
    list.push(entry);
    byScope.set(key, list);
  }
  for (const [scopeKey, entries] of byScope) {
    const fixed = entries.filter((entry) => !entry.needsLayout);
    const unplaced = entries.filter((entry) => entry.needsLayout);
    if (unplaced.length > 0) {
      unplaced.sort(
        (a, b) =>
          Number(a.node.kind !== "person") - Number(b.node.kind !== "person") ||
          (a.stage ?? 99) - (b.stage ?? 99),
      );
      const cols = fixed.length
        ? 3
        : Math.min(3, Math.max(1, Math.ceil(Math.sqrt(unplaced.length))));
      const startX = fixed.length ? Math.min(...fixed.map((item) => item.node.x)) : 0;
      const startY = fixed.length
        ? Math.max(...fixed.map((item) => item.node.y + (item.node.height ?? 230))) + GAP_Y
        : 0;
      unplaced.forEach((item, index) => {
        item.node.x = startX + (index % cols) * (CARD_WIDTH + GAP_X);
        item.node.y = startY + Math.floor(index / cols) * (CARD_HEIGHT + GAP_Y);
        item.node.width = CARD_WIDTH;
        item.node.height = CARD_HEIGHT;
      });
    }
    if (scopeKey) {
      const parent = mergedById.get(scopeKey);
      if (parent?.node.boundary) {
        const b = parent.node.boundary;
        const minX = Math.min(...entries.map((item) => item.node.x));
        const minY = Math.min(...entries.map((item) => item.node.y));
        const maxX = Math.max(...entries.map((item) => item.node.x + (item.node.width ?? 280)));
        const maxY = Math.max(...entries.map((item) => item.node.y + (item.node.height ?? 230)));
        const left = Math.min(b.x, minX - 40);
        const top = Math.min(b.y, minY - 70);
        const right = Math.max(b.x + b.width, maxX + 40);
        const bottom = Math.max(b.y + b.height, maxY + 40);
        parent.node.boundary = { x: left, y: top, width: right - left, height: bottom - top };
      }
    }
  }

  const baselineRelByPair = new Map<string, C4Relationship>();
  for (const rel of baselineModel.relationships) {
    const key = `${rel.source}->${rel.target}`;
    if (!baselineRelByPair.has(key)) baselineRelByPair.set(key, rel);
  }
  const seenPairs = new Set<string>();
  const mergedRelationships: EvolutionRelationship[] = [];

  for (const raw of graph.relationships) {
    const source = canonicalIdMap.get(raw.source) ?? raw.source;
    const target = canonicalIdMap.get(raw.target) ?? raw.target;
    if (source === target) continue;
    const sourceEntry = mergedById.get(source);
    const targetEntry = mergedById.get(target);
    if (!sourceEntry || !targetEntry) continue;
    const pairKey = `${source}->${target}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);

    const baseRel = baselineRelByPair.get(pairKey);
    const status: RawArchitectureStatus = baseRel
      ? raw.status
      : raw.status === "unimplemented"
        ? "unimplemented"
        : "added";
    if (!baseRel && status === "unimplemented") continue;

    let stage: number | null =
      status === "unimplemented" ? null : (clampStage(raw.stage, safeStageCount) ?? 1);
    if (stage !== null) {
      if (sourceEntry.stage === null || targetEntry.stage === null) {
        stage = null;
      } else {
        stage = Math.max(stage, sourceEntry.stage, targetEntry.stage);
      }
    }
    const finalStatus: RawArchitectureStatus = stage === null && baseRel ? "unimplemented" : status;
    mergedRelationships.push({
      relationship: {
        id: baseRel?.id ?? `evo-${source}-${target}`,
        source,
        target,
        label: restoreText(raw.label) || baseRel?.label || "",
        technology: restoreText(raw.technology),
      },
      status: finalStatus,
      stage,
    });
  }

  for (const baseRel of baselineModel.relationships) {
    const pairKey = `${baseRel.source}->${baseRel.target}`;
    if (seenPairs.has(pairKey)) continue;
    if (!mergedById.has(baseRel.source) || !mergedById.has(baseRel.target)) continue;
    seenPairs.add(pairKey);
    mergedRelationships.push({
      relationship: { ...baseRel },
      status: "unimplemented",
      stage: null,
    });
  }

  return {
    nodes: mergedNodes.map(({ node, status, stage, needsLayout }) => ({
      node,
      status,
      stage,
      needsLayout,
    })),
    relationships: mergedRelationships,
    stageCount: safeStageCount,
    hasBaseline: baselineModel.nodes.length > 0,
  };
}

function creditAncestors(
  byId: Map<string, C4Node>,
  subtrees: Map<string, SubtreeChanges>,
  startParentId: string | null | undefined,
  kind: C4Change,
) {
  let currentId = startParentId;
  const seen = new Set<string>();
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const parent = byId.get(currentId);
    if (!parent) break;
    const entry = subtrees.get(parent.id) ?? { added: 0, modified: 0, removed: 0 };
    entry[kind]++;
    subtrees.set(parent.id, entry);
    currentId = parent.parentId;
  }
}

export function projectEvolutionStage(
  evolution: EvolutionArchitecture,
  selectedStage: number,
  options: {
    showBaseline: boolean;
    formatStageBadge: (stage: number) => string;
    pendingLabel: string;
  },
): EvolutionStageProjection {
  const stage = Math.max(1, Math.min(evolution.stageCount, selectedStage));
  const isFinalStage = stage === evolution.stageCount;
  const nodes: C4Node[] = [];
  const nodeHighlights = new Map<string, { kind: C4Change }>();
  const nodeBadges = new Map<string, C4NodeStageBadge>();
  const ghostNodeIds = new Set<string>();
  const visibleNodeIds = new Set<string>();
  const stats = {
    matched: 0,
    added: 0,
    modified: 0,
    unimplemented: 0,
    activeInStage: 0,
  };

  for (const item of evolution.nodes) {
    const active = item.stage !== null && item.stage <= stage;
    if (active) {
      nodes.push(item.node);
      visibleNodeIds.add(item.node.id);
      if (item.status === "added") {
        nodeHighlights.set(item.node.id, { kind: "added" });
        stats.added++;
      } else if (item.status === "modified") {
        nodeHighlights.set(item.node.id, { kind: "modified" });
        stats.modified++;
      } else {
        stats.matched++;
      }
      if (item.stage === stage) stats.activeInStage++;
      nodeBadges.set(item.node.id, {
        label: options.formatStageBadge(item.stage!),
        active: item.stage === stage,
      });
      continue;
    }

    if (item.status === "unimplemented") stats.unimplemented++;
    if (!options.showBaseline || item.status === "added") continue;
    nodes.push(item.node);
    visibleNodeIds.add(item.node.id);
    if (isFinalStage && item.status === "unimplemented") {
      nodeHighlights.set(item.node.id, { kind: "removed" });
    } else {
      ghostNodeIds.add(item.node.id);
      nodeBadges.set(item.node.id, {
        label: options.pendingLabel,
        active: false,
      });
    }
  }

  const relationships: C4Relationship[] = [];
  const relHighlights = new Map<string, { kind: C4Change }>();
  const activeEdgeIds = new Set<string>();
  const ghostEdgeIds = new Set<string>();

  for (const item of evolution.relationships) {
    if (
      !visibleNodeIds.has(item.relationship.source) ||
      !visibleNodeIds.has(item.relationship.target)
    ) {
      continue;
    }
    const active = item.stage !== null && item.stage <= stage;
    if (active) {
      relationships.push(item.relationship);
      if (item.status === "added") relHighlights.set(item.relationship.id, { kind: "added" });
      else if (item.status === "modified")
        relHighlights.set(item.relationship.id, { kind: "modified" });
      if (item.stage === stage) activeEdgeIds.add(item.relationship.id);
      continue;
    }
    if (!options.showBaseline || item.status === "added") continue;
    relationships.push(item.relationship);
    if (isFinalStage && item.status === "unimplemented") {
      relHighlights.set(item.relationship.id, { kind: "removed" });
    } else {
      ghostEdgeIds.add(item.relationship.id);
    }
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const subtrees = new Map<string, SubtreeChanges>();
  for (const [id, change] of nodeHighlights) {
    const node = byId.get(id);
    if (node?.parentId) creditAncestors(byId, subtrees, node.parentId, change.kind);
  }
  const relById = new Map(relationships.map((rel) => [rel.id, rel]));
  for (const [id, change] of relHighlights) {
    const rel = relById.get(id);
    if (!rel) continue;
    const srcParent = byId.get(rel.source)?.parentId;
    const dstParent = byId.get(rel.target)?.parentId;
    if (srcParent && srcParent === dstParent) {
      creditAncestors(byId, subtrees, srcParent, change.kind);
    }
  }

  return {
    model: { format: "cap-c4", version: 1, nodes, relationships },
    highlights: {
      nodes: nodeHighlights,
      relationships: relHighlights,
      subtrees,
      nodeBadges,
      ghostNodeIds,
      activeEdgeIds,
      ghostEdgeIds,
    },
    stats,
  };
}
