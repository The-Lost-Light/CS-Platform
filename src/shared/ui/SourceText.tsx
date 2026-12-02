import type { RootContent } from "hast";
import { Fragment, memo, useDeferredValue, useEffect, useState, type ReactNode } from "react";

type Highlighter = typeof import("./highlightSource");
let loaded: Highlighter | undefined;

function lineNumber(line: number) {
  return <span key={line} aria-hidden="true" className="source-line-number" data-line={line} />;
}

// Only spans and text are emitted. Repository markup remains ordinary selectable source.
export const SourceText = memo(function SourceText({
  source,
  language,
  numberLines = false,
}: {
  source: string;
  language: string;
  numberLines?: boolean;
}) {
  const [grammar, setGrammar] = useState(loaded);
  useEffect(() => {
    if (grammar) return;
    let active = true;
    void import("./highlightSource")
      .then((module) => {
        loaded = module;
        if (active) setGrammar(module);
      })
      .catch(() => {
        /* The source remains readable if the optional grammar chunk fails to load. */
      });
    return () => {
      active = false;
    };
  }, [grammar]);
  const deferredSource = useDeferredValue(source);
  const nodes =
    grammar && deferredSource === source
      ? grammar.highlightSource(language, source)
      : [{ type: "text" as const, value: source }];
  let line = 1;
  function render(node: RootContent, index: number): ReactNode {
    if (node.type === "element") {
      const classes = node.properties.className;
      return (
        <span key={index} className={Array.isArray(classes) ? classes.join(" ") : undefined}>
          {node.children.map(render)}
        </span>
      );
    }
    if (node.type !== "text") return null;
    if (!numberLines || !node.value.includes("\n")) return node.value;
    return node.value.split("\n").map((part, i) => (
      <Fragment key={i}>
        {i > 0 && (
          <>
            {"\n"}
            {lineNumber(++line)}
          </>
        )}
        {part}
      </Fragment>
    ));
  }
  return (
    <>
      {numberLines && lineNumber(1)}
      {nodes.map(render)}
    </>
  );
});

export function SourcePreview({ source, path }: { source: string; path: string }) {
  const name = path.split("/").pop()?.toLowerCase() ?? "";
  const language = name.split(".").pop() ?? name;
  const count = source.split("\n").length;
  return (
    <pre
      tabIndex={0}
      className="source-preview overflow-auto rounded-lg bg-surface-sunken p-4 font-mono text-xs leading-relaxed"
    >
      <span aria-hidden="true" className="source-gutter">
        {Array.from({ length: count }, (_, i) => i + 1).join("\n")}
      </span>
      <code>
        <SourceText source={source} language={language} />
      </code>
    </pre>
  );
}
