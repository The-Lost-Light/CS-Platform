import type { Project, ProjectWorkspaceStatus } from "@modules/projects";
import {
  EMPTY_GROUP_SUMMARY,
  summarizeGroupDirectory,
  type GroupDirectory,
  type GroupSummary,
} from "@shared/courseGroups";
import { useAsyncLoad } from "@shared/useAsyncLoad";
import { useCallback, useMemo, useState } from "react";

interface CatalogPayload {
  groupId?: string | null;
  groupSummary?: GroupSummary;
  projects: Project[];
  workspaceStatuses: Record<string, ProjectWorkspaceStatus>;
}

export interface InitialCatalogSnapshot extends CatalogPayload {
  userId: string;
  hasContent: boolean;
}

export interface UseCatalogStateOptions {
  userId?: string;
  initialCatalog?: InitialCatalogSnapshot | null;
  deferFetch?: boolean;
  requireContent?: boolean;
}

const EMPTY_CATALOG: CatalogPayload = {
  groupSummary: EMPTY_GROUP_SUMMARY,
  projects: [],
  workspaceStatuses: {},
};

export function useCatalogState(options?: UseCatalogStateOptions) {
  const userId = options?.userId;
  const initialCatalog = options?.initialCatalog ?? null;
  const deferFetch = options?.deferFetch ?? false;
  const requireContent = options?.requireContent ?? false;

  const [invalidatedInitial, setInvalidatedInitial] = useState<InitialCatalogSnapshot | null>(null);
  const matchingInitial =
    initialCatalog &&
    initialCatalog !== invalidatedInitial &&
    (!userId || initialCatalog.userId === userId)
      ? initialCatalog
      : null;
  const usableInitial =
    matchingInitial && (!requireContent || matchingInitial.hasContent) ? matchingInitial : null;

  const [localMutation, setLocalMutation] = useState<{
    sourceInitial: InitialCatalogSnapshot | null;
    userId?: string;
    requireContent: boolean;
    data: CatalogPayload;
  } | null>(null);
  const [savedOverrides, setSavedOverrides] = useState<
    Record<string, { userId?: string; groupId?: string; status: ProjectWorkspaceStatus }>
  >({});
  const [groupSummaryOverride, setGroupSummaryOverride] = useState<{
    sourceInitial: InitialCatalogSnapshot | null;
    userId?: string;
    summary: GroupSummary;
  } | null>(null);

  const hasLocalMutation =
    localMutation !== null &&
    localMutation.userId === userId &&
    (!requireContent || localMutation.requireContent) &&
    localMutation.sourceInitial === initialCatalog;

  const loadKey = `${userId ?? ""}:${requireContent ? "full" : "summary"}`;
  const shouldFetch = !deferFetch && !usableInitial && !hasLocalMutation;

  const {
    data: fetchedData,
    setData: setFetchedData,
    error,
    reload,
  } = useAsyncLoad<CatalogPayload>(
    async (signal) => {
      const url = requireContent ? "/api/projects" : "/api/projects?summary=1";
      const response = await fetch(url, {
        signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Load failed");
      const payload = (await response.json()) as {
        groupId?: string | null;
        groupSummary?: GroupSummary;
        projects: Project[];
        workspaceStatuses?: Record<string, ProjectWorkspaceStatus>;
      };
      return {
        groupId: payload.groupId,
        groupSummary: payload.groupSummary ?? EMPTY_GROUP_SUMMARY,
        projects: payload.projects,
        workspaceStatuses: payload.workspaceStatuses ?? {},
      };
    },
    { key: loadKey, enabled: shouldFetch },
  );

  const baseData: CatalogPayload | null = hasLocalMutation
    ? localMutation.data
    : (usableInitial ?? fetchedData);

  const projects = baseData?.projects ?? EMPTY_CATALOG.projects;

  const groupSummary =
    groupSummaryOverride &&
    groupSummaryOverride.userId === userId &&
    groupSummaryOverride.sourceInitial === initialCatalog
      ? groupSummaryOverride.summary
      : (baseData?.groupSummary ?? EMPTY_GROUP_SUMMARY);

  const workspaceStatuses = useMemo(() => {
    const baseStatuses = baseData?.workspaceStatuses ?? EMPTY_CATALOG.workspaceStatuses;
    const merged: Record<string, ProjectWorkspaceStatus> = { ...baseStatuses };
    const activeIds = baseData ? new Set(baseData.projects.map((project) => project.id)) : null;
    for (const [projectId, entry] of Object.entries(savedOverrides)) {
      if (entry.userId !== userId) continue;
      if (entry.groupId !== undefined && entry.groupId !== (baseData?.groupId ?? null)) continue;
      if (activeIds && !activeIds.has(projectId)) continue;
      const incoming = merged[projectId];
      if (!incoming || (entry.status.updatedAt ?? 0) >= (incoming.updatedAt ?? 0)) {
        merged[projectId] = entry.status;
      }
    }
    return merged;
  }, [baseData, savedOverrides, userId]);

  const applyCatalogMutation = useCallback(
    (updater: (current: CatalogPayload) => CatalogPayload) => {
      const current = baseData ?? EMPTY_CATALOG;
      const next = updater(current);
      setLocalMutation({
        sourceInitial: initialCatalog,
        userId,
        requireContent,
        data: next,
      });
      setFetchedData(next);
    },
    [baseData, initialCatalog, requireContent, setFetchedData, userId],
  );

  const removeProject = useCallback(
    (id: string) => {
      setSavedOverrides((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      applyCatalogMutation((base) => {
        const nextStatuses =
          id in base.workspaceStatuses
            ? Object.fromEntries(
                Object.entries(base.workspaceStatuses).filter(([key]) => key !== id),
              )
            : base.workspaceStatuses;
        return {
          ...base,
          projects: base.projects
            .filter((project) => project.id !== id)
            .map((project, index) => ({ ...project, index: index + 1 })),
          workspaceStatuses: nextStatuses,
        };
      });
    },
    [applyCatalogMutation],
  );

  const addProject = useCallback(
    (project: Project) => {
      applyCatalogMutation((base) => ({
        ...base,
        projects: [...base.projects.filter((item) => item.id !== project.id), project].sort(
          (a, b) => a.index - b.index,
        ),
      }));
    },
    [applyCatalogMutation],
  );

  const replaceProjects = useCallback(
    (nextProjects: Project[]) => {
      applyCatalogMutation((base) => ({
        ...base,
        projects: nextProjects,
      }));
    },
    [applyCatalogMutation],
  );

  const markWorkspaceSaved = useCallback(
    (projectId: string, updatedAt: number, groupId?: string) => {
      setSavedOverrides((prev) => {
        const existing = prev[projectId];
        if (
          existing &&
          existing.userId === userId &&
          existing.groupId === groupId &&
          (existing.status.updatedAt ?? 0) > updatedAt
        ) {
          return prev;
        }
        return {
          ...prev,
          [projectId]: { userId, groupId, status: { hasWorkspace: true, updatedAt } },
        };
      });
    },
    [userId],
  );

  const syncGroupDirectory = useCallback(
    (directory: GroupDirectory) => {
      const summary = summarizeGroupDirectory(directory);
      setGroupSummaryOverride({ sourceInitial: initialCatalog, userId, summary });
      const nextGroupId = directory.myGroupId ?? null;
      const prevGroupId = baseData?.groupId ?? null;
      if (nextGroupId !== prevGroupId) {
        setInvalidatedInitial(initialCatalog);
        setLocalMutation(null);
        setFetchedData(() => null);
      }
    },
    [baseData?.groupId, initialCatalog, setFetchedData, userId],
  );

  const status: "loading" | "ready" | "error" = baseData
    ? "ready"
    : error && shouldFetch
      ? "error"
      : "loading";

  return {
    status,
    retry: reload,
    catalog: {
      projects,
      groupSummary,
      workspaceStatuses,
      removeProject,
      addProject,
      replaceProjects,
      markWorkspaceSaved,
      syncGroupDirectory,
    },
  };
}
