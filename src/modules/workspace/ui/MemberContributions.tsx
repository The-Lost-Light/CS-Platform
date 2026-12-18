import { useI18n } from "@modules/i18n";
import { Chip, IconBadge, cn } from "@shared/ui";
import { Users } from "lucide-react";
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
    <div className="@container space-y-3.5">
      <h4 className="flex items-center gap-2 text-sm font-bold text-on-surface">
        <IconBadge icon={Users} tone="tonal" size="xs" />
        <span>{t("history.members.title")}</span>
      </h4>
      <div className="grid items-center gap-5 @md:grid-cols-[28%_minmax(0,1fr)]">
        <div className="relative mx-auto aspect-square w-36 max-w-40 @md:w-full">
          <svg
            viewBox="0 0 120 120"
            className="block size-full"
            role="img"
            aria-label={`${document} · ${t("history.members.total", { count: totalText })}`}
            fill="none"
            strokeWidth="14"
          >
            {!total && <circle cx="60" cy="60" r="51" stroke="var(--surface-container-high)" />}
            {/* Use edit counts as arc lengths so rounding the displayed shares cannot leave a gap. */}
            {entries.map(
              ({ id, name, color, edits, share, start }, index) =>
                edits > 0 && (
                  <circle
                    key={id}
                    cx="60"
                    cy="60"
                    r="51"
                    transform={`rotate(${(start / total) * 360 - 90} 60 60)`}
                    pathLength={total}
                    stroke={color}
                    strokeDasharray={edits === total ? undefined : `${edits} ${total}`}
                    className="transition-opacity"
                    opacity={hovered === null || hovered === index ? 1 : 0.4}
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
            className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
          >
            <span
              className={cn(
                "font-bold tabular-nums text-on-surface",
                totalText.length > 5 ? "text-base" : "text-2xl",
              )}
            >
              {totalText}
            </span>
            <span className="text-xs text-on-muted">{t("history.dashboard.totalEdits")}</span>
          </div>
        </div>
        <div className="@container/legend min-w-0 overflow-hidden rounded-xl border border-outline-subtle bg-surface/90">
          <table
            className="w-full table-fixed border-collapse text-sm tabular-nums text-right"
            aria-label={`${document} ${t("history.members.title")}`}
          >
            <thead className="border-b border-outline-subtle bg-surface-sunken/80 text-xs font-semibold text-on-muted">
              <tr>
                <th scope="col" className="py-2.5 pl-3 pr-2 text-left">
                  {t("history.members.name")}
                </th>
                <th scope="col" className="hidden @xs/legend:table-cell w-16 px-2 py-2.5">
                  {t("history.dashboard.sessions")}
                </th>
                <th scope="col" className="w-16 px-2 py-2.5">
                  {t("history.members.edits")}
                </th>
                <th scope="col" className="w-18 py-2.5 pl-2 pr-3">
                  {t("history.members.share")}
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map(({ id, name, former, edits, sessions, color, share }, index) => (
                <tr
                  key={id}
                  className={cn(
                    "border-t border-outline-subtle first:border-t-0 transition-colors",
                    hovered === index
                      ? "bg-primary-container/50"
                      : edits > 0 && "hover:bg-surface-hover",
                  )}
                  onPointerEnter={() => setHovered(edits ? index : null)}
                  onPointerLeave={() => setHovered(null)}
                >
                  <th scope="row" className="py-2.5 pl-3 pr-2 text-left">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-full border-2"
                        style={{ borderColor: color, backgroundColor: edits ? color : undefined }}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-semibold text-on-surface wrap-anywhere">
                            {name}
                          </span>
                          {former && <Chip size="sm">{t("history.members.former")}</Chip>}
                        </div>
                        <span className="text-xs font-normal text-on-muted @xs/legend:hidden">
                          {t("history.dashboard.sessions")} {sessions}
                        </span>
                      </div>
                    </div>
                  </th>
                  <td className="hidden @xs/legend:table-cell px-2 py-2.5 text-on-muted">
                    {sessions}
                  </td>
                  <td className="px-2 py-2.5 text-on-muted">{format.format(edits)}</td>
                  <td className="py-2.5 pl-2 pr-3 font-semibold text-on-surface">{share}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
