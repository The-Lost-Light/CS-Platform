import { useI18n } from "@modules/i18n";
import { cn } from "@shared/ui";
import {
  Handle,
  NodeResizer,
  Position,
  ReactFlow,
  type NodeProps,
  type ReactFlowProps,
} from "@xyflow/react";
import { useEffect, useRef, useState } from "react";

import { prepareC4CanvasChanges } from "../model/canvasChanges";
import {
  C4_MIN_NODE_HEIGHT,
  C4_MIN_NODE_WIDTH,
  type BoundaryNode,
  type CanvasNode,
  type FlowNode,
} from "../model/flowTypes";

function NodeChangeLabel({ kind }: { kind: NonNullable<FlowNode["data"]["change"]> }) {
  const { t } = useI18n();
  return (
    <span className="history-change-badge" data-change={kind}>
      {t(`history.${kind}`)}
    </span>
  );
}

function NodeNestedChanges({ counts }: { counts: NonNullable<FlowNode["data"]["childChanges"]> }) {
  const { t } = useI18n();
  if (!counts.added && !counts.modified && !counts.removed) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1 pt-1.5 border-t border-outline-subtle text-[11px]">
      <span className="text-on-muted font-medium">{t("history.nestedChanges")}</span>
      {counts.added > 0 && (
        <span className="history-nested-pill" data-nested-change="added">
          {`+${counts.added}`}
        </span>
      )}
      {counts.modified > 0 && (
        <span className="history-nested-pill" data-nested-change="modified">
          {`Δ${counts.modified}`}
        </span>
      )}
      {counts.removed > 0 && (
        <span className="history-nested-pill" data-nested-change="removed">
          {`−${counts.removed}`}
        </span>
      )}
    </div>
  );
}

function C4Card({ data, selected }: NodeProps<FlowNode>) {
  return (
    <div
      aria-label={data.title}
      data-change={data.change}
      style={{
        width: "100%",
        height: "100%",
        minHeight: C4_MIN_NODE_HEIGHT,
        backgroundColor: "var(--c4-node-bg)",
        borderColor: selected
          ? "var(--primary)"
          : data.expandable
            ? "var(--c4-expandable-border)"
            : "var(--c4-leaf-border)",
      }}
      className={cn(
        "c4-node-card",
        selected ? "ring-4 ring-primary/25 shadow-m3-2" : "hover:shadow-m3-2",
      )}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={C4_MIN_NODE_WIDTH}
        minHeight={C4_MIN_NODE_HEIGHT}
        color="var(--primary)"
      />
      <Handle
        type="target"
        position={Position.Left}
        className="w-3! h-3! bg-secondary! border-2! border-surface!"
      />
      <div className="min-h-0 overflow-y-auto nowheel">
        {data.change && <NodeChangeLabel kind={data.change} />}
        <div className="text-sm font-bold text-on-surface wrap-break-word">{data.title}</div>
        {data.technology && <div className="c4-node-tech">[{data.technology}]</div>}
        <p className="mt-2 text-xs text-on-muted wrap-break-word whitespace-pre-wrap leading-relaxed">
          {data.description}
        </p>
        {data.childChanges && <NodeNestedChanges counts={data.childChanges} />}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="w-3! h-3! bg-primary! border-2! border-surface!"
      />
    </div>
  );
}

function C4BoundaryCard({ data, draggable }: NodeProps<BoundaryNode>) {
  return (
    <div className={cn("c4-boundary-drag c4-boundary-card", draggable && "cursor-move")}>
      <NodeResizer isVisible={draggable} minWidth={360} minHeight={260} />
      <div className="px-4 py-3 text-sm font-bold text-primary">{data.title}</div>
    </div>
  );
}
export const nodeTypes = { c4: C4Card, boundary: C4BoundaryCard };

/** Keep measurements local; persist user resizes and completed moves. */
export function C4Canvas({ nodes = [], onNodesChange, ...props }: ReactFlowProps<CanvasNode>) {
  const [canvasNodes, setCanvasNodes] = useState(nodes);
  const movingIds = useRef<string[] | null>(null);
  useEffect(() => {
    setCanvasNodes((previous) => {
      const byId = new Map(previous.map((node) => [node.id, node]));
      // Drop transient React Flow resize attributes when applying model geometry.
      return nodes.map((node) => ({
        ...byId.get(node.id),
        width: undefined,
        height: undefined,
        ...node,
      }));
    });
  }, [nodes]);
  return (
    <ReactFlow<CanvasNode>
      {...props}
      nodes={canvasNodes}
      onNodesChange={(changes) => {
        const update = prepareC4CanvasChanges(changes, canvasNodes, movingIds.current);
        movingIds.current = update.movingIds;
        setCanvasNodes((previous) => update.changes.applyTo(previous));
        if (update.completedMoves.toArray().length) {
          onNodesChange?.(update.completedMoves);
        }
      }}
    />
  );
}
