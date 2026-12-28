import { C4Architect, C4ChangeBadge } from "@modules/c4-editor";
import { canExploreC4Node, type C4File } from "@modules/c4-model";
import { useI18n } from "@modules/i18n";
import type { RawArchitectureGraph } from "@shared/analysisApi";
import { Button, Card, Chip, cn, IconButton } from "@shared/ui";
import { ArrowRight, ChevronLeft, ChevronRight, Network } from "lucide-react";
import { useMemo, useState } from "react";

import { buildEvolutionArchitecture, projectEvolutionStage } from "../model/architectureEvolution";
import type { C4BaselineSummary } from "../model/commitAnalysis";

export function ArchitectureEvolutionFlow({
  baselineModel,
  c4Summary,
  graph,
  stageTitles,
  selectedStage,
  onSelectStage,
  onOpenC4Compare,
  restoreText,
}: {
  baselineModel: C4File;
  c4Summary: C4BaselineSummary;
  graph: RawArchitectureGraph;
  stageTitles: string[];
  selectedStage: number;
  onSelectStage: (stage: number) => void;
  onOpenC4Compare?: () => void;
  restoreText: (text: string) => string;
}) {
  const { t } = useI18n();
  const [showBaseline, setShowBaseline] = useState(true);
  const [scopeId, setScopeId] = useState("");
  const totalStages = Math.max(1, stageTitles.length);
  const activeStage = Math.max(1, Math.min(totalStages, selectedStage));

  const evolution = useMemo(
    () => buildEvolutionArchitecture(baselineModel, graph, totalStages, restoreText),
    [baselineModel, graph, totalStages, restoreText],
  );
  const projection = useMemo(
    () =>
      projectEvolutionStage(evolution, activeStage, {
        showBaseline,
        formatStageBadge: (stage) => t("analysis.stageBadge", { stage }),
        pendingLabel: t("analysis.pendingNode"),
      }),
    [evolution, activeStage, showBaseline, t],
  );

  const effectiveScopeId = useMemo(() => {
    if (!scopeId) return "";
    if (canExploreC4Node(projection.model.nodes, scopeId)) return scopeId;
    const byId = new Map(evolution.nodes.map((entry) => [entry.node.id, entry.node]));
    let current = byId.get(scopeId)?.parentId ?? null;
    const seen = new Set<string>([scopeId]);
    while (current && !seen.has(current)) {
      seen.add(current);
      if (canExploreC4Node(projection.model.nodes, current)) return current;
      current = byId.get(current)?.parentId ?? null;
    }
    return "";
  }, [scopeId, projection.model.nodes, evolution.nodes]);

  const activeTitle = stageTitles[activeStage - 1] ?? "";

  return (
    <Card as="div" overflowHidden className="border-outline-subtle">
      <div className="space-y-3 border-b border-outline-subtle bg-surface-container/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex min-w-0 items-center gap-2 text-sm font-bold text-primary">
            <Network aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{t("analysis.architecture")}</span>
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {evolution.hasBaseline && (
              <Button
                size="sm"
                variant={showBaseline ? "tonal" : "outlined"}
                aria-pressed={showBaseline}
                onClick={() => setShowBaseline((value) => !value)}
              >
                {t("analysis.showBaseline")}
              </Button>
            )}
            {onOpenC4Compare && (
              <Button
                size="sm"
                variant="ghost"
                trailingIcon={ArrowRight}
                onClick={onOpenC4Compare}
                className="gap-1 text-primary hover:bg-primary-container hover:text-on-primary-container"
              >
                {t("history.dashboard.viewDiff")}
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-muted">
          {c4Summary.hasDistinctInitial && c4Summary.initialVersion !== null ? (
            <span className="font-mono tabular-nums">
              {t("analysis.c4BaselineRange", {
                version: c4Summary.initialVersion,
                initialNodes: c4Summary.initialNodes,
                initialEdges: c4Summary.initialEdges,
                currentNodes: c4Summary.currentNodes,
                currentEdges: c4Summary.currentEdges,
              })}
            </span>
          ) : evolution.hasBaseline ? (
            <Chip size="sm" variant="neutral">
              {t("analysis.c4SingleBaseline", {
                nodes: c4Summary.currentNodes,
                edges: c4Summary.currentEdges,
              })}
            </Chip>
          ) : (
            <span>{t("analysis.noBaselineHint")}</span>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {evolution.hasBaseline && (
              <Chip size="sm" variant="neutral">
                {t("analysis.legendMatched")}
              </Chip>
            )}
            <span className="inline-flex items-center gap-1">
              <C4ChangeBadge kind="added" showSymbol />
              <span className="sr-only">{t("analysis.legendAdded")}</span>
            </span>
            {evolution.hasBaseline && (
              <>
                <span className="inline-flex items-center gap-1">
                  <C4ChangeBadge kind="modified" showSymbol />
                  <span className="sr-only">{t("analysis.legendModified")}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <C4ChangeBadge kind="removed" showSymbol />
                  <span className="sr-only">{t("analysis.legendUnimplemented")}</span>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <div className="inline-flex items-center gap-1">
            <IconButton
              icon={ChevronLeft}
              size="sm"
              label={t("analysis.prevStage")}
              withTitle
              disabled={activeStage <= 1}
              onClick={() => onSelectStage(activeStage - 1)}
            />
            <div className="flex flex-wrap items-center gap-1">
              {stageTitles.map((title, index) => {
                const stageNumber = index + 1;
                const active = stageNumber === activeStage;
                return (
                  <button
                    key={`${stageNumber}-${title}`}
                    type="button"
                    aria-pressed={active}
                    aria-label={t("analysis.stageBadge", { stage: stageNumber })}
                    onClick={() => onSelectStage(stageNumber)}
                    className={cn(
                      "inline-flex size-6 items-center justify-center rounded-full text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      active
                        ? "bg-primary text-on-primary shadow-m3-1"
                        : "border border-outline-subtle bg-surface text-on-muted hover:bg-surface-hover hover:text-on-surface",
                    )}
                  >
                    {stageNumber}
                  </button>
                );
              })}
            </div>
            <IconButton
              icon={ChevronRight}
              size="sm"
              label={t("analysis.nextStage")}
              withTitle
              disabled={activeStage >= totalStages}
              onClick={() => onSelectStage(activeStage + 1)}
            />
          </div>
          <span className="min-w-0 truncate text-xs font-medium text-on-surface">
            {t("analysis.stageProgress", {
              stage: activeStage,
              total: totalStages,
              title: activeTitle,
            })}
          </span>
        </div>
      </div>

      <C4Architect
        embeddedCanvasId="analysis-architecture-canvas"
        hideMiniMap
        hideHelp
        importRevision={activeStage * 2 + Number(showBaseline)}
        scopeId={effectiveScopeId}
        onNavigate={setScopeId}
        highlights={projection.highlights}
        model={projection.model}
        designTab="diagram"
        readOnly
      />
    </Card>
  );
}
