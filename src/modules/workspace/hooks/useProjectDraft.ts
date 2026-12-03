import { createC4History, reduceC4History, type C4HistoryAction } from "@modules/c4-editor";
import type { PersonalWorkspace } from "@modules/workspace-model";
import { useRef, useState } from "react";

import { sameWorkspaceValue } from "../model/mergeWorkspace";

export function useProjectDraft(
  initialDraft: PersonalWorkspace | null,
  record?: (change: Partial<PersonalWorkspace>, group?: symbol) => void,
) {
  const [history, setHistory] = useState(() => createC4History(initialDraft?.model));
  const current = useRef(history);
  const [designDoc, setDoc] = useState(initialDraft?.designDoc ?? "");
  const docLength = useRef(initialDraft?.designDoc.length ?? 0);
  const docGroup = useRef<{ symbol: symbol; lastAt: number } | null>(null);
  function setDesignDoc(value: string) {
    const now = Date.now();
    const delta = Math.abs(value.length - docLength.current);
    docLength.current = value.length;
    let group: symbol | undefined;
    if (value.length > 0 && delta < 200) {
      const symbol =
        docGroup.current && now - docGroup.current.lastAt < 3000
          ? docGroup.current.symbol
          : Symbol();
      docGroup.current = { symbol, lastAt: now };
      group = symbol;
    } else {
      docGroup.current = null;
    }
    record?.({ designDoc: value }, group);
    setDoc(value);
  }
  function dispatchModel(action: C4HistoryAction) {
    // Capture each editor action even when React batches several into one render.
    const next = reduceC4History(current.current, action);
    if (next === current.current) return;
    current.current = next;
    record?.(
      { model: { format: "cap-c4", version: 1, ...next.present } },
      action.type === "edit" ? action.group : undefined,
    );
    setHistory(next);
  }
  function applyRemote(next: PersonalWorkspace, previous: PersonalWorkspace) {
    if (next.designDoc !== previous.designDoc) {
      docLength.current = next.designDoc.length;
      docGroup.current = null;
      setDoc(next.designDoc);
    }
    if (!sameWorkspaceValue(next.model, previous.model)) {
      current.current = createC4History(next.model);
      setHistory(current.current);
    }
  }
  return { history, dispatchModel, designDoc, setDesignDoc, applyRemote };
}
