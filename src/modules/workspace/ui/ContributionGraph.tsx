import { useI18n } from "@modules/i18n";
import type { DesignSession } from "@modules/workspace-model";
import { useMemo, useState } from "react";

import { buildContributionGraph, type ContributionDay } from "../model/progressMetrics";

export function ContributionGraph({
  sessions,
  dueDate,
}: {
  sessions: DesignSession[];
  dueDate?: string;
}) {
  const { t } = useI18n();
  const [selectedDay, setSelectedDay] = useState<ContributionDay | null>(null);
  const graph = useMemo(() => buildContributionGraph(sessions, dueDate), [sessions, dueDate]);
  const monthNames = t("history.contribution.months").split(",");
  const weekdayLabels = t("history.contribution.weekdays").split(",");
  const monthByWeek = useMemo(
    () => new Map(graph.months.map((item) => [item.weekIndex, monthNames[item.month - 1] ?? ""])),
    [graph.months, monthNames],
  );

  function formatDaySummary(day: ContributionDay): string {
    if (day.edits > 0) {
      const designDocLabel = t("c4.designDoc");
      const targets =
        [day.readme ? designDocLabel : "", day.diagram ? "C4" : ""].filter(Boolean).join(" + ") ||
        `${designDocLabel} + C4`;
      const parts = [
        t("history.contribution.dayActive", { date: day.date, count: day.edits, targets }),
      ];
      if (day.isDeadline) parts.push(t("history.contribution.deadlineTag"));
      if (day.late) parts.push(t("workspace.groupLate"));
      return parts.join(" · ");
    }
    const base = t("history.contribution.dayIdle", { date: day.date });
    return day.isDeadline ? `${base} · ${t("history.contribution.deadlineTag")}` : base;
  }

  const footerText = selectedDay
    ? formatDaySummary(selectedDay)
    : graph.deadlineDate
      ? t("history.contribution.deadlineHint", { date: graph.deadlineDate })
      : "";

  return (
    <div role="region" aria-label={t("history.contribution.label")} className="min-w-0 space-y-2.5">
      <div className="overflow-x-auto pb-1">
        <div
          className="inline-flex items-start gap-1.5"
          onMouseLeave={() => setSelectedDay(null)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setSelectedDay(null);
            }
          }}
        >
          <div
            aria-hidden="true"
            className="flex shrink-0 flex-col gap-1 pr-1 text-[11px] leading-none text-on-subtle"
          >
            <div className="h-4" />
            {[0, 1, 2, 3, 4, 5, 6].map((row) => (
              <div key={row} className="flex h-3 sm:h-3.5 items-center justify-end">
                {row === 1
                  ? (weekdayLabels[0] ?? "")
                  : row === 3
                    ? (weekdayLabels[1] ?? "")
                    : row === 5
                      ? (weekdayLabels[2] ?? "")
                      : ""}
              </div>
            ))}
          </div>

          <div className="flex gap-1">
            {graph.weeks.map((week, weekIndex) => {
              const monthLabel = monthByWeek.get(weekIndex);
              return (
                <div key={week[0].date} className="flex flex-col gap-1">
                  <div className="h-4 text-[11px] leading-4 text-on-subtle whitespace-nowrap overflow-visible">
                    {monthLabel ?? ""}
                  </div>
                  {week.map((day) => {
                    const summary = formatDaySummary(day);
                    const interactive = day.edits > 0 || day.isDeadline;
                    return (
                      <div
                        key={day.date}
                        role={interactive ? "button" : undefined}
                        tabIndex={interactive ? 0 : undefined}
                        aria-label={interactive ? summary : undefined}
                        title={summary}
                        data-level={day.level}
                        data-date={day.date}
                        data-deadline={day.isDeadline ? "true" : undefined}
                        data-late={day.late ? "true" : undefined}
                        onMouseEnter={() => setSelectedDay(day)}
                        onFocus={() => setSelectedDay(day)}
                        className="history-contrib-cell cursor-default focus-visible:outline-2 focus-visible:outline-primary hover:scale-110"
                      />
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-muted">
        <p className="min-h-4 font-mono tabular-nums">{footerText}</p>
        <div className="flex items-center gap-1.5 text-[11px] text-on-muted shrink-0">
          <span>{t("history.contribution.less")}</span>
          {([0, 1, 2, 3, 4] as const).map((level) => (
            <span
              key={level}
              aria-hidden="true"
              className="history-contrib-cell"
              data-level={level}
            />
          ))}
          <span>{t("history.contribution.more")}</span>
        </div>
      </div>
    </div>
  );
}
