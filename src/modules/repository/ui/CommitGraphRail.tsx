import type { MouseEvent } from "react";

import { GIT_GRAPH_COLORS, type GitGraphRow } from "../model/gitGraph";

const LANE_WIDTH = 16;
const PAD_X = 12;
const NODE_Y = 22;
export const COMMIT_GRAPH_HEADER_HEIGHT = 44;

const colX = (col: number) => PAD_X + col * LANE_WIDTH;
const laneColor = (colorIndex: number) => GIT_GRAPH_COLORS[colorIndex % GIT_GRAPH_COLORS.length];

export interface GraphRailHover {
  branchName: string;
  colorIndex: number;
  x: number;
  y: number;
}

export function getCommitGraphGutterWidth(maxColumns: number): number {
  return PAD_X * 2 + Math.max(0, maxColumns - 1) * LANE_WIDTH;
}

export function CommitGraphRail({
  row,
  gutterWidth,
  isExpanded,
  activeHoverBranch = null,
  tooltip = null,
  onHoverChange,
}: {
  row: GitGraphRow;
  gutterWidth: number;
  isExpanded: boolean;
  activeHoverBranch?: string | null;
  tooltip?: GraphRailHover | null;
  onHoverChange?: (hover: GraphRailHover | null) => void;
}) {
  const nodeX = colX(row.column);
  const nodeColor = laneColor(row.colorIndex);
  const isRowHighlighted = activeHoverBranch === row.branchName;
  const nodeOpacity = activeHoverBranch ? (isRowHighlighted ? 1 : 0.4) : 1;

  function segmentStyle(branchName: string) {
    if (!activeHoverBranch) return { strokeWidth: 2, opacity: 1 };
    return activeHoverBranch === branchName
      ? { strokeWidth: 3, opacity: 1 }
      : { strokeWidth: 2, opacity: 0.4 };
  }

  function notifyHover(
    event: MouseEvent<SVGElement>,
    branchName: string,
    colorIndex: number,
    anchorX: number,
  ) {
    const rect = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    const rawY = rect && rect.height > 0 ? event.clientY - rect.top : NODE_Y;
    const y = Number.isFinite(rawY) ? rawY : NODE_Y;
    onHoverChange?.({ branchName, colorIndex, x: anchorX, y });
  }

  const trunkStyle = segmentStyle(row.branchName);

  return (
    <div
      className="relative shrink-0 z-20"
      style={{ width: gutterWidth, minHeight: COMMIT_GRAPH_HEADER_HEIGHT }}
    >
      <svg
        data-git-graph-rail=""
        aria-hidden="true"
        width={gutterWidth}
        height="100%"
        onMouseLeave={() => onHoverChange?.(null)}
        className="absolute inset-0 block w-full h-full overflow-visible"
      >
        {row.passThroughLanes.map((lane) => {
          const x = colX(lane.col);
          const style = segmentStyle(lane.branchName);
          return (
            <line
              key={`pass-${lane.col}`}
              x1={x}
              y1={0}
              x2={x}
              y2="100%"
              stroke={laneColor(lane.colorIndex)}
              strokeWidth={style.strokeWidth}
              opacity={style.opacity}
              strokeLinecap="round"
            />
          );
        })}

        {row.incomingCurves.map((curve, idx) => {
          const x1 = colX(curve.fromCol);
          const x2 = colX(curve.toCol);
          const style = segmentStyle(curve.branchName);
          const d = `M ${x1} 0 C ${x1} ${NODE_Y * 0.65}, ${x2} ${NODE_Y * 0.35}, ${x2} ${NODE_Y}`;
          return (
            <path
              key={`in-${curve.fromCol}-${curve.toCol}-${idx}`}
              d={d}
              fill="none"
              stroke={laneColor(curve.colorIndex)}
              strokeWidth={style.strokeWidth}
              opacity={style.opacity}
              strokeLinecap="round"
            />
          );
        })}

        {row.hasIncomingStraight && (
          <line
            x1={nodeX}
            y1={0}
            x2={nodeX}
            y2={NODE_Y}
            stroke={nodeColor}
            strokeWidth={trunkStyle.strokeWidth}
            opacity={trunkStyle.opacity}
            strokeLinecap="round"
          />
        )}

        {row.hasOutgoingStraight && (
          <line
            x1={nodeX}
            y1={NODE_Y}
            x2={nodeX}
            y2="100%"
            stroke={nodeColor}
            strokeWidth={trunkStyle.strokeWidth}
            opacity={trunkStyle.opacity}
            strokeLinecap="round"
          />
        )}

        {row.hasTruncatedParent && (
          <line
            x1={nodeX}
            y1={NODE_Y}
            x2={nodeX}
            y2={42}
            stroke={nodeColor}
            strokeWidth={trunkStyle.strokeWidth}
            opacity={trunkStyle.opacity}
            strokeDasharray="3 3"
            strokeLinecap="round"
          />
        )}

        {row.outgoingMergeCurves.map((curve, idx) => {
          const x1 = colX(curve.fromCol);
          const x2 = colX(curve.toCol);
          const stroke = laneColor(curve.colorIndex);
          const style = segmentStyle(curve.branchName);
          const d = `M ${x1} ${NODE_Y} C ${x1} ${NODE_Y + (COMMIT_GRAPH_HEADER_HEIGHT - NODE_Y) * 0.65}, ${x2} ${NODE_Y + (COMMIT_GRAPH_HEADER_HEIGHT - NODE_Y) * 0.35}, ${x2} ${COMMIT_GRAPH_HEADER_HEIGHT}`;
          return (
            <g key={`out-${curve.fromCol}-${curve.toCol}-${idx}`} opacity={style.opacity}>
              <path
                d={d}
                fill="none"
                stroke={stroke}
                strokeWidth={style.strokeWidth}
                strokeLinecap="round"
              />
              {curve.extendBottom && (
                <line
                  x1={x2}
                  y1={COMMIT_GRAPH_HEADER_HEIGHT}
                  x2={x2}
                  y2="100%"
                  stroke={stroke}
                  strokeWidth={style.strokeWidth}
                  strokeLinecap="round"
                />
              )}
            </g>
          );
        })}

        {(isExpanded || isRowHighlighted) && (
          <circle cx={nodeX} cy={NODE_Y} r={8.5} fill={nodeColor} fillOpacity={0.22} />
        )}

        {row.isMerge ? (
          <g opacity={nodeOpacity}>
            <circle
              cx={nodeX}
              cy={NODE_Y}
              r={isRowHighlighted ? 6.5 : 6}
              fill="var(--surface-solid)"
              stroke={nodeColor}
              strokeWidth={2.25}
            />
            <circle cx={nodeX} cy={NODE_Y} r={2.25} fill={nodeColor} />
          </g>
        ) : (
          <circle
            cx={nodeX}
            cy={NODE_Y}
            r={isRowHighlighted ? 5.5 : 5}
            fill={nodeColor}
            opacity={nodeOpacity}
            stroke="var(--surface-solid)"
            strokeWidth={2}
          />
        )}

        {row.passThroughLanes.map((lane) => {
          const x = colX(lane.col);
          return (
            <line
              key={`hit-pass-${lane.col}`}
              x1={x}
              y1={0}
              x2={x}
              y2="100%"
              stroke="transparent"
              strokeWidth={12}
              data-graph-branch={lane.branchName}
              className="cursor-pointer"
              onMouseEnter={(e) => notifyHover(e, lane.branchName, lane.colorIndex, x)}
              onMouseMove={(e) => notifyHover(e, lane.branchName, lane.colorIndex, x)}
            />
          );
        })}

        {row.incomingCurves.map((curve, idx) => {
          const x1 = colX(curve.fromCol);
          const x2 = colX(curve.toCol);
          const d = `M ${x1} 0 C ${x1} ${NODE_Y * 0.65}, ${x2} ${NODE_Y * 0.35}, ${x2} ${NODE_Y}`;
          return (
            <path
              key={`hit-in-${curve.fromCol}-${curve.toCol}-${idx}`}
              d={d}
              fill="none"
              stroke="transparent"
              strokeWidth={12}
              data-graph-branch={curve.branchName}
              className="cursor-pointer"
              onMouseEnter={(e) => notifyHover(e, curve.branchName, curve.colorIndex, x1)}
              onMouseMove={(e) => notifyHover(e, curve.branchName, curve.colorIndex, x1)}
            />
          );
        })}

        {row.hasIncomingStraight && (
          <line
            x1={nodeX}
            y1={0}
            x2={nodeX}
            y2={NODE_Y}
            stroke="transparent"
            strokeWidth={12}
            data-graph-branch={row.branchName}
            className="cursor-pointer"
            onMouseEnter={(e) => notifyHover(e, row.branchName, row.colorIndex, nodeX)}
            onMouseMove={(e) => notifyHover(e, row.branchName, row.colorIndex, nodeX)}
          />
        )}

        {(row.hasOutgoingStraight || row.hasTruncatedParent) && (
          <line
            x1={nodeX}
            y1={NODE_Y}
            x2={nodeX}
            y2={row.hasOutgoingStraight ? "100%" : 42}
            stroke="transparent"
            strokeWidth={12}
            data-graph-branch={row.branchName}
            className="cursor-pointer"
            onMouseEnter={(e) => notifyHover(e, row.branchName, row.colorIndex, nodeX)}
            onMouseMove={(e) => notifyHover(e, row.branchName, row.colorIndex, nodeX)}
          />
        )}

        {row.outgoingMergeCurves.map((curve, idx) => {
          const x1 = colX(curve.fromCol);
          const x2 = colX(curve.toCol);
          const d = `M ${x1} ${NODE_Y} C ${x1} ${NODE_Y + (COMMIT_GRAPH_HEADER_HEIGHT - NODE_Y) * 0.65}, ${x2} ${NODE_Y + (COMMIT_GRAPH_HEADER_HEIGHT - NODE_Y) * 0.35}, ${x2} ${COMMIT_GRAPH_HEADER_HEIGHT}`;
          return (
            <g key={`hit-out-${curve.fromCol}-${curve.toCol}-${idx}`}>
              <path
                d={d}
                fill="none"
                stroke="transparent"
                strokeWidth={12}
                data-graph-branch={curve.branchName}
                className="cursor-pointer"
                onMouseEnter={(e) => notifyHover(e, curve.branchName, curve.colorIndex, x2)}
                onMouseMove={(e) => notifyHover(e, curve.branchName, curve.colorIndex, x2)}
              />
              {curve.extendBottom && (
                <line
                  x1={x2}
                  y1={COMMIT_GRAPH_HEADER_HEIGHT}
                  x2={x2}
                  y2="100%"
                  stroke="transparent"
                  strokeWidth={12}
                  data-graph-branch={curve.branchName}
                  className="cursor-pointer"
                  onMouseEnter={(e) => notifyHover(e, curve.branchName, curve.colorIndex, x2)}
                  onMouseMove={(e) => notifyHover(e, curve.branchName, curve.colorIndex, x2)}
                />
              )}
            </g>
          );
        })}

        <circle
          cx={nodeX}
          cy={NODE_Y}
          r={9}
          fill="transparent"
          data-graph-node=""
          data-graph-branch={row.branchName}
          className="cursor-pointer"
          onMouseEnter={(e) => notifyHover(e, row.branchName, row.colorIndex, nodeX)}
          onMouseMove={(e) => notifyHover(e, row.branchName, row.colorIndex, nodeX)}
        />
      </svg>

      {tooltip && (
        <div
          role="tooltip"
          data-git-graph-tooltip=""
          style={{
            left: tooltip.x + 10,
            top: tooltip.y > COMMIT_GRAPH_HEADER_HEIGHT ? tooltip.y - 12 : 10,
          }}
          className="pointer-events-none absolute z-30 inline-flex h-6 items-center gap-1.5 rounded-full border border-outline-subtle bg-surface-elevated px-2.5 text-[11px] font-mono font-semibold text-on-surface shadow-m3-2 whitespace-nowrap backdrop-blur-xl"
        >
          <span
            aria-hidden="true"
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: laneColor(tooltip.colorIndex) }}
          />
          <span>{tooltip.branchName}</span>
        </div>
      )}
    </div>
  );
}
