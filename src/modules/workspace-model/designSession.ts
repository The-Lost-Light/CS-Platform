export interface DesignEditor {
  id: string;
  name: string;
}

export interface SessionDocument {
  firstVersion: number;
  version: number;
  count: number;
  startedAt: number;
  endedAt: number;
}

export interface DesignSession {
  editingSession: string | null;
  editor?: DesignEditor | null;
  startedAt: number;
  endedAt: number;
  readme: SessionDocument | null;
  diagram: SessionDocument | null;
}

export interface DesignSessionPage {
  sessions: DesignSession[];
  next: number | null;
  members?: DesignEditor[];
}

const INACTIVITY_MS = 10 * 60 * 1000;

function mergeDocument(previous: SessionDocument | null, next: SessionDocument | null) {
  return next
    ? {
        firstVersion: previous ? previous.firstVersion : next.firstVersion,
        version: next.version,
        count: (previous?.count ?? 0) + next.count,
        startedAt: previous ? previous.startedAt : next.startedAt,
        endedAt: next.endedAt,
      }
    : previous;
}

// Pages may split an active session. Use the same rule for individual edits and page fragments.
export function appendDesignSession(sessions: DesignSession[], next: DesignSession) {
  const previous = sessions.at(-1);
  if (
    !previous ||
    previous.editor?.id !== next.editor?.id ||
    previous.editingSession !== next.editingSession ||
    next.startedAt < previous.endedAt ||
    next.startedAt - previous.endedAt >= INACTIVITY_MS
  ) {
    sessions.push(next);
    return;
  }
  sessions[sessions.length - 1] = {
    ...previous,
    endedAt: next.endedAt,
    readme: mergeDocument(previous.readme, next.readme),
    diagram: mergeDocument(previous.diagram, next.diagram),
  };
}
