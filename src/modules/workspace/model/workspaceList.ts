import { isProjectOverdue, isWorkspaceLate } from "@modules/projects";
import type { GroupWorkspaceSummary, StudentWorkspaceSummary } from "@modules/workspace-model";

export type WorkspaceSubject = GroupWorkspaceSummary | StudentWorkspaceSummary;
export interface WorkspaceFilter {
  search: string;
  status: "all" | "submitted" | "empty" | "late";
}

function tieBreaker(subject: WorkspaceSubject) {
  return "email" in subject ? subject.email : subject.id;
}

function matchesSearch(subject: WorkspaceSubject, query: string) {
  if ("email" in subject) return `${subject.name} ${subject.email}`.toLowerCase().includes(query);
  return (
    subject.name.toLowerCase().includes(query) ||
    subject.members.some((member) => member.name.toLowerCase().includes(query))
  );
}

export function buildWorkspaceList(
  subjects: readonly WorkspaceSubject[],
  dueDate: string,
  now: number,
  filter: WorkspaceFilter = { search: "", status: "all" },
) {
  const sorted = [...subjects].sort(
    (a, b) =>
      Number(b.hasWorkspace) - Number(a.hasWorkspace) ||
      a.name.localeCompare(b.name) ||
      tieBreaker(a).localeCompare(tieBreaker(b)),
  );
  const overdue = isProjectOverdue(dueDate, now);
  const submittedCount = subjects.filter((subject) => subject.hasWorkspace).length;
  const late = new Set(
    subjects.filter(
      (subject) =>
        isWorkspaceLate(dueDate, subject.updatedAt) || (!subject.hasWorkspace && overdue),
    ),
  );
  const query = filter.search.trim().toLowerCase();
  const visible = sorted.filter((subject) => {
    if (query && !matchesSearch(subject, query)) return false;
    switch (filter.status) {
      case "submitted":
        return subject.hasWorkspace;
      case "empty":
        return !subject.hasWorkspace;
      case "late":
        return late.has(subject);
      case "all":
        return true;
    }
  });
  return { sorted, visible, filter, overdue, submittedCount, late };
}

export type WorkspaceListModel = ReturnType<typeof buildWorkspaceList>;

export function findWorkspaceSelection({ sorted, visible }: WorkspaceListModel, subjectId: string) {
  const matches = (subject: WorkspaceSubject) => subject.id === subjectId;
  const filteredIndex = visible.findIndex(matches);
  // A direct link can point to a submission outside the current filters.
  const list = filteredIndex < 0 ? sorted : visible;
  const currentIndex = filteredIndex < 0 ? sorted.findIndex(matches) : filteredIndex;
  if (currentIndex < 0) return undefined;
  return {
    subject: list[currentIndex],
    currentIndex,
    total: list.length,
    previous: currentIndex > 0 ? list[currentIndex - 1] : undefined,
    next: list.at(currentIndex + 1),
  };
}
