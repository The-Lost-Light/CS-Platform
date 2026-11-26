import { canExploreC4Node, type C4File, type C4Node, type C4Relationship } from "@modules/c4-model";
import { useI18n, type MessageKey } from "@modules/i18n";

import type { ModelChanges } from "../model/c4Diff";

const fieldLabels = {
  label: "c4.name",
  kind: "history.kind",
  category: "history.category",
  description: "c4.responsibilities",
  technology: "c4.technology",
  parentId: "history.parent",
  x: "history.x",
  y: "history.y",
  width: "history.width",
  height: "history.height",
  source: "history.source",
  target: "history.target",
} as const satisfies Record<
  Exclude<keyof (C4Node & C4Relationship), "id" | "boundary">,
  MessageKey
>;

export function ModelSummary({
  level,
  allNodes,
  changes,
  onNavigate,
}: {
  level: Pick<C4File, "nodes" | "relationships">;
  allNodes: C4Node[];
  changes?: ModelChanges;
  onNavigate?: (scopeId: string) => void;
}) {
  const { t } = useI18n();
  const nodes = changes ? level.nodes.filter((node) => changes.nodes.has(node.id)) : level.nodes;
  const relationships = changes
    ? level.relationships.filter((edge) => changes.relationships.has(edge.id))
    : level.relationships;
  const nestedNodes = changes
    ? level.nodes.filter(
        (node) => changes.subtrees.has(node.id) && canExploreC4Node(allNodes, node.id),
      )
    : [];
  const nestedSection = nestedNodes.length > 0 && (
    <div>
      <h4 className="font-semibold">
        {t("history.nestedChangesHeading", { count: nestedNodes.length })}
      </h4>
      <ul className="mt-2 flex flex-wrap gap-2">
        {nestedNodes.map((node) => {
          const counts = changes!.subtrees.get(node.id)!;
          return (
            <li key={node.id}>
              <button
                type="button"
                onClick={() => onNavigate?.(node.id)}
                className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-outline-subtle bg-surface-sunken px-2.5 py-1 text-xs font-medium text-on-surface hover:bg-surface-hover cursor-pointer"
              >
                <span>{node.label || node.id}</span>
                {counts.added > 0 && (
                  <span className="history-nested-pill" data-nested-change="added">
                    {`+${counts.added}`}
                  </span>
                )}
                {counts.modified > 0 && (
                  <span className="history-nested-pill" data-nested-change="modified">
                    {`Δ${counts.modified}`}
                  </span>
                )}
                {counts.removed > 0 && (
                  <span className="history-nested-pill" data-nested-change="removed">
                    {`−${counts.removed}`}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
  if (changes && !nodes.length && !relationships.length) {
    return (
      <div className="space-y-3">
        <p role="status" className="text-sm text-on-muted">
          {t("history.noLevelChanges")}
        </p>
        {nestedSection}
      </div>
    );
  }
  const labels = new Map(allNodes.map((node) => [node.id, node.label || node.id]));
  function items(visible: (C4Node | C4Relationship)[], group: "nodes" | "relationships") {
    const heading =
      group === "nodes"
        ? changes
          ? "history.changedNodes"
          : "history.nodes"
        : changes
          ? "history.changedEdges"
          : "history.edges";
    return (
      <div>
        <h4 className="font-semibold">{t(heading, { count: visible.length })}</h4>
        <ul className="space-y-2">
          {visible.map((element) => {
            const change = changes?.[group].get(element.id);
            const details =
              change && "boundary" in element ? { ...element, boundary: undefined } : element;
            const title =
              "kind" in element
                ? `${element.parentId ? labels.get(element.parentId) + " › " : ""}${labels.get(element.id)} · ${element.kind}`
                : `${labels.get(element.source)} → ${labels.get(element.target)} · ${element.label}`;
            return (
              <li key={element.id}>
                <details>
                  <summary className="cursor-pointer wrap-break-word">
                    {change && (
                      <span className="history-change-badge" data-change={change.kind}>
                        {t(`history.${change.kind}`)}
                      </span>
                    )}
                    {title}
                  </summary>
                  <pre className="whitespace-pre-wrap break-all text-xs">
                    {JSON.stringify(details, null, 2)}
                  </pre>
                </details>
                {change && change.fields.length > 0 && (
                  <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 pl-4 text-sm">
                    {change.fields.map(({ field, value }) => (
                      <div key={field} className="contents">
                        <dt className="text-on-muted">{t(fieldLabels[field])}</dt>
                        <dd className="whitespace-pre-wrap wrap-anywhere">
                          {(field === "source" || field === "target" || field === "parentId") &&
                          labels.has(value) &&
                          labels.get(value) !== value
                            ? `${labels.get(value)} (${value})`
                            : value || "—"}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {items(nodes, "nodes")}
      {items(relationships, "relationships")}
      {nestedSection}
    </div>
  );
}
