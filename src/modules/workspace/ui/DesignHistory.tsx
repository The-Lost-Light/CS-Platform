import { C4Architect, createC4History, type DesignTab } from "@modules/c4-editor";
import { c4Drilldown, canExploreC4Node, type C4Node } from "@modules/c4-model";
import { useI18n } from "@modules/i18n";
import { formatTaipeiDateTime } from "@modules/projects";
import { Button, Card, EmptyState, FeedbackBanner, IconButton, LoadingPanel } from "@shared/ui";
import { useAsyncLoad } from "@shared/useAsyncLoad";
import { ChevronLeft, ChevronRight, GitCompareArrows, Layers, Link2, Move } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { compareC4, type ModelChanges } from "../model/c4Diff";
import { compareReadmes, type TextRange } from "../model/readmeDiff";
import {
  loadDesignSessions,
  loadDesignVersion,
  type ComparisonVersion,
} from "../services/workspaceApi";
import { ModelSummary } from "./ModelSummary";
import { ReadmeComparison } from "./ReadmeComparison";

const LEVEL_NAMES = ["Container", "Component", "Code"] as const;

function HistoryError({ retry }: { retry: () => void }) {
  const { t } = useI18n();
  return (
    <FeedbackBanner kind="error" action={<Button onClick={retry}>{t("auth.retry")}</Button>}>
      {t("history.error")}
    </FeedbackBanner>
  );
}

type HistoryProps = { projectId: string; accountId: string; tab: DesignTab };

function useVersion(projectId: string, accountId: string, version: number) {
  return useAsyncLoad((signal) => loadDesignVersion(projectId, accountId, version, signal), {
    key: JSON.stringify([projectId, accountId, version]),
    enabled: version > 0,
  });
}

function MissingScopeView({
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
    <div className="space-y-3">
      <div className="flex items-center gap-2.5 rounded-xl border border-outline-subtle bg-surface-sunken px-4 py-3">
        <Layers className="w-4 h-4 shrink-0 text-primary" aria-hidden="true" />
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap py-0.5 text-xs"
        >
          <button type="button" onClick={() => onNavigate("")} className="ui-breadcrumb-pill">
            C1 · Context
          </button>
          {peerPath.map((node, index) => (
            <span key={node.id} className="flex shrink-0 items-center gap-1.5">
              <ChevronRight className="w-3.5 h-3.5 text-on-subtle" aria-hidden="true" />
              <button
                type="button"
                onClick={() => onNavigate(node.id)}
                aria-current={node.id === scopeId ? "page" : undefined}
                className="ui-breadcrumb-pill"
              >
                C{index + 2} · {LEVEL_NAMES[index]}
              </button>
            </span>
          ))}
        </nav>
      </div>
      <EmptyState>
        {missingName
          ? t("history.missingScope", { name: missingName })
          : t("history.missingScopeGeneric")}
      </EmptyState>
    </div>
  );
}

