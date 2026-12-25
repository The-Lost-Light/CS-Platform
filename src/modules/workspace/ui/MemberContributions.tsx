import { useI18n } from "@modules/i18n";
import { Chip, cn } from "@shared/ui";
import { useState } from "react";

import type { analyzeMemberContributions } from "../model/progressMetrics";

type Summary = ReturnType<typeof analyzeMemberContributions>;

// The order of editors is shared across documents, unlike the order of the ranked rows.
export function contributionLegend(labels: Map<string, string>) {
  return new Map(
    Array.from(labels, ([id, name], index) => {
      const hue = ((index - 5) * 137.508 + 350) % 360;
      const color =
        index < 5
          ? `var(--chart-${index + 1})`
          : `light-dark(hsl(${hue} 48% 46%), hsl(${hue} 58% 70%))`;
      return [id, { name, color }] as const;
    }),
  );
}

export function MemberContributions({
  document,
  summary,
  legend,
}: {
  document: string;
  summary: Summary;
  legend: ReturnType<typeof contributionLegend>;
}) {
  const { t, locale } = useI18n();
  const [hovered, setHovered] = useState<number | null>(null);
  const { rows, total } = summary;
  if (!rows.length) return null;

  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const totalText = format.format(total);
  let offset = 0;
  const entries = rows.map(({ editor, former, edits, percent, sessions }) => {
    const member = editor && legend.get(editor.id);
    const name = member?.name ?? t("history.members.unknown");
    const color = member?.color ?? "var(--on-surface-subtle)";
    const share = `${percent > 0 && percent < 0.1 ? "<0.1" : format.format(percent)}%`;
    const start = offset;
    offset += edits;
    return { id: editor?.id ?? "unattributed", name, color, former, edits, sessions, share, start };
  });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs text-on-muted">
        <span className="font-semibold">{t("history.members.title")}</span>
        <span className="tabular-nums">{t("history.members.total", { count: totalText })}</span>
      </div>
      <div className="flex items-center gap-3">
        <div className="relative size-14 shrink-0">
          <svg
            viewBox="0 0 120 120"
            className="block size-full"
            role="img"
            aria-label={`${document} · ${t("history.members.total", { count: totalText })}`}
            fill="none"
            strokeWidth="16"
          >
            {!total && <circle cx="60" cy="60" r="50" stroke="var(--surface-container-high)" />}
            {/* Use edit counts as arc lengths so rounding the displayed shares cannot leave a gap. */}
            {entries.map(
              ({ id, name, color, edits, share, start }, index) =>
                edits > 0 && (
                  <circle
                    key={id}
                    cx="60"
                    cy="60"
                    r="50"
                    transform={`rotate(${(start / total) * 360 - 90} 60 60)`}
                    pathLength={total}
                    stroke={color}
                    strokeDasharray={edits === total ? undefined : `${edits} ${total}`}
                    className="transition-opacity"
                    opacity={hovered === null || hovered === index ? 1 : 0.35}
                    onPointerEnter={() => setHovered(index)}
                    onPointerLeave={() => setHovered(null)}
                  >
                    <title>{`${name} · ${share}`}</title>
                  </circle>
                ),
            )}
          </svg>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <span
              className={cn(
                "font-bold leading-none tabular-nums text-on-surface",
                totalText.length > 4 ? "text-[11px]" : "text-sm",
              )}
            >
              {totalText}
            </span>
          </div>
        </div>
        <ul
          aria-label={`${document} ${t("history.members.title")}`}
          className="min-w-0 flex-1 space-y-0.5 text-xs tabular-nums"
        >
          {entries.map(({ id, name, former, edits, color, share }, index) => (
            <li
              key={id}
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg px-2 py-1 transition-colors",
                hovered === index
                  ? "bg-primary-container/50"
                  : edits > 0 && "hover:bg-surface-hover",
              )}
              onPointerEnter={() => setHovered(edits ? index : null)}
              onPointerLeave={() => setHovered(null)}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full border-2"
                  style={{ borderColor: color, backgroundColor: edits ? color : undefined }}
                />
                <span className="truncate font-medium text-on-surface" title={name}>
                  {name}
                </span>
                {former && (
                  <Chip size="sm" className="shrink-0">
                    {t("history.members.former")}
                  </Chip>
                )}
              </div>
              <div className="flex shrink-0 items-baseline gap-2">
                <span className="text-[11px] text-on-muted">{format.format(edits)}</span>
                <span className="w-11 text-right font-semibold text-on-surface">{share}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
