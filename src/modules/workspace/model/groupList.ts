import { isProjectOverdue, isWorkspaceLate } from "@modules/projects";
import type { GroupWorkspaceSummary } from "@modules/workspace-model";

export type GroupStatusFilter = "all" | "submitted" | "empty" | "late";

export function isGroupOverdue(
  group: Pick<GroupWorkspaceSummary, "hasWorkspace" | "updatedAt">,
  dueDate: string,
  now = Date.now(),
): boolean {
  return (
    isWorkspaceLate(dueDate, group.updatedAt) ||
    (!group.hasWorkspace && isProjectOverdue(dueDate, now))
  );
}

export function sortGroupWorkspaces(
  groups: readonly GroupWorkspaceSummary[],
): GroupWorkspaceSummary[] {
  return [...groups].sort(
    (a, b) =>
      Number(b.hasWorkspace) - Number(a.hasWorkspace) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
}

export function filterGroupWorkspaces(
  groups: readonly GroupWorkspaceSummary[],
  options: { search: string; status: GroupStatusFilter; dueDate: string; now?: number },
): GroupWorkspaceSummary[] {
  const query = options.search.trim().toLowerCase();
  return groups.filter((group) => {
    if (query) {
      const matchGroup = group.name.toLowerCase().includes(query);
      const matchMember = group.members.some((member) => member.name.toLowerCase().includes(query));
      if (!matchGroup && !matchMember) return false;
    }
    switch (options.status) {
      case "submitted":
        return group.hasWorkspace;
      case "empty":
        return !group.hasWorkspace;
      case "late":
        return isGroupOverdue(group, options.dueDate, options.now);
      case "all":
        return true;
    }
  });
}
