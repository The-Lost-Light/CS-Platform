import { C4Architect, C4Breadcrumb, C4ChangeBadge, type DesignTab } from "@modules/c4-editor";
import { c4Drilldown, canExploreC4Node, type C4Node } from "@modules/c4-model";
import { useI18n } from "@modules/i18n";
import { formatTaipeiDateTime, isWorkspaceLate, type ProjectMode } from "@modules/projects";
import type { SessionDocument, DesignVersion } from "@modules/workspace-model";
import {
  AvatarBadge,
  Button,
  Card,
  CardHeader,
  Chip,
  cn,
  EmptyState,
  FeedbackBanner,
  LoadingPanel,
} from "@shared/ui";
import { useAsyncLoad } from "@shared/useAsyncLoad";
import { GitCompareArrows, Link2, Move } from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";

import { compareC4, type ModelChanges } from "../model/c4Diff";
import { editorLabels } from "../model/progressMetrics";
import { compareReadmes, type TextRange } from "../model/readmeDiff";
import {
  getCachedDesignVersion,
  loadDesignSessions,
  loadDesignVersion,
  type DesignHistorySessions,
} from "../services/workspaceApi";
import { HistoryDashboard } from "./HistoryDashboard";
import { ModelSummary } from "./ModelSummary";
import { ReadmeComparison } from "./ReadmeComparison";

export type HistoryTab = "dashboard" | DesignTab | "analysis";

function HistoryError({ retry }: { retry: () => void }) {
  const { t } = useI18n();
  return (
    <FeedbackBanner kind="error" onRetry={retry} retryLabel={t("auth.retry")}>
      {t("history.error")}
    </FeedbackBanner>
  );
}

interface HistoryHeaderSlots {
  toolbarActions: ReactNode;
  rangeBar: ReactNode;
}

type HistoryProps = {
  projectId: string;
  accountId: string;
  projectMode?: ProjectMode;
  tab: HistoryTab;
  dueDate?: string;
  onSelectTab?: (tab: DesignTab) => void;
  renderHeader?: (slots: HistoryHeaderSlots) => ReactNode;
};

function renderHistoryLayout(
  tab: HistoryTab,
  content: ReactNode,
  renderHeader?: (slots: HistoryHeaderSlots) => ReactNode,
  slots: HistoryHeaderSlots = { toolbarActions: null, rangeBar: null },
) {
  if (renderHeader) {
    return (
      <>
        {renderHeader(slots)}
        <div
          role="tabpanel"
          id="design-history-panel"
          aria-labelledby={`design-tab-${tab}`}
          className="mt-6"
        >
          {content}
        </div>
      </>
    );
  }
  return (
    <>
      {slots.toolbarActions && (
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          {slots.toolbarActions}
        </div>
      )}
      {slots.rangeBar && <div className="mb-4">{slots.rangeBar}</div>}
      {content}
    </>
  );
}

function useVersion(
  projectId: string,
  accountId: string,
  version: number,
  projectMode?: ProjectMode,
) {
  return useAsyncLoad(
    (signal) => loadDesignVersion(projectId, accountId, version, signal, projectMode),
    {
      key: JSON.stringify([projectId, accountId, version]),
      enabled: version > 0,
      initialData: () =>
        version > 0 ? getCachedDesignVersion(projectId, accountId, version) : undefined,
    },
  );
}

export function MissingScopeView({
  scopeId,
  peerNodes,
  onNavigate,
}: {
  scopeId: string;
  peerNodes?: C4Node[];
  onNavigate: (scopeId: string) => void;
}) {
  const { t } = useI18n();
  const peerPath = peerNodes ? c4Drilldown(peerNodes, scopeId).path : [];
  const missingName = peerPath.at(-1)?.label;
  return (
    <div className="overflow-hidden bg-surface-sunken">
      <CardHeader
        className="rounded-none"
        layoutClassName="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
      >
        <C4Breadcrumb path={peerPath} activeScopeId={scopeId} onNavigate={onNavigate} />
      </CardHeader>
      <div className="p-5 sm:p-6">
        <EmptyState>
          {missingName
            ? t("history.missingScope", { name: missingName })
            : t("history.missingScopeGeneric")}
        </EmptyState>
      </div>
    </div>
  );
}

