import { C4ChangeBadge, C4SubtreePills } from "@modules/c4-editor";
import {
  canExploreC4Node,
  toC4NodeMap,
  type C4File,
  type C4Node,
  type C4Relationship,
} from "@modules/c4-model";
import { useI18n, type MessageKey } from "@modules/i18n";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import type { ModelChanges } from "../model/c4Diff";
import { compareReadmes, type TextRange } from "../model/readmeDiff";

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

function formatFieldValue(
  field: keyof typeof fieldLabels,
  value: string,
  labels: Map<string, string>,
) {
  if (!value) return "—";
  if (
    (field === "source" || field === "target" || field === "parentId") &&
    labels.has(value) &&
    labels.get(value) !== value
  ) {
    return `${labels.get(value)} (${value})`;
  }
  return value;
}

function renderInlineText(text: string, ranges: TextRange[], side: "removed" | "added"): ReactNode {
  if (!text) return "—";
  if (!ranges.length) return text;
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < ranges.length; i++) {
    const { start, end } = ranges[i];
    if (cursor < start) parts.push(text.slice(cursor, start));
    const slice = text.slice(start, end);
    parts.push(
      side === "removed" ? (
        <del
          key={i}
          data-change="removed"
          className="rounded-xs bg-danger-container px-1 text-on-danger-container line-through"
        >
          {slice}
        </del>
      ) : (
        <ins
          key={i}
          data-change="added"
          className="rounded-xs bg-success-container px-1 text-on-success-container no-underline"
        >
          {slice}
        </ins>
      ),
    );
    cursor = end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

export function ModelSummary({
  level,
  allNodes,
  peerNodes,
  changes,
  onNavigate,
}: {
  level: Pick<C4File, "nodes" | "relationships">;
  allNodes: C4Node[];
  peerNodes?: C4Node[];
  changes?: ModelChanges;
  onNavigate?: (scopeId: string) => void;
}) {
  const { t } = useI18n();
  const nodes = changes ? level.nodes.filter((node) => changes.nodes.has(node.id)) : level.nodes;
  const relationships = changes
    ? level.relationships.filter((edge) => changes.relationships.has(edge.id))
    : level.relationships;
  const allNodesById = changes ? toC4NodeMap(allNodes) : null;
  const nestedNodes =
    changes && allNodesById
      ? level.nodes.filter(
          (node) => changes.subtrees.has(node.id) && canExploreC4Node(allNodesById, node.id),
        )
      : [];
  const nestedSection = nestedNodes.length > 0 && (
    <div>
      <h4 className="text-xs font-bold tracking-wide text-on-muted">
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
                className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-outline-subtle bg-surface px-3.5 py-1.5 text-xs font-semibold text-on-surface shadow-m3-1 transition-colors hover:border-primary-outline hover:bg-primary-container hover:text-on-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
              >
                <span>{node.label || node.id}</span>
                <C4SubtreePills counts={counts} />
                <ChevronRight aria-hidden="true" className="size-3.5 opacity-70" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
  if (changes && !nodes.length && !relationships.length) {
    return (
      <div className="space-y-3.5">
        <p
          role="status"
          className="rounded-xl border border-dashed border-outline bg-surface-sunken/70 px-4 py-3 text-xs sm:text-sm text-on-muted"
        >
          {t("history.noLevelChanges")}
        </p>
        {nestedSection}
      </div>
    );
  }
  const labels = new Map(
    [...(peerNodes ?? []), ...allNodes].map((node) => [node.id, node.label || node.id]),
  );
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
        <h4 className="text-xs font-bold tracking-wide text-on-muted">
          {t(heading, { count: visible.length })}
        </h4>
        <ul className="mt-2 space-y-2.5">
          {visible.map((element) => {
            const change = changes?.[group].get(element.id);
            const isNode = "kind" in element;
            const title = isNode
              ? `${element.parentId ? labels.get(element.parentId) + " › " : ""}${labels.get(element.id)} · ${element.kind}`
              : `${labels.get(element.source) ?? element.source} → ${labels.get(element.target) ?? element.target} · ${element.label}`;
            return (
              <li
                key={element.id}
                className="rounded-xl border border-outline-subtle bg-surface-sunken px-3.5 py-2.5 text-sm"
              >
                <div className="flex flex-wrap items-center gap-1.5 font-medium wrap-break-word">
                  {change && <C4ChangeBadge kind={change.kind} />}
                  <span>{title}</span>
                  {element.technology && (!change || change.kind !== "modified") && (
                    <span className="c4-node-tech mt-0">[{element.technology}]</span>
                  )}
                </div>
                {isNode && element.description && (!change || change.kind !== "modified") && (
                  <p className="mt-1.5 text-xs leading-relaxed text-on-muted whitespace-pre-wrap wrap-anywhere">
                    {element.description}
                  </p>
                )}
                {change && change.fields.length > 0 && (
                  <dl className="mt-2.5 space-y-1.5 border-t border-outline-subtle pt-2.5 text-xs">
                    {change.fields.map(({ field, before, after }) => {
                      const isDescription = field === "description" && before && after;
                      const textDiff = isDescription ? compareReadmes(before, after) : null;
                      return (
                        <div
                          key={field}
                          className="grid grid-cols-[auto_1fr] items-baseline gap-x-2.5"
                        >
                          <dt className="font-semibold text-on-muted">{t(fieldLabels[field])}</dt>
                          <dd className="flex flex-wrap items-baseline gap-1.5 whitespace-pre-wrap wrap-anywhere">
                            <span
                              className={
                                textDiff
                                  ? "rounded-lg border border-outline-subtle bg-surface-high px-2 py-0.5 text-on-muted"
                                  : "rounded-lg border border-danger-outline/50 bg-danger-container/60 px-2 py-0.5 text-on-danger-container line-through"
                              }
                            >
                              {textDiff
                                ? renderInlineText(before, textDiff.removed, "removed")
                                : formatFieldValue(field, before, labels)}
                            </span>
                            <span aria-hidden="true" className="text-on-subtle">
                              →
                            </span>
                            <span
                              className={
                                textDiff
                                  ? "rounded-lg border border-outline-subtle bg-surface-high px-2 py-0.5 text-on-surface"
                                  : "rounded-lg border border-success-outline/50 bg-success-container/70 px-2 py-0.5 text-on-success-container"
                              }
                            >
                              {textDiff
                                ? renderInlineText(after, textDiff.added, "added")
                                : formatFieldValue(field, after, labels)}
                            </span>
                          </dd>
                        </div>
                      );
                    })}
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
    <div className="space-y-3.5">
      {items(nodes, "nodes")}
      {items(relationships, "relationships")}
      {nestedSection}
    </div>
  );
}
