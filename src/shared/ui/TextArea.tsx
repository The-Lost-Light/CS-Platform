import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type TextareaHTMLAttributes,
} from "react";

import { cn } from "./cn";
import { SourceText } from "./SourceText";

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  mono?: boolean;
  compact?: boolean;
  language?: string;
}

export function TextArea({
  mono,
  compact,
  className,
  value,
  defaultValue,
  language = "markdown",
  onChange,
  onScroll,
  onCompositionStart,
  onCompositionEnd,
  ...props
}: TextAreaProps) {
  const [composing, setComposing] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLSpanElement>(null);
  const [draft, setDraft] = useState(String(defaultValue ?? ""));
  const source = String(value ?? draft).replace(/\r\n?/g, "\n");
  const digits = String(source.split("\n").length).length;

  useLayoutEffect(() => {
    if (value === undefined && input.current) setDraft(input.current.value);
  }, [defaultValue, value]);

  useEffect(() => {
    const field = input.current;
    const form = field?.form;
    if (!field || !form || value !== undefined) return;
    const reset = () => queueMicrotask(() => setDraft(field.value));
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [value]);

  return (
    <span
      data-composing={composing || undefined}
      className={cn("source-editor", mono && "font-mono", compact && "source-compact", className)}
      style={{ "--source-digits": `${digits}ch` } as CSSProperties}
    >
      <span ref={mirror} aria-hidden="true" className="source-mirror">
        <span className="source-lines">
          <SourceText source={source} language={language} numberLines />
        </span>
      </span>
      <textarea
        {...props}
        ref={input}
        value={value}
        defaultValue={defaultValue}
        className="source-input"
        onCompositionStart={(event) => {
          setComposing(true);
          onCompositionStart?.(event);
        }}
        onCompositionEnd={(event) => {
          setComposing(false);
          onCompositionEnd?.(event);
        }}
        onChange={(event) => {
          if (value === undefined) setDraft(event.currentTarget.value);
          onChange?.(event);
        }}
        onScroll={(event) => {
          if (mirror.current) {
            mirror.current.scrollTop = event.currentTarget.scrollTop;
            mirror.current.scrollLeft = event.currentTarget.scrollLeft;
          }
          onScroll?.(event);
        }}
      />
    </span>
  );
}