function VersionPane({
  tab,
  result,
  textChanges,
  modelChanges,
  version,
  session,
  min,
  max,
  baseline,
  singleSessionRole,
  paneScopeId,
  peerNodes,
  onNavigateScope,
  onChange,
}: {
  tab: DesignTab;
  result: ReturnType<typeof useVersion>;
  textChanges?: TextRange[];
  modelChanges?: ModelChanges;
  version: number;
  session: ComparisonVersion;
  min: number;
  max: number;
  baseline: boolean;
  singleSessionRole?: "start" | "end";
  paneScopeId: string;
  peerNodes?: C4Node[];
  onNavigateScope: (scopeId: string) => void;
  onChange: (value: number) => void;
}) {
  const { t } = useI18n();
  const label = singleSessionRole
    ? t(singleSessionRole === "start" ? "history.sessionStart" : "history.sessionEnd")
    : t(baseline ? "history.from" : "history.to");
  const paneId = useId();
  const start = formatTaipeiDateTime(session.startedAt);
  const end = formatTaipeiDateTime(session.endedAt);
  const snapshot = result.data;
  const subtitle = singleSessionRole
    ? (() => {
        const timestamp = snapshot
          ? formatTaipeiDateTime(snapshot.editedAt)
          : singleSessionRole === "start"
            ? start
            : end;
        return singleSessionRole === "end"
          ? `${timestamp} (UTC+8) · ${t("history.editCount", { count: session.count })}`
          : `${timestamp} (UTC+8)`;
      })()
    : `${start === end ? start : `${start} – ${end}`} (UTC+8) · ${t("history.editCount", { count: session.count })}`;
  const missingScope =
    tab === "diagram" &&
    Boolean(snapshot) &&
    paneScopeId !== "" &&
    !canExploreC4Node(snapshot!.model.nodes, paneScopeId);

  return (
    <Card as="section" aria-labelledby={paneId} className="min-w-0 p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 id={paneId} className="font-bold">
          {label}
        </h3>
        <span className="font-mono text-sm">{t("history.version", { version })}</span>
      </div>
      {!singleSessionRole && (
        <div className="flex items-center gap-2">
          <IconButton
            icon={ChevronLeft}
            label={t("history.previous", { label })}
            disabled={version <= min}
            onClick={() => onChange(version - 1)}
          />
          <input
            aria-label={label}
            type="range"
            min={min}
            max={max}
            value={version}
            disabled={min === max}
            onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
            className="w-full accent-primary"
          />
          <IconButton
            icon={ChevronRight}
            label={t("history.next", { label })}
            disabled={version >= max}
            onClick={() => onChange(version + 1)}
          />
        </div>
      )}
      <p className="text-xs text-on-muted">{subtitle}</p>
      {result.error ? (
        <HistoryError retry={result.reload} />
      ) : !snapshot ? (
        <LoadingPanel label={t("common.loading")} />
      ) : tab === "readme" ? (
        <ReadmeComparison
          source={snapshot.designDoc}
          ranges={textChanges}
          side={baseline ? "removed" : "added"}
        />
      ) : missingScope ? (
        <MissingScopeView
          scopeId={paneScopeId}
          peerNodes={peerNodes}
          onNavigate={onNavigateScope}
        />
      ) : (
        <C4Architect
          embeddedCanvasId={`${paneId}-canvas`}
          importRevision={snapshot.version}
          scopeId={paneScopeId}
          onNavigate={onNavigateScope}
          highlights={modelChanges}
          renderLevelSummary={(level) => (
            <ModelSummary
              level={level}
              allNodes={snapshot.model.nodes}
              changes={modelChanges}
              onNavigate={onNavigateScope}
            />
          )}
          history={createC4History(snapshot.model)}
          designDoc={snapshot.designDoc}
          designTab="diagram"
          readOnly
          dispatchModel={() => {}}
          onChangeDesignDoc={() => {}}
          onChangeDesignTab={() => {}}
        />
      )}
    </Card>
  );
}

