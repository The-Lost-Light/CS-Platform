import {
  c4Drilldown,
  canExploreC4Node,
  createC4NodeInScope,
  C4_MAX_NODES,
  C4_MAX_RELATIONSHIPS,
  toC4NodeMap,
  type C4Node,
  type C4Relationship,
} from "@modules/c4-model";
import { useI18n } from "@modules/i18n";
import type { Connection, NodeChangeset, ReactFlowInstance } from "@xyflow/react";
import { useRef, useState } from "react";

import { applyCanvasLayout, toModelPosition } from "../model/canvasLayout";
import { buildFlowElements } from "../model/flowElements";
import type { CanvasNode } from "../model/flowTypes";
import { removeC4Elements, type C4Graph } from "../model/modelHistory";
import type { C4ArchitectProps } from "../model/types";
import { useNodeDrawing } from "./useNodeDrawing";

export interface C4ContextMenu {
  nodeId?: string;
  edgeId?: string;
  x: number;
  y: number;
}

export function useC4Editor({
  designDoc = "",
  designTab,
  onChangeDesignTab,
  model,
  history,
  dispatchModel,
  importing = false,
  importRevision = 0,
  readOnly = false,
  highlights,
  scopeId: controlledScopeId,
  onNavigate,
}: C4ArchitectProps) {
  const { t } = useI18n();
  const { nodes, relationships } = history?.present ?? model ?? { nodes: [], relationships: [] };
  const editGroup = useRef<symbol | undefined>(undefined);
  function beginEditGroup() {
    editGroup.current = Symbol();
  }
  function edit(apply: (graph: C4Graph) => C4Graph, group?: symbol) {
    if (readOnly || !dispatchModel) return;
    dispatchModel({ type: "edit", apply, group });
  }
  const [readmeMode, setReadmeMode] = useState<"reading" | "source">(
    designDoc || readOnly ? "reading" : "source",
  );
  const emptyView = {
    revision: importRevision,
    scopeId: "",
    selectedId: "",
    edgeId: "",
    contextMenu: null as C4ContextMenu | null,
  };
  const [view, setView] = useState(emptyView);
  const currentView = view.revision === importRevision ? view : emptyView;
  const { selectedId, edgeId, contextMenu } = currentView;
  const scopeId = controlledScopeId !== undefined ? controlledScopeId : currentView.scopeId;
  const updateView = (patch: Partial<Omit<typeof view, "revision">>) => {
    setView((previous) => ({
      ...(previous.revision === importRevision ? previous : emptyView),
      ...patch,
    }));
  };
  const setSelectedId = (next: string) => updateView({ selectedId: next });
  const setEdgeId = (next: string) => updateView({ edgeId: next });
  const setContextMenu = (next: C4ContextMenu | null) => updateView({ contextMenu: next });
  const flowInstance = useRef<ReactFlowInstance<CanvasNode> | null>(null);

  const nodesById = toC4NodeMap(nodes);
  const { scope, path, visible, boundary } = c4Drilldown(nodes, scopeId, nodesById);
  const showTechnology = path.length === 1 || path.length === 2;
  const expandableIds = new Set(nodes.map((node) => node.parentId).filter(Boolean));
  const selected = nodesById.get(selectedId);
  const selectedEdge = relationships.find((edge) => edge.id === edgeId);

  const canCreateNode = !readOnly && nodes.length < C4_MAX_NODES;

  const addNode = (
    position: { x: number; y: number },
    size?: { width: number; height: number },
  ) => {
    if (readOnly || nodes.length >= C4_MAX_NODES) return;
    const node = createC4NodeInScope(
      nodes,
      scope?.id || "",
      crypto.randomUUID(),
      t("c4.newElement"),
      toModelPosition(position, scope),
    );
    if (!node) return;
    edit((graph) => {
      if (graph.nodes.length >= C4_MAX_NODES) return graph;
      // Keep the visible frame in place when drawing a new node outside it.
      const existing =
        scope && !scope.boundary
          ? graph.nodes.map((item) => (item.id === scope.id ? { ...item, boundary } : item))
          : graph.nodes;
      return { ...graph, nodes: [...existing, { ...node, ...size }] };
    });
    onChangeDesignTab?.("diagram");
    updateView({ selectedId: node.id, edgeId: "", contextMenu: null });
  };

  const drawing = useNodeDrawing(flowInstance, addNode);

  const navigate = (id: string) => {
    drawing.cancelDrawing();
    if (id && !canExploreC4Node(nodesById, id)) return;
    updateView({ scopeId: id, selectedId: "", edgeId: "", contextMenu: null });
    onNavigate?.(id);
  };
  function stepHistory(type: "undo" | "redo") {
    if (!history || !dispatchModel || importing || readOnly) return;
    const target = (type === "undo" ? history.past : history.future).at(-1);
    if (!target) return;
    drawing.cancelDrawing();
    const patch: Partial<Omit<typeof view, "revision">> = {
      contextMenu: null,
    };
    const targetById = toC4NodeMap(target.nodes);
    if (scopeId && !canExploreC4Node(targetById, scopeId)) {
      patch.scopeId = path.findLast((node) => canExploreC4Node(targetById, node.id))?.id ?? "";
    }
    if (!targetById.has(selectedId)) patch.selectedId = "";
    if (!target.relationships.some((edge) => edge.id === edgeId)) patch.edgeId = "";
    updateView(patch);
    dispatchModel({ type });
  }
  const update = (patch: Partial<Pick<C4Node, "label" | "technology" | "description">>) => {
    edit(
      (graph) => ({
        ...graph,
        nodes: graph.nodes.map((node) => (node.id === selectedId ? { ...node, ...patch } : node)),
      }),
      editGroup.current,
    );
  };
  const remove = (nodeIds: string[], edgeIds: string[] = []) => {
    if (readOnly) return;
    updateView({ selectedId: "", edgeId: "", contextMenu: null });
    edit((graph) => removeC4Elements(graph, nodeIds, edgeIds));
  };

  function select(id: string) {
    drawing.cancelDrawing();
    updateView({ selectedId: id, edgeId: "", contextMenu: null });
  }
  function selectEdge(id: string) {
    drawing.cancelDrawing();
    updateView({ edgeId: id, selectedId: "", contextMenu: null });
  }
  function updateLayout(changes: NodeChangeset<CanvasNode>) {
    if (readOnly) return;
    const resizing = changes.getByType("dimensions").some((change) => change.resizing);
    edit(
      (graph) => ({
        ...graph,
        nodes: applyCanvasLayout(graph.nodes, changes, scope, boundary),
      }),
      resizing ? editGroup.current : undefined,
    );
  }
  function updateEdge(patch: Partial<Pick<C4Relationship, "label" | "technology">>) {
    edit(
      (graph) => ({
        ...graph,
        relationships: graph.relationships.map((edge) =>
          edge.id === edgeId ? { ...edge, ...patch } : edge,
        ),
      }),
      editGroup.current,
    );
  }
  function canConnect({ source, target }: Pick<Connection, "source" | "target">) {
    if (readOnly || relationships.length >= C4_MAX_RELATIONSHIPS) return false;
    return (
      source !== target &&
      !relationships.some((edge) => edge.source === source && edge.target === target)
    );
  }
  function connect({ source, target }: Connection) {
    if (readOnly || relationships.length >= C4_MAX_RELATIONSHIPS) return;
    const edge = { id: crypto.randomUUID(), source, target, label: t("c4.uses"), technology: "" };
    edit((graph) =>
      graph.relationships.length >= C4_MAX_RELATIONSHIPS
        ? graph
        : { ...graph, relationships: [...graph.relationships, edge] },
    );
    updateView({ selectedId: "", edgeId: edge.id, contextMenu: null });
  }
  const { flowNodes, flowEdges, visibleRelationships } = buildFlowElements({
    visible,
    scope,
    boundary,
    relationships,
    selectedId: readOnly ? "" : selectedId,
    edgeId,
    expandableIds,
    showTechnology,
    highlights,
  });
  return {
    readOnly,
    canCreateNode,
    selectedSourceLabel: selectedEdge && nodesById.get(selectedEdge.source)?.label,
    selectedTargetLabel: selectedEdge && nodesById.get(selectedEdge.target)?.label,
    updateEdge,
    beginEditGroup,
    canUndo: !readOnly && !importing && Boolean(history?.past.length),
    canRedo: !readOnly && !importing && Boolean(history?.future.length),
    stepHistory,
    canConnect,
    connect,
    updateLayout,
    select,
    selectEdge,
    t,
    designTab,
    readmeMode,
    setReadmeMode,
    setSelectedId,
    setEdgeId,
    contextMenu,
    setContextMenu,
    drawing,
    flowInstance,
    importRevision,
    scope,
    path,
    visible,
    showTechnology,
    visibleRelationships,
    selected,
    selectedEdge,
    flowNodes,
    flowEdges,
    navigate,
    addNode,
    update,
    remove,
  };
}

export type C4Editor = ReturnType<typeof useC4Editor>;
