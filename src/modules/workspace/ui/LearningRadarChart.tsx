import { useI18n, type MessageKey } from "@modules/i18n";
import {
  RADAR_DIMENSION_KEYS,
  RADAR_MAX_SCORE,
  type RadarDimensionKey,
  type RawRadarDimensions,
} from "@shared/analysisApi";
import { Chip, cn, Panel } from "@shared/ui";
import { ChartRadar } from "lucide-react";
import { useMemo, useState } from "react";

import { buildRadarGeometry } from "../model/radarChart";

const DIMENSION_TITLE_KEYS: Record<RadarDimensionKey, MessageKey> = {
  agency: "analysis.radar.agency",
  thinking: "analysis.radar.thinking",
  problemSolving: "analysis.radar.problemSolving",
  architecture: "analysis.radar.architecture",
  knowledge: "analysis.radar.knowledge",
};

const DIMENSION_AXIS_KEYS: Record<RadarDimensionKey, MessageKey> = {
  agency: "analysis.radar.axis.agency",
  thinking: "analysis.radar.axis.thinking",
  problemSolving: "analysis.radar.axis.problemSolving",
  architecture: "analysis.radar.axis.architecture",
  knowledge: "analysis.radar.axis.knowledge",
};

const SCORE_STEPS = Array.from({ length: RADAR_MAX_SCORE }, (_, index) => index + 1);

interface LearningRadarChartProps {
  dimensions: RawRadarDimensions;
  restoreText: (text: string) => string;
}

