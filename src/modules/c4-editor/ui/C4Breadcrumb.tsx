import type { C4Node } from "@modules/c4-model";
import { IconBadge } from "@shared/ui";
import { ChevronRight, Layers } from "lucide-react";

const levelNames = ["Container", "Component", "Code"] as const;

/** Shared C4 hierarchy breadcrumb navigation (C1..C4). */
export function C4Breadcrumb({
  path,
  activeScopeId,
  onNavigate,
}: {
  path: C4Node[];
  activeScopeId: string;
  onNavigate: (scopeId: string) => void;
}) {
  return (
    <div className="flex min-w-48 flex-1 items-center gap-2.5">
      <IconBadge icon={Layers} size="xs" />
      <nav
        aria-label="Breadcrumb"
        className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap py-0.5 text-xs"
      >
        <button
          type="button"
          onClick={() => onNavigate("")}
          aria-current={!activeScopeId ? "page" : undefined}
          className="ui-breadcrumb-pill"
        >
          C1 · Context
        </button>
        {path.map((node, index) => (
          <span key={node.id} className="flex shrink-0 items-center gap-1.5">
            <ChevronRight className="w-3.5 h-3.5 text-on-subtle" aria-hidden="true" />
            <button
              type="button"
              onClick={() => onNavigate(node.id)}
              aria-current={node.id === activeScopeId ? "page" : undefined}
              className="ui-breadcrumb-pill"
            >
              C{index + 2} · {levelNames[index]}
            </button>
          </span>
        ))}
      </nav>
    </div>
  );
}
