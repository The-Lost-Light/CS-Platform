import { useI18n } from "@modules/i18n";
import { Chip, MarkdownContent } from "@shared/ui";
import type { Element, ElementContent, Root, RootContent, Text } from "hast";
import { ChevronRight } from "lucide-react";

import { changedSourceLines, type TextRange } from "../model/readmeDiff";

type Side = "added" | "removed";

// Work on the rendered Markdown tree so marks never break a link, table, list or code fence.
function markChanges(source: string, ranges: TextRange[], side: Side) {
  function firstOverlap(start: number) {
    let low = 0;
    let high = ranges.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (ranges[mid].end <= start) low = mid + 1;
      else high = mid;
    }
    return low;
  }
  function mark(node: Element | Text): ElementContent[] {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return [node];
    const first = firstOverlap(start);
    if (first === ranges.length || ranges[first].start >= end) return [node];
    if (node.type === "element") {
      let markedChild = false;
      const children = node.children.flatMap((child) => {
        if (child.type !== "element" && child.type !== "text") return [child];
        const marked = mark(child);
        if (marked.some((part) => part !== child)) markedChild = true;
        return marked;
      });
      // A changed URL, delimiter, image or fenced block can have no positioned visible text.
      return [
        {
          ...node,
          children,
          properties: markedChild ? node.properties : { ...node.properties, dataChange: side },
        },
      ];
    }
    const tagName = side === "added" ? "ins" : "del";
    const wrap = (value: string): Element => ({
      type: "element",
      tagName,
      properties: { dataChange: side },
      children: [{ type: "text", value }],
    });
    if (source.slice(start, end) !== node.value) return [wrap(node.value)];
    const parts: ElementContent[] = [];
    let cursor = start;
    for (let i = first; i < ranges.length && ranges[i].start < end; i++) {
      const from = Math.max(cursor, ranges[i].start);
      const to = Math.min(end, ranges[i].end);
      if (cursor < from) parts.push({ type: "text", value: source.slice(cursor, from) });
      parts.push(wrap(source.slice(from, to)));
      cursor = to;
    }
    if (cursor < end) parts.push({ type: "text", value: source.slice(cursor, end) });
    return parts;
  }
  return () => (tree: Root) => {
    tree.children = tree.children.flatMap<RootContent>((child) =>
      child.type === "element" || child.type === "text" ? mark(child) : [child],
    );
  };
}

export function ReadmeComparison({
  source,
  ranges,
  side,
}: {
  source: string;
  ranges?: TextRange[];
  side: Side;
}) {
  const { t } = useI18n();
  const changes = ranges?.length ? ranges : undefined;
  const lines = changes ? changedSourceLines(source, changes) : [];
  return (
    <>
      {lines.length > 0 && (
        <details className="group/lines mb-4 overflow-hidden rounded-xl border border-outline-subtle bg-surface-sunken text-xs text-on-muted">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 font-semibold text-on-surface transition-colors hover:bg-surface-hover [&::-webkit-details-marker]:hidden">
            <span className="inline-flex min-w-0 items-center gap-2">
              <ChevronRight
                aria-hidden="true"
                className="size-3.5 shrink-0 text-on-muted transition-transform group-open/lines:rotate-90"
              />
              <span>
                {t(side === "added" ? "history.addedLines" : "history.removedLines", {
                  count: lines.length,
                })}
              </span>
            </span>
            <Chip
              size="sm"
              variant={side === "added" ? "success" : "danger"}
              mono
              className="shrink-0"
            >
              {side === "added" ? `+${lines.length}` : `−${lines.length}`}
            </Chip>
          </summary>
          <pre className="max-h-52 overflow-auto border-t border-outline-subtle bg-surface/75 px-3.5 py-2.5 font-mono text-xs leading-relaxed text-on-surface">
            {lines.join("\n")}
          </pre>
        </details>
      )}
      <MarkdownContent
        emptyMessage={changes ? undefined : t("history.blankReadme")}
        rehypePlugins={changes ? [markChanges(source, changes, side)] : undefined}
      >
        {source}
      </MarkdownContent>
    </>
  );
}
