import { useI18n } from "@modules/i18n";

import { C4_CHANGE_SYMBOLS, type C4Change, type SubtreeChanges } from "../model/types";

/** Renders a semantic change badge (`added` / `removed` / `modified`) with optional symbol prefix. */
export function C4ChangeBadge({
  kind,
  showSymbol = false,
}: {
  kind: C4Change;
  showSymbol?: boolean;
}) {
  const { t } = useI18n();
  return (
    <span className="history-change-badge" data-change={kind}>
      {showSymbol ? `${C4_CHANGE_SYMBOLS[kind]} ${t(`history.${kind}`)}` : t(`history.${kind}`)}
    </span>
  );
}

/** Renders compact `+ / Δ / −` subtree change count pills for nested C4 changes. */
export function C4SubtreePills({ counts }: { counts: SubtreeChanges }) {
  return (
    <>
      {counts.added > 0 && (
        <span className="history-nested-pill" data-nested-change="added">
          {`${C4_CHANGE_SYMBOLS.added}${counts.added}`}
        </span>
      )}
      {counts.modified > 0 && (
        <span className="history-nested-pill" data-nested-change="modified">
          {`${C4_CHANGE_SYMBOLS.modified}${counts.modified}`}
        </span>
      )}
      {counts.removed > 0 && (
        <span className="history-nested-pill" data-nested-change="removed">
          {`${C4_CHANGE_SYMBOLS.removed}${counts.removed}`}
        </span>
      )}
    </>
  );
}
