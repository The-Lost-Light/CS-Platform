import type { LucideIcon } from "lucide-react";
import type { InputHTMLAttributes, ReactNode } from "react";

import { cn } from "./cn";
import { DropdownSelect, type DropdownSelectOption } from "./DropdownSelect";

export interface FormFieldProps {
  label: ReactNode;
  htmlFor?: string;
  help?: ReactNode;
  helpId?: string;
  externalHelp?: boolean;
  className?: string;
  children: ReactNode;
}

export function FormField({
  label,
  htmlFor,
  help,
  helpId,
  externalHelp = false,
  className,
  children,
}: FormFieldProps) {
  const helpNode = help && !externalHelp && (
    <span id={helpId} className="ui-field-help">
      {help}
    </span>
  );
  const labelWrapClass = cn("ui-field-label space-y-1.5", !(help && externalHelp) && className);
  const field = htmlFor ? (
    <div className={labelWrapClass}>
      <label htmlFor={htmlFor} className="block">
        {label}
      </label>
      {children}
      {helpNode}
    </div>
  ) : (
    <label className={labelWrapClass}>
      <span>{label}</span>
      {children}
      {helpNode}
    </label>
  );

  if (help && externalHelp) {
    return (
      <div className={className}>
        {field}
        <p id={helpId} className="ui-field-help">
          {help}
        </p>
      </div>
    );
  }

  return field;
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon?: LucideIcon;
  iconTone?: "subtle" | "primary";
  trailing?: ReactNode;
  mono?: boolean;
  compact?: boolean;
  wrapperClassName?: string;
}

export function TextInput({
  icon: Icon,
  iconTone = "subtle",
  trailing,
  mono = false,
  compact = false,
  wrapperClassName,
  className,
  ...props
}: TextInputProps) {
  const input = (
    <input
      className={cn(
        "ui-input",
        compact && "px-3 py-2",
        mono && "font-mono",
        Icon && "pl-10",
        Boolean(trailing) && "pr-11",
        className,
      )}
      {...props}
    />
  );

  if (!Icon && !trailing) {
    return input;
  }

  return (
    <div className={cn("relative", wrapperClassName)}>
      {Icon && (
        <Icon
          aria-hidden="true"
          className={cn(
            "w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none",
            iconTone === "primary" ? "text-primary" : "text-on-subtle",
          )}
        />
      )}
      {input}
      {trailing}
    </div>
  );
}

export interface SelectFieldProps<T extends string = string> {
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
  className?: string;
  menuClassName?: string;
}

export function SelectField<T extends string = string>({
  wrapperClassName,
  className,
  menuClassName,
  ...props
}: SelectFieldProps<T>) {
  return (
    <DropdownSelect
      {...props}
      matchTriggerWidth
      wrapperClassName={wrapperClassName}
      triggerClassName={cn(
        "ui-input flex items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-default",
        className,
      )}
      triggerOpenClassName="bg-surface-elevated border-primary ring-2 ring-primary/25"
      menuClassName={cn("w-full", menuClassName)}
    />
  );
}
