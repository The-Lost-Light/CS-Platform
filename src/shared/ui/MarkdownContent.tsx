import Markdown, { type Options } from "react-markdown";
import remarkGfm from "remark-gfm";

import { EmptyState } from "./Card";
import { cn } from "./cn";

const REMARK_PLUGINS = [remarkGfm];

export function MarkdownContent({
  children,
  className,
  emptyMessage,
  rehypePlugins,
}: {
  children: string;
  className?: string;
  emptyMessage?: string;
  rehypePlugins?: Options["rehypePlugins"];
}) {
  if (emptyMessage !== undefined && !children.trim())
    return <EmptyState>{emptyMessage}</EmptyState>;
  return (
    <article className={cn("ui-markdown", className)}>
      <Markdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={rehypePlugins}>
        {children}
      </Markdown>
    </article>
  );
}