interface EndpointMeta {
  id: string;
  text: string;
  isLate: boolean;
}

interface TrackStop {
  stop: number;
  tooltip: string;
}

function VersionRangeBar({
  total,
  from,
  to,
  canCompare,
  stops,
  leftMeta,
  rightMeta,
  rightFallbackId,
  rightFallbackLabel,
  onChange,
}: {
  total: number;
  from: number;
  to: number;
  canCompare: boolean;
  stops: TrackStop[];
  leftMeta: EndpointMeta;
  rightMeta: EndpointMeta;
  rightFallbackId: string;
  rightFallbackLabel: string;
  onChange: (from: number, to: number) => void;
}) {
  const { t } = useI18n();
  const [hoveredStop, setHoveredStop] = useState<number | null>(null);
  const hasSlider = total >= 2;
  const span = Math.max(1, total - 1);
  const leftPercent = hasSlider ? ((from - 1) / span) * 100 : 0;
  const rightPercent = hasSlider ? ((total - to) / span) * 100 : 0;

  function updateFrom(raw: number) {
    const nextFrom = Math.max(1, Math.min(total - 1, raw));
    const nextTo = Math.max(to, nextFrom + 1);
    onChange(nextFrom, nextTo);
    setHoveredStop(nextFrom);
  }

  function updateTo(raw: number) {
    const nextTo = Math.max(2, Math.min(total, raw));
    const nextFrom = Math.min(from, nextTo - 1);
    onChange(nextFrom, nextTo);
    setHoveredStop(nextTo);
  }

  const visibleStops =
    stops.length <= 40
      ? stops.map((item, idx) => ({ ...item, idx }))
      : stops
          .map((item, idx) => ({ ...item, idx }))
          .filter(
            ({ stop }) =>
              stop === 1 ||
              stop === stops.length ||
              stop === from ||
              stop === to ||
              stop === hoveredStop,
          );

  const trackStopCount = Math.max(1, stops.length - 1);

  return (
    <div
      role={hasSlider ? "group" : undefined}
      aria-label={hasSlider ? t("history.rangeLabel") : undefined}
      className="flex flex-nowrap items-center gap-3 sm:gap-4"
    >
      <div
        id={leftMeta.id}
        className="flex shrink-0 items-center gap-2 rounded-full border border-outline-subtle bg-surface px-3 py-1 shadow-m3-1 whitespace-nowrap"
      >
        <span
          aria-hidden="true"
          className="size-2.5 shrink-0 rounded-full border-2 border-primary bg-surface-solid"
        />
        <span className="font-mono text-xs font-semibold text-on-surface tabular-nums">
          {leftMeta.text}
        </span>
        {leftMeta.isLate && (
          <Chip size="sm" variant="danger">
            {t("workspace.groupLate")}
          </Chip>
        )}
      </div>

      <div
        className="relative flex h-7 min-w-24 flex-1 items-center"
        onPointerMove={(event) => {
          if (!stops.length) return;
          const rect = event.currentTarget.getBoundingClientRect();
          if (stops.length === 1) {
            const centerX = rect.left + rect.width / 2;
            setHoveredStop(Math.abs(event.clientX - centerX) <= 22 ? stops[0].stop : null);
            return;
          }
          const usable = rect.width - 20;
          if (usable <= 0) return;
          const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left - 10) / usable));
          const nearestIdx = Math.round(ratio * trackStopCount);
          const stopX = rect.left + 10 + (nearestIdx / trackStopCount) * usable;
          setHoveredStop(Math.abs(event.clientX - stopX) <= 18 ? stops[nearestIdx].stop : null);
        }}
        onPointerLeave={() => setHoveredStop(null)}
        onPointerDown={(event) => {
          if (!hasSlider || total <= 2 || event.target !== event.currentTarget) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const usable = rect.width - 20;
          if (usable <= 0) return;
          const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left - 10) / usable));
          const clicked = Math.round(1 + ratio * span);
          if (Math.abs(clicked - from) <= Math.abs(clicked - to)) {
            updateFrom(clicked);
          } else {
            updateTo(clicked);
          }
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-[10px] top-1/2 h-2 -translate-y-1/2 rounded-full border border-outline-subtle/60 bg-surface-high"
        >
          {(hasSlider || stops.length >= 2) && (
            <div
              className="absolute inset-y-0 rounded-full bg-primary"
              style={{ left: `${leftPercent}%`, right: `${rightPercent}%` }}
            />
          )}
        </div>

        <div className="pointer-events-none absolute inset-x-[10px] top-1/2 -translate-y-1/2">
          {visibleStops.map(({ stop, tooltip, idx }) => {
            const ratio = stops.length === 1 ? 0.5 : idx / trackStopCount;
            const active = hasSlider ? stop >= from && stop <= to : true;
            const staticEndpoint = !hasSlider;
            const alignClass =
              ratio <= 0.15
                ? "left-0 translate-x-0"
                : ratio >= 0.85
                  ? "right-0 left-auto translate-x-0"
                  : "left-1/2 -translate-x-1/2";
            const visibleTooltip = hoveredStop === stop;
            return (
              <div
                key={stop}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${ratio * 100}%` }}
              >
                <span
                  tabIndex={staticEndpoint ? 0 : undefined}
                  aria-label={staticEndpoint ? tooltip : undefined}
                  onFocus={staticEndpoint ? () => setHoveredStop(stop) : undefined}
                  onBlur={staticEndpoint ? () => setHoveredStop(null) : undefined}
                  className={cn(
                    "relative block rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    staticEndpoint
                      ? "pointer-events-auto size-3.5 bg-primary border-2 border-surface-solid shadow-m3-1"
                      : cn("size-2", active ? "bg-primary" : "bg-outline"),
                  )}
                />
                <span
                  role="tooltip"
                  aria-hidden={!visibleTooltip}
                  className={cn(
                    "ui-tooltip bg-surface-elevated border-outline-subtle text-on-surface font-mono",
                    alignClass,
                    visibleTooltip && "!visible !opacity-100",
                  )}
                >
                  {tooltip}
                </span>
              </div>
            );
          })}
        </div>

        {hasSlider && (
          <>
            <input
              type="range"
              aria-label={t("history.from")}
              min={1}
              max={total}
              step={1}
              value={from}
              disabled={total <= 2}
              onChange={(event) => updateFrom(event.currentTarget.valueAsNumber)}
              onFocus={() => setHoveredStop(from)}
              onBlur={() => setHoveredStop(null)}
              className="history-dual-range history-dual-range-from z-10"
            />
            <input
              type="range"
              aria-label={t("history.to")}
              min={1}
              max={total}
              step={1}
              value={to}
              disabled={total <= 2}
              onChange={(event) => updateTo(event.currentTarget.valueAsNumber)}
              onFocus={() => setHoveredStop(to)}
              onBlur={() => setHoveredStop(null)}
              className="history-dual-range history-dual-range-to z-20"
            />
          </>
        )}
      </div>

      {canCompare ? (
        <div
          id={rightMeta.id}
          className="flex shrink-0 items-center justify-end gap-2 rounded-full border border-primary-outline bg-primary-container px-3 py-1 text-on-primary-container shadow-m3-1 whitespace-nowrap"
        >
          {rightMeta.isLate && (
            <Chip size="sm" variant="danger">
              {t("workspace.groupLate")}
            </Chip>
          )}
          <span className="font-mono text-xs font-semibold tabular-nums">{rightMeta.text}</span>
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-primary" />
        </div>
      ) : (
        <span id={rightFallbackId} className="sr-only">
          {rightFallbackLabel}
        </span>
      )}
    </div>
  );
}

function VersionPane({
  paneId,
  editorName,
  tab,
  result,
  textChanges,
  modelChanges,
  baseline,
  paneScopeId,
  peerNodes,
  onNavigateScope,
}: {
  paneId: string;
  editorName?: string;
  tab: DesignTab;
  result: ReturnType<typeof useVersion>;
  textChanges?: TextRange[];
  modelChanges?: ModelChanges;
  baseline: boolean;
  paneScopeId: string;
  peerNodes?: C4Node[];
  onNavigateScope: (scopeId: string) => void;
}) {
  const { t } = useI18n();
  const snapshot = result.data;
  const missingScope =
    tab === "diagram" &&
    Boolean(snapshot) &&
    paneScopeId !== "" &&
    !canExploreC4Node(snapshot!.model.nodes, paneScopeId);

  return (
    <Card as="section" overflowHidden aria-labelledby={paneId} className="min-w-0">
      {editorName && (
        <div className="flex items-center gap-2 border-b border-outline-tonal bg-surface-tonal px-5 py-2.5 text-xs text-on-muted">
          <span className="shrink-0 font-medium">{t("history.members.editor")}</span>
          <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-on-primary-container wrap-anywhere">
            <AvatarBadge name={editorName} size="sm" className="size-5 text-[10px]" />
            <span>{editorName}</span>
          </span>
        </div>
      )}
      {result.error ? (
        <div className="p-5 sm:p-6">
          <HistoryError retry={result.reload} />
        </div>
      ) : !snapshot ? (
        <div className="p-5 sm:p-6">
          <LoadingPanel label={t("common.loading")} />
        </div>
      ) : tab === "readme" ? (
        <div className="p-5 sm:p-6">
          <ReadmeComparison
            source={snapshot.designDoc}
            ranges={textChanges}
            side={baseline ? "removed" : "added"}
          />
        </div>
      ) : missingScope ? (
        <MissingScopeView
          scopeId={paneScopeId}
          peerNodes={peerNodes}
          onNavigate={onNavigateScope}
        />
      ) : (
        <C4Architect
          embeddedCanvasId={`${paneId}-canvas`}
          hideMiniMap
          hideHelp
          importRevision={snapshot.version}
          scopeId={paneScopeId}
          onNavigate={onNavigateScope}
          highlights={modelChanges}
          renderLevelSummary={(level) => (
            <div className="border-t border-outline-subtle bg-surface/50 p-5 sm:p-6">
              <ModelSummary
                level={level}
                allNodes={snapshot.model.nodes}
                peerNodes={peerNodes}
                changes={modelChanges}
                onNavigate={onNavigateScope}
              />
            </div>
          )}
          model={snapshot.model}
          designTab="diagram"
          readOnly
        />
      )}
    </Card>
  );
}

function DashboardContainer({
  projectId,
  accountId,
  projectMode,
  versions,
  dueDate,
  onSelectTab,
}: {
  projectId: string;
  accountId: string;
  projectMode?: ProjectMode;
  versions: DesignHistorySessions;
  dueDate?: string;
  onSelectTab?: (tab: DesignTab) => void;
}) {
  const sessions = versions.sessions ?? [];
  const lastSession = sessions.at(-1);
  const latestVersion = lastSession
    ? Math.max(lastSession.readme?.version ?? 0, lastSession.diagram?.version ?? 0)
    : 0;
  const firstReadmeVersion = versions.readme[0]?.firstVersion ?? 0;
  const firstDiagramVersion = versions.diagram[0]?.firstVersion ?? 0;

  const latestResult = useVersion(projectId, accountId, latestVersion, projectMode);
  const firstReadmeResult = useVersion(
    projectId,
    accountId,
    firstReadmeVersion > 0 && firstReadmeVersion !== latestVersion ? firstReadmeVersion : 0,
    projectMode,
  );
  const firstDiagramResult = useVersion(
    projectId,
    accountId,
    firstDiagramVersion > 0 &&
      firstDiagramVersion !== latestVersion &&
      firstDiagramVersion !== firstReadmeVersion
      ? firstDiagramVersion
      : 0,
    projectMode,
  );

  if (latestResult.error) return <HistoryError retry={latestResult.reload} />;

  const latest = latestResult.data ?? null;
  const firstReadme =
    firstReadmeVersion === latestVersion ? latest : (firstReadmeResult.data ?? null);
  const firstDiagram =
    firstDiagramVersion === latestVersion
      ? latest
      : firstDiagramVersion === firstReadmeVersion
        ? firstReadme
        : (firstDiagramResult.data ?? null);

  return (
    <HistoryDashboard
      sessions={sessions}
      members={versions.members}
      readmeEntries={versions.readme}
      diagramEntries={versions.diagram}
      latest={latest}
      firstReadme={firstReadme}
      firstDiagram={firstDiagram}
      loading={latestVersion > 0 && !latest}
      dueDate={dueDate}
      projectMode={projectMode}
      onOpenTab={onSelectTab}
    />
  );
}

function CompareVersions({
  versions,
  renderHeader,
  ...props
}: {
  projectId: string;
  accountId: string;
  projectMode?: ProjectMode;
  tab: DesignTab;
  dueDate?: string;
  versions: DesignHistorySessions;
  renderHeader?: (slots: HistoryHeaderSlots) => ReactNode;
}) {
  const { t } = useI18n();
  const [ranges, setRanges] = useState(() => ({
    readme: { from: 1, to: versions.readme.length },
    diagram: { from: 1, to: versions.diagram.length },
  }));
  const [committedRanges, setCommittedRanges] = useState(() => ({
    readme: { from: 1, to: versions.readme.length },
    diagram: { from: 1, to: versions.diagram.length },
  }));
  const [highlight, setHighlight] = useState(true);
  const [includeLayout, setIncludeLayout] = useState(false);
  const [syncScope, setSyncScope] = useState(true);
  const [diagramScopes, setDiagramScopes] = useState({ left: "", right: "" });
  const leftPaneId = useId();
  const rightPaneId = useId();
  const { tab } = props;
  const entries = versions[tab];
  const labels = useMemo(() => editorLabels(versions.sessions, versions.members), [versions]);
  const total = entries.length;
  const singleSessionCompare =
    total === 1 && (entries[0].firstVersion ?? entries[0].version) < entries[0].version;
  const canCompare = total > 1 || singleSessionCompare;
  const { from, to } = ranges[tab];
  const committedRange = committedRanges[tab];
  const fromVersion = singleSessionCompare
    ? entries[0].firstVersion
    : (entries[committedRange.from - 1]?.version ?? 0);
  const toVersion = singleSessionCompare
    ? entries[0].version
    : total > 1
      ? entries[committedRange.to - 1].version
      : 0;
  useEffect(() => {
    if (committedRange.from === from && committedRange.to === to) return;
    const timer = setTimeout(() => {
      setCommittedRanges((previous) => ({ ...previous, [tab]: { from, to } }));
    }, 120);
    return () => clearTimeout(timer);
  }, [committedRange.from, committedRange.to, from, tab, to]);
  const start = useVersion(props.projectId, props.accountId, fromVersion, props.projectMode);
  const end = useVersion(
    props.projectId,
    props.accountId,
    canCompare ? toVersion : 0,
    props.projectMode,
  );
  const left = start.data;
  const right = end.data;
  const diff = useMemo(() => {
    if (!highlight || !left || !right || !canCompare) return null;
    if (tab === "readme") {
      const text = compareReadmes(left.designDoc, right.designDoc);
      return { text, identical: !text.removed.length && !text.added.length };
    }
    return { model: compareC4(left.model, right.model, { includeLayout }) };
  }, [highlight, includeLayout, left, right, tab, canCompare]);

  function selectRange(nextFrom: number, nextTo: number) {
    setRanges((previous) => ({ ...previous, [tab]: { from: nextFrom, to: nextTo } }));
    const nextFromVersion = singleSessionCompare
      ? entries[0].firstVersion
      : (entries[nextFrom - 1]?.version ?? 0);
    const nextToVersion = singleSessionCompare
      ? entries[0].version
      : total > 1
        ? (entries[nextTo - 1]?.version ?? 0)
        : 0;
    const fromReady =
      !nextFromVersion ||
      Boolean(getCachedDesignVersion(props.projectId, props.accountId, nextFromVersion));
    const toReady =
      !canCompare ||
      !nextToVersion ||
      Boolean(getCachedDesignVersion(props.projectId, props.accountId, nextToVersion));
    if (fromReady && toReady) {
      setCommittedRanges((previous) => ({ ...previous, [tab]: { from: nextFrom, to: nextTo } }));
    }
  }

  function navigateScope(side: "left" | "right", nextScopeId: string) {
    setDiagramScopes((previous) =>
      syncScope ? { left: nextScopeId, right: nextScopeId } : { ...previous, [side]: nextScopeId },
    );
  }

  function describeEndpoint(
    id: string,
    baseline: boolean,
    session: SessionDocument,
    snapshot: DesignVersion | null | undefined,
    displayVersion: number,
  ): EndpointMeta {
    const singleBaseline = singleSessionCompare && baseline;
    const text = singleBaseline
      ? t("history.version", { version: displayVersion })
      : t("history.versionWithEdits", { version: displayVersion, count: session.count });
    const isLate = Boolean(
      props.dueDate &&
      isWorkspaceLate(
        props.dueDate,
        singleSessionCompare ? (snapshot?.editedAt ?? session.endedAt) : session.endedAt,
      ),
    );
    return { id, text, isLate };
  }

  function formatTooltipTime(
    versionNumber: number,
    startTs: number,
    endTs: number,
    isLate: boolean,
  ): string {
    const startText = formatTaipeiDateTime(startTs);
    const endText = formatTaipeiDateTime(endTs);
    const timeRange = startText === endText ? startText : `${startText} – ${endText}`;
    const base = `${t("history.version", { version: versionNumber })} · ${timeRange} (UTC+8)`;
    return isLate ? `${base} · ${t("workspace.groupLate")}` : base;
  }

  const sharedScope = diagramScopes.right || diagramScopes.left;
  const leftScope = syncScope ? sharedScope : diagramScopes.left;
  const rightScope = syncScope ? sharedScope : diagramScopes.right;
  const document = tab === "readme" ? t("c4.designDoc") : "C4 Model";

  if (!total) {
    return renderHistoryLayout(
      tab,
      <Card as="section" padded>
        <EmptyState>
          {t(props.projectMode === "personal" ? "history.studentEmpty" : "history.empty", {
            document,
          })}
        </EmptyState>
      </Card>,
      renderHeader,
    );
  }

  const leftSession = singleSessionCompare ? entries[0] : entries[from - 1];
  const rightSession = singleSessionCompare ? entries[0] : entries[to - 1];
  function editorName(position: number) {
    if (props.projectMode !== "group") return;
    const editor = entries[position - 1].editor;
    return editor ? labels.get(editor.id) : t("history.members.unknown");
  }
  const leftMeta = describeEndpoint(
    leftPaneId,
    true,
    leftSession,
    left,
    singleSessionCompare ? fromVersion : from,
  );
  const rightMeta = describeEndpoint(
    rightPaneId,
    false,
    rightSession,
    right,
    singleSessionCompare ? toVersion : to,
  );

  const stops: TrackStop[] = singleSessionCompare
    ? [
        {
          stop: 1,
          tooltip: formatTooltipTime(
            fromVersion,
            left?.editedAt ?? leftSession.startedAt,
            left?.editedAt ?? leftSession.startedAt,
            leftMeta.isLate,
          ),
        },
        {
          stop: 2,
          tooltip: formatTooltipTime(
            toVersion,
            right?.editedAt ?? rightSession.endedAt,
            right?.editedAt ?? rightSession.endedAt,
            rightMeta.isLate,
          ),
        },
      ]
    : entries.map((entry, idx) => {
        const displayVersion = idx + 1;
        const isLate = Boolean(props.dueDate && isWorkspaceLate(props.dueDate, entry.endedAt));
        return {
          stop: displayVersion,
          tooltip: formatTooltipTime(displayVersion, entry.startedAt, entry.endedAt, isLate),
        };
      });

  const diffLegend = diff?.text ? (
    diff.identical ? (
      <Chip variant="neutral" role="status">
        {t("history.identical")}
      </Chip>
    ) : (
      <span role="status" className="inline-flex flex-wrap items-center gap-1.5 text-xs">
        <C4ChangeBadge kind="removed" showSymbol />
        <C4ChangeBadge kind="added" showSymbol />
      </span>
    )
  ) : diff?.model ? (
    diff.model.identical ? (
      <Chip variant="neutral" role="status">
        {t("history.identical")}
      </Chip>
    ) : diff.model.layoutOnly ? (
      <Chip variant="neutral" role="status">
        {t("history.layoutOnlyChanges")}
      </Chip>
    ) : (
      <span role="status" className="inline-flex flex-wrap items-center gap-1.5 text-xs">
        <C4ChangeBadge kind="added" showSymbol />
        <C4ChangeBadge kind="modified" showSymbol />
        <C4ChangeBadge kind="removed" showSymbol />
      </span>
    )
  ) : null;

  const toolbarActions = canCompare ? (
    <>
      {diffLegend}
      <Button
        size="sm"
        variant={highlight ? "tonal" : "outlined"}
        icon={GitCompareArrows}
        aria-pressed={highlight}
        onClick={() => setHighlight((value) => !value)}
      >
        {t("history.highlight")}
      </Button>
      {tab === "diagram" && highlight && (
        <Button
          size="sm"
          variant={includeLayout ? "tonal" : "outlined"}
          icon={Move}
          aria-pressed={includeLayout}
          onClick={() => setIncludeLayout((value) => !value)}
        >
          {t("history.includeLayout")}
        </Button>
      )}
      {tab === "diagram" && (
        <Button
          size="sm"
          variant={syncScope ? "tonal" : "outlined"}
          icon={Link2}
          aria-pressed={syncScope}
          onClick={() =>
            setSyncScope((value) => {
              const next = !value;
              if (next) {
                setDiagramScopes((scopes) => {
                  const target = scopes.right || scopes.left;
                  return { left: target, right: target };
                });
              }
              return next;
            })
          }
        >
          {t("history.syncLevels")}
        </Button>
      )}
    </>
  ) : null;

  const rangeBar = (
    <VersionRangeBar
      total={total}
      from={from}
      to={to}
      canCompare={canCompare}
      stops={stops}
      leftMeta={leftMeta}
      rightMeta={rightMeta}
      rightFallbackId={rightPaneId}
      rightFallbackLabel={t("history.to")}
      onChange={selectRange}
    />
  );

  return renderHistoryLayout(
    tab,
    <section className="grid grid-cols-[repeat(2,minmax(17rem,1fr))] items-start gap-5 sm:gap-6 overflow-x-auto p-1">
      <VersionPane
        paneId={leftPaneId}
        editorName={editorName(committedRange.from)}
        tab={props.tab}
        result={start}
        textChanges={diff?.text?.removed}
        modelChanges={diff?.model?.left}
        baseline
        paneScopeId={leftScope}
        peerNodes={right?.model.nodes}
        onNavigateScope={(id) => navigateScope("left", id)}
      />
      {!canCompare ? (
        <Card as="section" padded aria-labelledby={rightPaneId} className="min-w-0">
          <EmptyState>{t("history.singleSession", { document })}</EmptyState>
        </Card>
      ) : (
        <VersionPane
          paneId={rightPaneId}
          editorName={editorName(committedRange.to)}
          tab={props.tab}
          result={end}
          textChanges={diff?.text?.added}
          modelChanges={diff?.model?.right}
          baseline={false}
          paneScopeId={rightScope}
          peerNodes={left?.model.nodes}
          onNavigateScope={(id) => navigateScope("right", id)}
        />
      )}
    </section>,
    renderHeader,
    { toolbarActions, rangeBar },
  );
}

export function DesignHistory(props: HistoryProps) {
  const { t } = useI18n();
  const mode = props.projectMode ?? (props.accountId.startsWith("group-") ? "group" : "personal");
  const result = useAsyncLoad(
    (signal) => loadDesignSessions(props.projectId, props.accountId, signal, mode),
    { key: JSON.stringify([props.projectId, props.accountId]), enabled: props.tab !== "analysis" },
  );
  if (props.tab === "analysis") {
    return renderHistoryLayout("analysis", null, props.renderHeader);
  }
  if (result.error) {
    return renderHistoryLayout(
      props.tab,
      <HistoryError retry={result.reload} />,
      props.renderHeader,
    );
  }
  if (!result.data) {
    return renderHistoryLayout(
      props.tab,
      <LoadingPanel label={t("common.loading")} />,
      props.renderHeader,
    );
  }
  if (props.tab === "dashboard") {
    return renderHistoryLayout(
      props.tab,
      <DashboardContainer
        projectId={props.projectId}
        accountId={props.accountId}
        projectMode={mode}
        versions={result.data}
        dueDate={props.dueDate}
        onSelectTab={props.onSelectTab}
      />,
      props.renderHeader,
    );
  }
  return (
    <CompareVersions
      projectId={props.projectId}
      accountId={props.accountId}
      projectMode={mode}
      tab={props.tab}
      dueDate={props.dueDate}
      versions={result.data}
      renderHeader={props.renderHeader}
    />
  );
}
