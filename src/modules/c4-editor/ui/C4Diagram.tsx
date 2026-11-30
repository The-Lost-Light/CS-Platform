import type { C4Node } from "@modules/c4-model";
import { Button, Card, CardHeader, IconBadge, Menu, MenuItem } from "@shared/ui";
import { Background, Controls, MiniMap } from "@xyflow/react";
import { ChevronRight, HelpCircle, Layers, Pencil, Plus, Redo2, Trash2, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { C4Editor } from "../hooks/useC4Editor";
import { C4Canvas, nodeTypes } from "./C4Canvas";
import { C4Inspector } from "./C4Inspector";

const levelNames = ["Container", "Component", "Code"] as const;

/** Shared C4 hierarchy breadcrumb navigation (C1..C4). */
export function C4Breadcrumb({
  path,
  activeScopeId,
  onNavigate,
}: {
  path: C4Node[];
  activeScopeId: string;
  onNavigate: (scopeId: string) => void;
}) {
  return (
    <div className="flex min-w-48 flex-1 items-center gap-2.5">
      <IconBadge icon={Layers} size="xs" />
      <nav
        aria-label="Breadcrumb"
        className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap py-0.5 text-xs"
      >
        <button
          type="button"
          onClick={() => onNavigate("")}
          aria-current={!activeScopeId ? "page" : undefined}
          className="ui-breadcrumb-pill"
        >
          C1 · Context
        </button>
        {path.map((node, index) => (
          <span key={node.id} className="flex shrink-0 items-center gap-1.5">
            <ChevronRight className="w-3.5 h-3.5 text-on-subtle" aria-hidden="true" />
            <button
              type="button"
              onClick={() => onNavigate(node.id)}
              aria-current={node.id === activeScopeId ? "page" : undefined}
              className="ui-breadcrumb-pill"
            >
              C{index + 2} · {levelNames[index]}
            </button>
          </span>
        ))}
      </nav>
    </div>
  );
}

export function C4Diagram({
  editor,
  embeddedCanvasId,
  hideMiniMap = false,
  hideHelp = false,
}: {
  editor: C4Editor;
  embeddedCanvasId?: string;
  hideMiniMap?: boolean;
  hideHelp?: boolean;
}) {
  const {
    t,
    readOnly,
    selected,
    selectedEdge,
    setSelectedId,
    setEdgeId,
    contextMenu,
    setContextMenu,
    select,
    selectEdge,
    drawing,
    flowInstance,
    importRevision,
    scope,
    path,
    visible,
    flowNodes,
    flowEdges,
    navigate,
    remove,
    updateLayout,
    canConnect,
    connect,
    canCreateNode,
    canUndo,
    canRedo,
    stepHistory,
    beginEditGroup,
  } = editor;
  const [interactive, setInteractive] = useState(true);
  function dismissInspector(keep?: { nodeId?: string; edgeId?: string }) {
    if (!keep?.nodeId || keep.nodeId !== selected?.id) {
      setSelectedId("");
    }
    if (!keep?.edgeId || keep.edgeId !== selectedEdge?.id) {
      setEdgeId("");
    }
  }
  function openContextMenu(
    event: {
      preventDefault: () => void;
      stopPropagation: () => void;
      clientX: number;
      clientY: number;
    },
    target: { nodeId?: string; edgeId?: string },
  ) {
    event.preventDefault();
    event.stopPropagation();
    dismissInspector(target);
    drawing.cancelDrawing();
    const rect = canvasRef.current?.getBoundingClientRect();
    setContextMenu({
      ...target,
      x: rect ? event.clientX - rect.left : event.clientX,
      y: rect ? event.clientY - rect.top : event.clientY,
    });
  }
  const helpRef = useRef<HTMLDetailsElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function dismissOverlay(event: PointerEvent) {
      const help = helpRef.current;
      if (help?.open && event.target instanceof Node && !help.contains(event.target)) {
        help.open = false;
      }
      const menu = menuRef.current;
      if (menu && event.target instanceof Node && !menu.contains(event.target)) {
        setContextMenu(null);
      }
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setContextMenu(null);
        drawing.cancelDrawing();
      }
    }
    document.addEventListener("pointerdown", dismissOverlay, true);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOverlay, true);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [drawing, setContextMenu]);

  const Frame = embeddedCanvasId ? "div" : Card;
  return (
    <div
      role={embeddedCanvasId ? undefined : "tabpanel"}
      id={embeddedCanvasId ? undefined : "design-panel-diagram"}
      aria-labelledby={embeddedCanvasId ? undefined : "design-tab-diagram"}
      className="space-y-5"
    >
      <Frame className="overflow-hidden bg-surface-sunken">
        <CardHeader layoutClassName="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
          <C4Breadcrumb path={path} activeScopeId={scope?.id ?? ""} onNavigate={navigate} />
          {(!readOnly || !hideHelp) && (
            <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
              {!readOnly && (
                <>
                  <Button
                    size="sm"
                    variant={drawing.creating ? "primary" : "outlined"}
                    icon={Plus}
                    disabled={!canCreateNode}
                    aria-pressed={drawing.creating}
                    onClick={() => {
                      setContextMenu(null);
                      drawing.toggleCreating();
                    }}
                  >
                    {t("c4.createNode")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outlined"
                    icon={Undo2}
                    disabled={!canUndo}
                    onClick={() => stepHistory("undo")}
                  >
                    {t("c4.undo")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outlined"
                    icon={Redo2}
                    disabled={!canRedo}
                    onClick={() => stepHistory("redo")}
                  >
                    {t("c4.redo")}
                  </Button>
                </>
              )}
              {!hideHelp && (
                <details ref={helpRef} className="relative group">
                  <summary className="ui-btn-outlined bg-surface text-primary border-primary-outline px-3 py-1.5 text-xs list-none [&::-webkit-details-marker]:hidden">
                    <HelpCircle aria-hidden="true" className="w-3.5 h-3.5" />
                    <span>{t("c4.help")}</span>
                  </summary>
                  <div className="ui-menu absolute right-0 top-10 z-30 w-80 max-w-[calc(100vw-3rem)] p-4 space-y-2.5 text-xs text-on-muted">
                    <p className="leading-relaxed">{t("c4.canvasInstructions")}</p>
                    <p className="leading-relaxed">{t("c4.levelsDescription")}</p>
                    <div className="pt-2 border-t border-outline-subtle space-y-1.5">
                      <p className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded border-2"
                          style={{ borderColor: "var(--c4-expandable-border)" }}
                        />
                        {t("c4.expandable")}
                      </p>
                      <p className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded border-2"
                          style={{ borderColor: "var(--c4-leaf-border)" }}
                        />
                        {t("c4.leaf")}
                      </p>
                    </div>
                    <p className="text-[11px] text-on-subtle pt-2 border-t border-outline-subtle">
                      {t("c4.fileHelp")}
                    </p>
                  </div>
                </details>
              )}
            </div>
          )}
        </CardHeader>
        <div className="relative">
          <div
            ref={canvasRef}
            style={{
              height: embeddedCanvasId ? "clamp(16rem, 45vh, 30rem)" : "max(600px, 72vh)",
              overscrollBehavior: "contain",
              position: "relative",
            }}
            className={!readOnly && drawing.creating ? "cursor-crosshair" : undefined}
            onContextMenu={(event) => event.preventDefault()}
            onPointerDownCapture={(event) => {
              if (readOnly) return;
              beginEditGroup();
              drawing.startDrawing(event);
            }}
            onPointerMove={readOnly ? undefined : drawing.previewDrawing}
            onPointerUp={readOnly ? undefined : drawing.finishDrawing}
            onLostPointerCapture={drawing.abortDrawing}
            onPointerCancel={drawing.abortDrawing}
            onMouseDownCapture={(event) => {
              // Cancel browser middle-button autoscroll without stopping React Flow's pan handler.
              if (event.button === 1) event.preventDefault();
            }}
            onAuxClickCapture={(event) => {
              if (event.button === 1) event.preventDefault();
            }}
          >
            <C4Canvas
              id={embeddedCanvasId}
              key={`${importRevision}-${scope?.id || "context"}`}
              nodes={flowNodes}
              edges={flowEdges}
              nodeTypes={nodeTypes}
              elevateNodesOnSelect={false}
              elementsSelectable={false}
              selectNodesOnDrag={false}
              nodesFocusable={false}
              edgesFocusable={false}
              nodesDraggable={!readOnly && interactive}
              nodesConnectable={!readOnly && interactive}
              fitView
              onInit={(instance) => {
                flowInstance.current = instance;
              }}
              panOnDrag={!readOnly && drawing.creating ? [1] : [0, 1]}
              panActivationKeyCode={null}
              minZoom={0.15}
              maxZoom={2}
              onNodeClick={(_, node) => {
                setContextMenu(null);
                if (readOnly) return;
                dismissInspector({ nodeId: node.id });
              }}
              onNodeDoubleClick={(_, node) => {
                setContextMenu(null);
                if (node.type !== "boundary") navigate(node.id);
              }}
              onNodeContextMenu={(event, node) => {
                if (readOnly || node.type === "boundary") {
                  event.preventDefault();
                  event.stopPropagation();
                  setContextMenu(null);
                  dismissInspector();
                  return;
                }
                openContextMenu(event, { nodeId: node.id });
              }}
              zoomOnDoubleClick={false}
              onPaneClick={() => {
                setContextMenu(null);
                dismissInspector();
              }}
              onPaneContextMenu={(event) => {
                event.preventDefault();
                setContextMenu(null);
                dismissInspector();
              }}
              onNodeDragStart={() => setContextMenu(null)}
              onMoveStart={() => setContextMenu(null)}
              onEdgeClick={(_, edge) => {
                setContextMenu(null);
                if (readOnly) return;
                dismissInspector({ edgeId: edge.id });
              }}
              onEdgeContextMenu={(event, edge) => {
                if (readOnly) {
                  event.preventDefault();
                  return;
                }
                openContextMenu(event, { edgeId: edge.id });
              }}
              onNodesChange={updateLayout}
              onDelete={({ nodes, edges }) => {
                if (!readOnly) {
                  remove(
                    nodes.map((node) => node.id),
                    edges.map((edge) => edge.id),
                  );
                }
              }}
              isValidConnection={canConnect}
              onConnect={connect}
            >
              <Background gap={24} color="var(--c4-grid)" />
              <Controls showInteractive={!readOnly} onInteractiveChange={setInteractive} />
              {!hideMiniMap && <MiniMap nodeColor="var(--c4-node-bg)" pannable zoomable />}
            </C4Canvas>
            {!readOnly && drawing.preview && (
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  left: drawing.preview.x,
                  top: drawing.preview.y,
                  width: drawing.preview.width,
                  height: drawing.preview.height,
                  pointerEvents: "none",
                  zIndex: 10,
                }}
                className="border-2 border-dashed border-primary bg-primary/10 rounded-xl"
              />
            )}
          </div>
          {!readOnly && contextMenu && (
            <Menu
              ref={menuRef}
              onContextMenu={(event) => event.preventDefault()}
              style={{
                position: "absolute",
                left: contextMenu.x,
                top: contextMenu.y,
                zIndex: 30,
              }}
              className="min-w-36 p-1.5 space-y-0.5"
            >
              <MenuItem
                icon={Pencil}
                iconClassName="text-primary"
                onClick={() => {
                  if (contextMenu.nodeId) select(contextMenu.nodeId);
                  else if (contextMenu.edgeId) selectEdge(contextMenu.edgeId);
                }}
              >
                <span>{t("c4.edit")}</span>
              </MenuItem>
              <MenuItem
                icon={Trash2}
                tone="danger"
                onClick={() => {
                  if (contextMenu.nodeId) remove([contextMenu.nodeId]);
                  else if (contextMenu.edgeId) remove([], [contextMenu.edgeId]);
                }}
              >
                <span>{t("c4.delete")}</span>
              </MenuItem>
            </Menu>
          )}
          {!readOnly && <C4Inspector editor={editor} />}
        </div>
        {!visible.length && (
          <p className="px-5 py-3.5 text-xs sm:text-sm font-medium text-on-muted bg-surface-sunken border-t border-outline-subtle">
            {t(readOnly ? "c4.emptyLevelReadOnly" : "c4.emptyLevel")}
          </p>
        )}
      </Frame>
    </div>
  );
}
