import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { cn } from "./cn";
import { getRovingFocusIndex, Menu, MenuItem } from "./Menu";

export interface DropdownSelectOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
  icon?: LucideIcon;
  iconClassName?: string;
  labelClassName?: string;
  title?: string;
}

export interface DropdownSelectProps<T extends string = string> {
  id?: string;
  name?: string;
  value?: T;
  defaultValue?: T;
  onChange?: (value: T) => void;
  options: readonly DropdownSelectOption<T>[];
  disabled?: boolean;
  required?: boolean;
  initialOpen?: boolean;
  ariaLabel?: string;
  menuAriaLabel?: string;
  wrapperClassName?: string;
  triggerClassName?: string;
  triggerOpenClassName?: string;
  triggerClosedClassName?: string;
  menuClassName?: string;
  chevronClassName?: string;
  matchTriggerWidth?: boolean;
  showChevron?: boolean;
  trailingIcon?: ReactNode;
  triggerContent?: (
    selectedOption: DropdownSelectOption<T> | undefined,
    open: boolean,
  ) => ReactNode;
  menuHeader?: ReactNode;
  menuFooter?: ReactNode;
}

export function DropdownSelect<T extends string = string>({
  id,
  name,
  value,
  defaultValue,
  onChange,
  options,
  disabled = false,
  required = false,
  initialOpen = false,
  ariaLabel,
  menuAriaLabel,
  wrapperClassName,
  triggerClassName,
  triggerOpenClassName,
  triggerClosedClassName,
  menuClassName,
  chevronClassName,
  matchTriggerWidth = false,
  showChevron = true,
  trailingIcon,
  triggerContent,
  menuHeader,
  menuFooter,
}: DropdownSelectProps<T>) {
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<T>(
    () => defaultValue ?? options[0]?.value ?? ("" as T),
  );
  const currentValue = (isControlled ? value : internalValue) ?? ("" as T);
  const selectedOption = options.find((option) => option.value === currentValue);
  const SelectedIcon = selectedOption?.icon;

  const [open, setOpen] = useState(initialOpen);
  const [floatingStyle, setFloatingStyle] = useState<CSSProperties | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const isOpen = open && !disabled;

  useLayoutEffect(() => {
    if (!isOpen) {
      setFloatingStyle(undefined);
      return;
    }
    const triggerEl = trigger.current;
    const menuEl = menuRef.current;
    if (!triggerEl || !menuEl || typeof menuEl.showPopover !== "function") {
      setFloatingStyle(undefined);
      return;
    }

    menuEl.setAttribute("popover", "manual");
    try {
      menuEl.showPopover();
    } catch {
      // Ignore if already in the top layer or unsupported by a mock DOM.
    }

    const updatePosition = () => {
      const triggerRect = triggerEl.getBoundingClientRect();
      const menuRect = menuEl.getBoundingClientRect();
      const spaceBelow = window.innerHeight - triggerRect.bottom;
      const spaceAbove = triggerRect.top;
      const openAbove =
        menuRect.height > 0 && spaceBelow < menuRect.height + 8 && spaceAbove > spaceBelow;
      const top = openAbove
        ? Math.max(8, triggerRect.top - menuRect.height - 8)
        : triggerRect.bottom + 8;
      const menuWidth = matchTriggerWidth ? triggerRect.width : menuRect.width;
      const left =
        menuWidth > 0
          ? Math.max(8, Math.min(triggerRect.left, window.innerWidth - menuWidth - 8))
          : triggerRect.left;

      setFloatingStyle({
        position: "fixed",
        margin: 0,
        inset: "auto",
        top: `${top}px`,
        left: `${left}px`,
        ...(matchTriggerWidth ? { width: `${triggerRect.width}px` } : {}),
      });
    };

    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);

    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
      setFloatingStyle(undefined);
      try {
        menuEl.hidePopover();
      } catch {
        // Ignore if already closed.
      }
    };
  }, [isOpen, matchTriggerWidth, options.length]);

  useEffect(() => {
    if (!isOpen) return;
    const enabledItems = items.current
      .slice(0, options.length)
      .filter((element): element is HTMLButtonElement => Boolean(element && !element.disabled));
    const preferred = enabledItems.find(
      (element) => element.getAttribute("aria-checked") === "true",
    );
    (preferred ?? enabledItems[0])?.focus();

    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [isOpen, options.length]);

  function choose(option: DropdownSelectOption<T>) {
    if (option.disabled) return;
    setOpen(false);
    trigger.current?.focus();
    if (!isControlled) setInternalValue(option.value);
    if (option.value !== currentValue) onChange?.(option.value);
  }

  return (
    <div ref={root} className={cn("relative min-w-0", wrapperClassName)}>
      {name && <input type="hidden" name={name} value={currentValue} disabled={disabled} />}
      <button
        ref={trigger}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-required={required || undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(triggerClassName, isOpen ? triggerOpenClassName : triggerClosedClassName)}
      >
        {triggerContent ? (
          triggerContent(selectedOption, isOpen)
        ) : (
          <span className="flex items-center gap-2 min-w-0 flex-1">
            {SelectedIcon && (
              <SelectedIcon
                aria-hidden="true"
                className={cn("w-4 h-4 shrink-0 text-on-subtle", selectedOption?.iconClassName)}
              />
            )}
            <span className="truncate">{selectedOption?.label ?? currentValue}</span>
          </span>
        )}
        {trailingIcon ??
          (showChevron && (
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "shrink-0 transition-transform",
                chevronClassName ?? "w-4 h-4 text-on-subtle",
                isOpen && "rotate-180",
              )}
            />
          ))}
      </button>

      {isOpen && (
        <Menu
          ref={menuRef}
          id={menuId}
          aria-label={menuAriaLabel}
          style={floatingStyle}
          className={cn(
            "z-50 rounded-2xl p-2",
            floatingStyle ? undefined : "absolute left-0 top-full mt-2",
            menuClassName,
          )}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              trigger.current?.focus();
              return;
            }
            if (event.key === "Tab") {
              setOpen(false);
              return;
            }
            const enabledItems = items.current
              .slice(0, options.length)
              .filter((element): element is HTMLButtonElement =>
                Boolean(element && !element.disabled),
              );
            const index = enabledItems.indexOf(document.activeElement as HTMLButtonElement);
            const next = getRovingFocusIndex(event.key, index, enabledItems.length);
            if (next !== null) {
              event.preventDefault();
              enabledItems[next]?.focus();
            }
          }}
        >
          {menuHeader}
          <div className="max-h-64 overflow-y-auto space-y-0.5 pr-0.5">
            {options.map((option, index) => {
              const isSelected = option.value === currentValue;
              return (
                <MenuItem
                  key={option.value}
                  ref={(element) => {
                    items.current[index] = element;
                  }}
                  role="menuitemradio"
                  selected={isSelected}
                  disabled={option.disabled}
                  tabIndex={-1}
                  title={option.title}
                  icon={option.icon}
                  iconClassName={option.iconClassName}
                  onClick={() => choose(option)}
                  className="min-h-9 rounded-xl"
                >
                  <span className={cn("flex-1 min-w-0 truncate", option.labelClassName)}>
                    {option.label}
                  </span>
                  {isSelected && <Check aria-hidden="true" className="w-4 h-4 shrink-0" />}
                </MenuItem>
              );
            })}
            {menuFooter}
          </div>
        </Menu>
      )}
    </div>
  );
}
