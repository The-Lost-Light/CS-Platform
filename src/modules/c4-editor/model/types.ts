import type { C4History, C4HistoryAction } from "./modelHistory";

export type DesignTab = "readme" | "diagram";

export type C4Change = "added" | "removed" | "modified";
export interface SubtreeChanges {
  added: number;
  modified: number;
  removed: number;
}
export interface C4Highlights {
  nodes: ReadonlyMap<string, { kind: C4Change }>;
  relationships: ReadonlyMap<string, { kind: C4Change }>;
  subtrees?: ReadonlyMap<string, SubtreeChanges>;
}

export type C4ArchitectProps = {
  history: C4History;
  dispatchModel: (action: C4HistoryAction) => void;
  designDoc: string;
  onChangeDesignDoc: (doc: string) => void;
  designTab: DesignTab;
  onChangeDesignTab: (tab: DesignTab) => void;
  importing?: boolean;
  importRevision?: number;
  readOnly?: boolean;
  emptyReadOnlyMessage?: string;
  highlights?: C4Highlights;
  scopeId?: string;
  onNavigate?: (scopeId: string) => void;
};
