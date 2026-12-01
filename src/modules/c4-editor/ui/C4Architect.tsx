import { LoadingPanel } from "@shared/ui";
import { lazy, Suspense, useState, type ReactNode } from "react";

import { useC4Editor } from "../hooks/useC4Editor";
import type { C4Graph } from "../model/modelHistory";
import type { C4ArchitectProps } from "../model/types";
import { DesignDocument } from "./DesignDocument";

const C4Diagram = lazy(() =>
  import("./C4Diagram").then((module) => ({
    default: module.C4Diagram,
  })),
);

export function C4Architect(
  props: C4ArchitectProps & {
    active?: boolean;
    embeddedCanvasId?: string;
    hideMiniMap?: boolean;
    hideHelp?: boolean;
    renderLevelSummary?: (level: C4Graph) => ReactNode;
  },
) {
  const {
    active = true,
    designDoc = "",
    onChangeDesignDoc,
    readOnly,
    emptyReadOnlyMessage,
  } = props;
  const editor = useC4Editor(props);
  const { t, designTab, readmeMode, setReadmeMode } = editor;
  const [diagramVisited, setDiagramVisited] = useState(() => active && designTab === "diagram");
  if (active && designTab === "diagram" && !diagramVisited) {
    setDiagramVisited(true);
  }
  return designTab === "readme" ? (
    <DesignDocument
      designDoc={designDoc}
      onChangeDesignDoc={onChangeDesignDoc}
      readmeMode={readmeMode}
      setReadmeMode={setReadmeMode}
      readOnly={readOnly}
      emptyReadOnlyMessage={emptyReadOnlyMessage}
    />
  ) : active || diagramVisited ? (
    <Suspense fallback={<LoadingPanel label={t("common.loading")} />}>
      <C4Diagram
        editor={editor}
        embeddedCanvasId={props.embeddedCanvasId}
        hideMiniMap={props.hideMiniMap}
        hideHelp={props.hideHelp}
      />
      {props.renderLevelSummary?.({
        nodes: editor.visible,
        relationships: editor.visibleRelationships,
      })}
    </Suspense>
  ) : (
    <LoadingPanel label={t("common.loading")} />
  );
}
