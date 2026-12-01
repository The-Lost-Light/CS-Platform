import { cloneElement, isValidElement, useId, type ReactNode } from "react";

import { cn } from "./cn";

export interface TooltipProps {
  label: ReactNode;
  children: ReactNode;
  tone?: "default" | "danger";
  align?: "center" | "responsive-start";
  role?: "tooltip" | null;
  as?: "span" | "div";
  className?: string;
}

export function Tooltip({
  label,
  children,
  tone = "default",
  align = "center",
  role = "tooltip",
  as: Tag = "span",
  className,
}: TooltipProps) {
  const tooltipId = useId();
  const hasTooltipRole = role === "tooltip";
  const trigger =
    hasTooltipRole && isValidElement<{ "aria-describedby"?: string }>(children)
      ? cloneElement(children, {
          "aria-describedby": children.props["aria-describedby"]
            ? `${children.props["aria-describedby"]} ${tooltipId}`
            : tooltipId,
        })
      : children;

  return (
    <Tag className={cn("relative inline-flex items-center shrink-0 group", className)}>
      {trigger}
      <span
        id={hasTooltipRole ? tooltipId : undefined}
        role={role ?? undefined}
        aria-hidden={hasTooltipRole ? undefined : true}
        className={cn(
          "ui-tooltip",
          align === "center"
            ? "left-1/2 -translate-x-1/2"
            : "left-0 lg:left-1/2 lg:-translate-x-1/2",
          tone === "danger"
            ? "bg-surface-elevated border-danger-outline text-danger"
            : "bg-surface-elevated border-outline-subtle text-on-surface",
        )}
      >
        {label}
      </span>
    </Tag>
  );
}