function CompareVersions({
  versions,
  ...props
}: HistoryProps & { versions: Record<DesignTab, ComparisonVersion[]> }) {
  const { t } = useI18n();
  const [ranges, setRanges] = useState(() => ({
    readme: { from: 1, to: versions.readme.length },
    diagram: { from: 1, to: versions.diagram.length },
  }));
  const [highlight, setHighlight] = useState(true);
  const [includeLayout, setIncludeLayout] = useState(false);
  const [syncScope, setSyncScope] = useState(true);
  const [diagramScopes, setDiagramScopes] = useState({ left: "", right: "" });
  const { tab } = props;
  const entries = versions[tab];
  const total = entries.length;
  const singleSessionCompare =
    total === 1 && (entries[0].firstVersion ?? entries[0].version) < entries[0].version;
  const canCompare = total > 1 || singleSessionCompare;
  const { from, to } = ranges[tab];
  const fromVersion = singleSessionCompare
    ? entries[0].firstVersion
    : (entries[from - 1]?.version ?? 0);
  const toVersion = singleSessionCompare
    ? entries[0].version
    : total > 1
      ? entries[to - 1].version
      : 0;
  const start = useVersion(props.projectId, props.accountId, fromVersion);
  const end = useVersion(props.projectId, props.accountId, canCompare ? toVersion : 0);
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
  function select(side: "from" | "to", value: number) {
    setRanges((previous) => ({ ...previous, [tab]: { ...previous[tab], [side]: value } }));
  }
  function navigateScope(side: "left" | "right", nextScopeId: string) {
    setDiagramScopes((previous) =>
      syncScope ? { left: nextScopeId, right: nextScopeId } : { ...previous, [side]: nextScopeId },
    );
  }
  const sharedScope = diagramScopes.right || diagramScopes.left;
  const leftScope = syncScope ? sharedScope : diagramScopes.left;
  const rightScope = syncScope ? sharedScope : diagramScopes.right;
  const document = tab === "readme" ? "README.md" : "C4 Model";
  if (!total)
    return (
      <Card as="section" className="p-6">
        {t("history.empty", { document })}
      </Card>
    );
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{t("history.heading", { document, total })}</h2>
        {canCompare && (
          <div className="flex flex-wrap items-center gap-2">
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
          </div>
        )}
      </div>
      {diff?.text && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-on-muted">
          {diff.identical ? (
            t("history.identical")
          ) : (
            <>
              <span className="history-change-badge" data-change="removed">
                − {t("history.removed")}
              </span>
              <span className="history-change-badge" data-change="added">
                + {t("history.added")}
              </span>
            </>
          )}
        </p>
      )}
      {diff?.model && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-on-muted">
          {diff.model.identical ? (
            t("history.identical")
          ) : diff.model.layoutOnly ? (
            t("history.layoutOnlyChanges")
          ) : (
            <>
              <span className="history-change-badge" data-change="added">
                + {t("history.added")}
              </span>
              <span className="history-change-badge" data-change="modified">
                Δ {t("history.modified")}
              </span>
              <span className="history-change-badge" data-change="removed">
                − {t("history.removed")}
              </span>
            </>
          )}
        </p>
      )}
      <div className="grid grid-cols-[repeat(2,minmax(17rem,1fr))] items-start gap-4 overflow-x-auto p-1">
        <VersionPane
          tab={props.tab}
          result={start}
          textChanges={diff?.text?.removed}
          modelChanges={diff?.model?.left}
          baseline
          singleSessionRole={singleSessionCompare ? "start" : undefined}
          version={singleSessionCompare ? fromVersion : from}
          session={singleSessionCompare ? entries[0] : entries[from - 1]}
          min={1}
          max={to}
          paneScopeId={leftScope}
          peerNodes={right?.model.nodes}
          onNavigateScope={(id) => navigateScope("left", id)}
          onChange={(value) => select("from", value)}
        />
        {!canCompare ? (
          <Card as="section" className="min-w-0 p-4 sm:p-5 space-y-4">
            <h3 className="font-bold">{t("history.to")}</h3>
            <EmptyState>{t("history.singleSession", { document })}</EmptyState>
          </Card>
        ) : (
          <VersionPane
            tab={props.tab}
            result={end}
            textChanges={diff?.text?.added}
            modelChanges={diff?.model?.right}
            baseline={false}
            singleSessionRole={singleSessionCompare ? "end" : undefined}
            version={singleSessionCompare ? toVersion : to}
            session={singleSessionCompare ? entries[0] : entries[to - 1]}
            min={from}
            max={total}
            paneScopeId={rightScope}
            peerNodes={left?.model.nodes}
            onNavigateScope={(id) => navigateScope("right", id)}
            onChange={(value) => select("to", value)}
          />
        )}
      </div>
    </section>
  );
}

export function DesignHistory(props: HistoryProps) {
  const { t } = useI18n();
  const result = useAsyncLoad(
    (signal) => loadDesignSessions(props.projectId, props.accountId, signal),
    { key: JSON.stringify([props.projectId, props.accountId]) },
  );
  if (result.error) return <HistoryError retry={result.reload} />;
  if (!result.data) return <LoadingPanel label={t("common.loading")} />;
  return <CompareVersions {...props} versions={result.data} />;
}
