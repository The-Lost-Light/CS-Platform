import { BOUNDARY_ID, c4NodeBounds, type C4Node, type C4Relationship } from "@modules/c4-model";

import type { CanvasNode } from "./flowTypes";
import { C4_CHANGE_SYMBOLS, type C4Highlights } from "./types";

const colors = {
  added: "var(--success)",
  removed: "var(--danger)",
  modified: "var(--warning)",
};

interface FlowView {
  visible: C4Node[];
  scope?: C4Node;
  boundary: NonNullable<C4Node["boundary"]>;
  relationships: C4Relationship[];
  selectedId: string;
  edgeId: string;
  expandableIds: Set<string | null>;
  showTechnology: boolean;
  highlights?: C4Highlights;
}
export function buildFlowElements({
  visible,
  scope,
  boundary,
  relationships,
  selectedId,
  edgeId,
  expandableIds,
  showTechnology,
  highlights,
}: FlowView) {
  const visibleIds = new Set(visible.map((node) => node.id));
  const flowNodes: CanvasNode[] = visible.map((node) => {
    const { x, y, width, height } = c4NodeBounds(node);
    const badge = highlights?.nodeBadges?.get(node.id);
    return {
      id: node.id,
      type: "c4",
      position: { x, y },
      zIndex: 1,
      selectable: false,
      selected: node.id === selectedId,
      style: { width, height },
      data: {
        title: node.label,
        description: node.description,
        technology: showTechnology ? node.technology : "",
        expandable: expandableIds.has(node.id),
        change: highlights?.nodes.get(node.id)?.kind,
        childChanges: highlights?.subtrees?.get(node.id),
        stageBadge: badge?.label,
        activeStage: badge?.active,
        ghost: highlights?.ghostNodeIds?.has(node.id),
      },
    };
  });

  if (scope)
    flowNodes.unshift({
      id: BOUNDARY_ID,
      type: "boundary",
      position: { x: boundary.x, y: boundary.y },
      style: { width: boundary.width, height: boundary.height },
      data: { title: scope.label },
      selectable: false,
      deletable: false,
      connectable: false,
      dragHandle: ".c4-boundary-drag",
      zIndex: -1,
    });

  const visibleRelationships = relationships.filter(
    (edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target),
  );
  const flowEdges = visibleRelationships.map((edge) => {
    const change = highlights?.relationships.get(edge.id)?.kind;
    const isGhost = Boolean(highlights?.ghostEdgeIds?.has(edge.id));
    const isActive = Boolean(highlights?.activeEdgeIds?.has(edge.id));
    const stroke = change
      ? colors[change]
      : isGhost
        ? "var(--outline)"
        : edge.id === edgeId
          ? "var(--c4-edge-selected)"
          : isActive
            ? "var(--primary)"
            : "var(--c4-edge)";
    return {
      ...edge,
      type: "smoothstep",
      label: change ? `${C4_CHANGE_SYMBOLS[change]} ${edge.label}` : edge.label,
      selectable: false,
      selected: edge.id === edgeId,
      markerEnd: {
        type: "arrowclosed" as const,
        width: 20,
        height: 20,
        color: stroke,
      },
      style: {
        strokeWidth: change ? 4 : isActive ? 3.5 : 2,
        strokeDasharray: change === "removed" ? "8 4" : isGhost ? "6 4" : undefined,
        opacity: isGhost ? 0.45 : undefined,
        stroke,
      },
      labelStyle: { fontSize: 11, fontWeight: 600, fill: "var(--on-surface)" },
      labelBgStyle: { fill: "var(--c4-edge-label-bg)", fillOpacity: 0.95 },
      labelBgPadding: [8, 4] as [number, number],
      labelBgBorderRadius: 8,
    };
  });

  return { flowNodes, flowEdges, visibleRelationships };
}
