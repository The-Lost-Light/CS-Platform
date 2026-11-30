import type { C4Change, SubtreeChanges } from "@modules/c4-editor";
import type { C4File, C4Node, C4Relationship } from "@modules/c4-model";

// The boundary is layout for the diagram inside a node. Editing children can materialize it.
type Field = Exclude<keyof (C4Node & C4Relationship), "id" | "boundary">;
const SEMANTIC_NODE_FIELDS = [
  "label",
  "kind",
  "category",
  "description",
  "technology",
  "parentId",
] as const satisfies readonly Field[];
const LAYOUT_NODE_FIELDS = ["x", "y", "width", "height"] as const satisfies readonly Field[];

interface FieldChange {
  field: Field;
  before: string;
  after: string;
}
interface ElementChange {
  kind: C4Change;
  fields: FieldChange[];
}
export interface ModelChanges {
  nodes: Map<string, ElementChange>;
  relationships: Map<string, ElementChange>;
  subtrees: Map<string, SubtreeChanges>;
}

type ModelElement = { id: string } & Partial<C4Node & C4Relationship>;
function compareElements(before: ModelElement[], after: ModelElement[], fields: readonly Field[]) {
  const left = new Map<string, ElementChange>();
  const right = new Map<string, ElementChange>();
  const remaining = new Map(after.map((item) => [item.id, item]));
  for (const item of before) {
    const next = remaining.get(item.id);
    if (!next) {
      left.set(item.id, { kind: "removed", fields: [] });
      continue;
    }
    remaining.delete(item.id);
    const changed = fields.filter((field) => item[field] !== next[field]);
    if (changed.length) {
      const changeFields = changed.map((field) => ({
        field,
        before: String(item[field] ?? ""),
        after: String(next[field] ?? ""),
      }));
      left.set(item.id, { kind: "modified", fields: changeFields });
      right.set(item.id, { kind: "modified", fields: changeFields });
    }
  }
  for (const id of remaining.keys()) right.set(id, { kind: "added", fields: [] });
  return { left, right };
}

function collectSubtrees(
  model: C4File,
  changes: Pick<ModelChanges, "nodes" | "relationships">,
): Map<string, SubtreeChanges> {
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  const subtrees = new Map<string, SubtreeChanges>();
  function creditAncestors(startParentId: string | null | undefined, kind: C4Change) {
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
  for (const [id, change] of changes.nodes) {
    const node = byId.get(id);
    if (node?.parentId) creditAncestors(node.parentId, change.kind);
  }
  const edgeById = new Map(model.relationships.map((edge) => [edge.id, edge]));
  for (const [id, change] of changes.relationships) {
    const edge = edgeById.get(id);
    if (!edge) continue;
    const sourceParent = byId.get(edge.source)?.parentId;
    const targetParent = byId.get(edge.target)?.parentId;
    if (sourceParent && sourceParent === targetParent) {
      creditAncestors(sourceParent, change.kind);
    }
  }
  return subtrees;
}

export function compareC4(before: C4File, after: C4File, options?: { includeLayout?: boolean }) {
  const includeLayout = options?.includeLayout ?? false;
  const nodeFields: readonly Field[] = includeLayout
    ? [...SEMANTIC_NODE_FIELDS, ...LAYOUT_NODE_FIELDS]
    : SEMANTIC_NODE_FIELDS;
  const nodes = compareElements(before.nodes, after.nodes, nodeFields);
  const edges = compareElements(before.relationships, after.relationships, [
    "source",
    "target",
    "label",
    "technology",
  ]);
  const hasSemanticChanges =
    nodes.left.size > 0 || nodes.right.size > 0 || edges.left.size > 0 || edges.right.size > 0;
  let hasLayoutChanges = false;
  if (!includeLayout) {
    const afterById = new Map(after.nodes.map((node) => [node.id, node]));
    for (const item of before.nodes) {
      const next = afterById.get(item.id);
      if (next && LAYOUT_NODE_FIELDS.some((field) => item[field] !== next[field])) {
        hasLayoutChanges = true;
        break;
      }
    }
  }
  const leftChanges = { nodes: nodes.left, relationships: edges.left };
  const rightChanges = { nodes: nodes.right, relationships: edges.right };
  return {
    left: { ...leftChanges, subtrees: collectSubtrees(before, leftChanges) },
    right: { ...rightChanges, subtrees: collectSubtrees(after, rightChanges) },
    identical: !hasSemanticChanges && !hasLayoutChanges,
    layoutOnly: !includeLayout && !hasSemanticChanges && hasLayoutChanges,
  };
}
