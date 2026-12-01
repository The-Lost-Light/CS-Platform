export const C4_KINDS = ["person", "system", "container", "component", "code"] as const;
export type C4Kind = (typeof C4_KINDS)[number];
export interface C4Node {
  id: string;
  label: string;
  kind: C4Kind;
  category: string;
  description: string;
  technology: string;
  parentId: string | null;
  x: number;
  y: number;
  width?: number;
  height?: number;
  boundary?: { x: number; y: number; width: number; height: number };
}
export interface C4Relationship {
  id: string;
  source: string;
  target: string;
  label: string;
  technology: string;
}
export const C4_MAX_LEVELS = 4;
export const C4_MAX_NODES = 500;
export const C4_MAX_RELATIONSHIPS = 1_000;
export const C4_NODE_FIELD_LIMITS = {
  id: 128,
  label: 200,
  category: 64,
  description: 2_000,
  technology: 200,
} as const;
export const C4_RELATIONSHIP_FIELD_LIMITS = {
  id: 128,
  label: 200,
  technology: 200,
} as const;
export const BOUNDARY_ID = "__c4_boundary__";
const DEFAULT_NODE_WIDTH = 280;
const DEFAULT_NODE_HEIGHT = 230;

export const SCOPE_OFFSET = { x: 40, y: 70 };

export function c4NodeBounds(node: C4Node) {
  return {
    x: node.x + (node.parentId ? SCOPE_OFFSET.x : 0),
    y: node.y + (node.parentId ? SCOPE_OFFSET.y : 0),
    width: node.width ?? DEFAULT_NODE_WIDTH,
    height: node.height ?? DEFAULT_NODE_HEIGHT,
  };
}

function defaultBoundary(children: C4Node[]) {
  return {
    x: -40,
    y: -70,
    width: Math.max(
      600,
      ...children.map((node) => node.x + (node.width ?? DEFAULT_NODE_WIDTH) + 80),
    ),
    height: Math.max(
      360,
      ...children.map((node) => node.y + (node.height ?? DEFAULT_NODE_HEIGHT) + 110),
    ),
  };
}

export type C4NodeMap = ReadonlyMap<string, C4Node>;

export function toC4NodeMap(nodes: C4Node[] | C4NodeMap): C4NodeMap {
  return Array.isArray(nodes) ? new Map(nodes.map((node) => [node.id, node])) : nodes;
}

export function canExploreC4Node(nodes: C4Node[] | C4NodeMap, id: string): boolean {
  if (!id) return false;
  const byId = toC4NodeMap(nodes);
  let current = byId.get(id);
  for (let depth = 1; current && depth < C4_MAX_LEVELS; depth++) {
    if (current.kind === "code") return false;
    if (current.parentId === null) return true;
    current = byId.get(current.parentId);
  }
  return false;
}

export function createC4NodeInScope(
  nodes: C4Node[],
  scopeId: string,
  id: string,
  label: string,
  position?: { x: number; y: number },
): C4Node | undefined {
  if (nodes.length >= C4_MAX_NODES) return undefined;
  const byId = toC4NodeMap(nodes);
  const scope = scopeId ? byId.get(scopeId) : undefined;
  if (scopeId && !canExploreC4Node(byId, scopeId)) return undefined;
  const children: Record<C4Kind, C4Kind> = {
    person: "component",
    system: "container",
    container: "component",
    component: "code",
    code: "code",
  };
  const kind = scope ? children[scope.kind] : "system";
  if (!kind) return undefined;
  const parentId = scope?.id ?? null;
  let hasSibling = false;
  let maxBottom = 0;
  for (const node of nodes) {
    if ((node.parentId || null) === parentId) {
      const bottom = node.y + (node.height ?? DEFAULT_NODE_HEIGHT);
      maxBottom = hasSibling ? Math.max(maxBottom, bottom) : bottom;
      hasSibling = true;
    }
  }
  // Place below existing siblings, including manually moved nodes, without overlapping them.
  return {
    id,
    label,
    kind,
    category: kind,
    parentId,
    description: "",
    technology: "",
    x: position?.x ?? 0,
    y: position?.y ?? (hasSibling ? maxBottom + 50 : 0),
  };
}

/** Show only elements created at the current level. */
export function c4Drilldown(
  nodes: C4Node[],
  scopeId: string,
  byId: C4NodeMap = toC4NodeMap(nodes),
) {
  const path: C4Node[] = [];
  const seen = new Set<string>();
  let current = scopeId ? byId.get(scopeId) : undefined;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  path.splice(C4_MAX_LEVELS - 1);
  const scope = path.at(-1);
  const visible = nodes.filter((node) => (scope ? node.parentId === scope.id : !node.parentId));
  const boundary = scope?.boundary ?? defaultBoundary(visible);
  return { path, scope, boundary, visible };
}

export function removeC4Nodes(nodes: C4Node[], ids: string[]) {
  const childrenByParent = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    let list = childrenByParent.get(node.parentId);
    if (!list) {
      list = [];
      childrenByParent.set(node.parentId, list);
    }
    list.push(node.id);
  }
  const removed = new Set(ids);
  const queue = [...removed];
  for (let i = 0; i < queue.length; i++) {
    const children = childrenByParent.get(queue[i]);
    if (!children) continue;
    for (const childId of children) {
      if (removed.has(childId)) continue;
      removed.add(childId);
      queue.push(childId);
    }
  }
  return nodes.filter((node) => !removed.has(node.id));
}

/** Partial overlaps count; touching edges alone do not. Used to move nodes together with the boundary. */
export function overlapsC4Boundary(
  node: { x: number; y: number; width: number; height: number },
  boundary: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    node.x < boundary.x + boundary.width &&
    node.x + node.width > boundary.x &&
    node.y < boundary.y + boundary.height &&
    node.y + node.height > boundary.y
  );
}