export function LearningRadarChart({ dimensions, restoreText }: LearningRadarChartProps) {
  const { t } = useI18n();
  const [activeKey, setActiveKey] = useState<RadarDimensionKey | null>(null);
  const geometry = useMemo(() => buildRadarGeometry(dimensions), [dimensions]);

  const ariaSummary = RADAR_DIMENSION_KEYS.map((key) => {
    const score = dimensions[key].score;
    return `${t(DIMENSION_TITLE_KEYS[key])} ${t("analysis.radar.score", {
      score,
      max: RADAR_MAX_SCORE,
    })}`;
  }).join(", ");

  return (
    <Panel id="analysis-learning-radar" className="p-4 sm:p-5 space-y-3 min-w-0">
      <div className="space-y-1">
        <h3 className="flex items-center gap-2 font-bold text-sm text-primary">
          <ChartRadar className="size-4 shrink-0" />
          {t("analysis.radar.title")}
        </h3>
        <p className="text-xs text-on-muted leading-relaxed">{t("analysis.radar.subtitle")}</p>
      </div>
      <div className="grid lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-5 min-w-0">
          <svg
            data-radar-chart="true"
            viewBox="0 0 380 250"
            role="img"
            aria-label={`${t("analysis.radar.title")}: ${ariaSummary}`}
            className="mx-auto block w-full max-w-[23rem] select-none"
          >
            {geometry.rings
              .slice()
              .reverse()
              .map((ring) => (
                <polygon
                  key={ring.level}
                  data-radar-ring={ring.level}
                  points={ring.points}
                  fill={ring.level === RADAR_MAX_SCORE ? "var(--surface-sunken)" : "none"}
                  stroke={
                    ring.level === RADAR_MAX_SCORE ? "var(--outline)" : "var(--outline-subtle)"
                  }
                  strokeWidth={ring.level === RADAR_MAX_SCORE ? 1.2 : 0.9}
                />
              ))}
            {geometry.vertices.map((vertex) => {
              const isActive = activeKey === vertex.key;
              return (
                <line
                  key={`axis-${vertex.key}`}
                  x1={geometry.cx}
                  y1={geometry.cy}
                  x2={vertex.axisEnd.x}
                  y2={vertex.axisEnd.y}
                  stroke={isActive ? "var(--primary)" : "var(--outline-subtle)"}
                  strokeWidth={isActive ? 1.6 : 0.9}
                  className="transition-colors"
                />
              );
            })}
            <polygon
              data-radar-polygon="true"
              points={geometry.dataPolygonPoints}
              fill="var(--primary)"
              fillOpacity={0.2}
              stroke="var(--primary)"
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
            {geometry.vertices.map((vertex) => {
              const isActive = activeKey === vertex.key;
              const fullTitle = t(DIMENSION_TITLE_KEYS[vertex.key]);
              const axisLabel = t(DIMENSION_AXIS_KEYS[vertex.key]);
              const scoreText = t("analysis.radar.score", {
                score: vertex.score,
                max: RADAR_MAX_SCORE,
              });
              const restoredNote = restoreText(dimensions[vertex.key].note);
              return (
                <g
                  key={vertex.key}
                  data-radar-axis={vertex.key}
                  data-active={isActive ? "true" : undefined}
                  onPointerEnter={() => setActiveKey(vertex.key)}
                  onPointerLeave={() => setActiveKey(null)}
                  className="cursor-default"
                >
                  <title>{`${fullTitle} · ${scoreText} — ${restoredNote}`}</title>
                  <circle cx={vertex.point.x} cy={vertex.point.y} r={14} fill="transparent" />
                  {isActive && (
                    <circle
                      cx={vertex.point.x}
                      cy={vertex.point.y}
                      r={9}
                      fill="var(--primary)"
                      fillOpacity={0.18}
                    />
                  )}
                  <circle
                    data-radar-vertex={vertex.key}
                    cx={vertex.point.x}
                    cy={vertex.point.y}
                    r={isActive ? 5.5 : 4}
                    fill={isActive ? "var(--primary)" : "var(--surface-solid)"}
                    stroke="var(--primary)"
                    strokeWidth={2.2}
                    className="transition-all"
                  />
                  <text
                    x={vertex.labelPoint.x}
                    y={vertex.labelPoint.y}
                    textAnchor={vertex.textAnchor}
                    dominantBaseline={vertex.dominantBaseline}
                    fill={isActive ? "var(--primary)" : "var(--on-surface)"}
                    className={cn(
                      "text-[12px] transition-colors",
                      isActive ? "font-bold" : "font-semibold",
                    )}
                  >
                    {`${axisLabel} ${vertex.score}`}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        {/* Use divs instead of ul/li so the first timeline stage li > div.flex stays unambiguous. */}
        <div className="lg:col-span-7 grid sm:grid-cols-2 lg:grid-cols-1 gap-2 min-w-0">
          {RADAR_DIMENSION_KEYS.map((key) => {
            const dim = dimensions[key];
            const isActive = activeKey === key;
            const scoreText = t("analysis.radar.score", {
              score: dim.score,
              max: RADAR_MAX_SCORE,
            });
            return (
              <div
                key={key}
                data-radar-dimension={key}
                data-active={isActive ? "true" : undefined}
                tabIndex={0}
                onPointerEnter={() => setActiveKey(key)}
                onPointerLeave={() => setActiveKey(null)}
                onFocus={() => setActiveKey(key)}
                onBlur={() => setActiveKey((current) => (current === key ? null : current))}
                className={cn(
                  "rounded-xl border px-3 py-2 space-y-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                  isActive
                    ? "border-primary-outline bg-primary-container/50"
                    : "border-outline-subtle bg-surface-sunken",
                )}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className={cn(
                      "text-xs font-bold transition-colors",
                      isActive ? "text-primary" : "text-on-surface",
                    )}
                  >
                    {t(DIMENSION_TITLE_KEYS[key])}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <div aria-hidden="true" className="flex items-center gap-1">
                      {SCORE_STEPS.map((step) => (
                        <span
                          key={step}
                          className={cn(
                            "h-1.5 w-3 rounded-full transition-colors",
                            step <= dim.score ? "bg-primary" : "bg-surface-highest",
                          )}
                        />
                      ))}
                    </div>
                    <Chip
                      size="sm"
                      variant={isActive ? "primary" : "neutral"}
                      className="tabular-nums"
                    >
                      {scoreText}
                    </Chip>
                  </div>
                </div>
                <p className="text-xs text-on-muted leading-relaxed wrap-anywhere">
                  {restoreText(dim.note)}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </Panel>
  );
}
