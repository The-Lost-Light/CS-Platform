import type { LucideIcon } from "lucide-react";
import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "./cn";
import { getRovingFocusIndex } from "./Menu";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: LucideIcon;
  id?: string;
  ariaControls?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  role?: "tablist";
  size?: "sm" | "md";
  className?: string;
  itemClassName?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  role,
  size = "md",
  className,
  itemClassName,
}: SegmentedControlProps<T>) {
  const isTablist = role === "tablist";
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = options.findIndex((option) => option.value === value);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!isTablist) return;
    const nextIndex = getRovingFocusIndex(event.key, index, options.length, {
      horizontal: true,
      fallbackIndex: 0,
    });
    if (nextIndex === null) return;
    event.preventDefault();
    tabRefs.current[nextIndex]?.focus();
    const nextOption = options[nextIndex];
    if (nextOption && nextOption.value !== value) {
      onChange(nextOption.value);
    }
  }

  return (
    <div
      role={role}
      aria-label={ariaLabel}
      className={cn("ui-pill-group", size === "sm" && "text-[11px]", className)}
    >
      {options.map((option, index) => {
        const active = value === option.value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            ref={
              isTablist
                ? (node) => {
                    tabRefs.current[index] = node;
                  }
                : undefined
            }
            type="button"
            id={option.id}
            role={isTablist ? "tab" : undefined}
            tabIndex={
              isTablist ? (active || (activeIndex === -1 && index === 0) ? 0 : -1) : undefined
            }
            aria-controls={option.ariaControls}
            aria-selected={isTablist ? active : undefined}
            aria-pressed={isTablist ? undefined : active}
            onClick={() => onChange(option.value)}
            onKeyDown={isTablist ? (event) => handleKeyDown(event, index) : undefined}
            className={cn(
              "ui-pill-item",
              size === "sm" ? "px-3 py-1" : "px-3 sm:px-4",
              active ? "ui-pill-item-active" : "ui-pill-item-idle",
              itemClassName,
            )}
          >
            {Icon && <Icon aria-hidden="true" className="w-3.5 h-3.5" />}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
