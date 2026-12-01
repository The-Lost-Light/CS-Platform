import type { Project, ProjectWorkspaceStatus } from "@modules/projects";
import { useAsyncLoad } from "@shared/useAsyncLoad";
import { useCallback, useMemo, useState } from "react";

interface CatalogPayload {
  projects: Project[];
  workspaceStatuses: Record<string, ProjectWorkspaceStatus>;
}

export interface InitialCatalogSnapshot {
  userId: string;
  hasContent: boolean;
  projects: Project[];
  workspaceStatuses: Record<string, ProjectWorkspaceStatus>;
}

export interface UseCatalogStateOptions {
  userId?: string;
  initialCatalog?: InitialCatalogSnapshot | null;
  deferFetch?: boolean;
  requireContent?: boolean;
}

const EMPTY_CATALOG: CatalogPayload = { projects: [], workspaceStatuses: {} };

export function useCatalogState(options?: UseCatalogStateOptions) {
  const userId = options?.userId;
  const initialCatalog = options?.initialCatalog ?? null;
  const deferFetch = options?.deferFetch ?? false;
  const requireContent = options?.requireContent ?? false;

  const matchingInitial =
    initialCatalog && (!userId || initialCatalog.userId === userId) ? initialCatalog : null;
  const usableInitial =
    matchingInitial && (!requireContent || matchingInitial.hasContent) ? matchingInitial : null;

  const [localMutation, setLocalMutation] = useState<{
    sourceInitial: InitialCatalogSnapshot | null;
    userId?: string;
    requireContent: boolean;
    data: CatalogPayload;
  } | null>(null);
  const [savedOverrides, setSavedOverrides] = useState<
    Record<string, { userId?: string; status: ProjectWorkspaceStatus }>
  >({});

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
    loading,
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
        projects: Project[];
        workspaceStatuses?: Record<string, ProjectWorkspaceStatus>;
      };
      return {
        projects: payload.projects,
        workspaceStatuses: payload.workspaceStatuses ?? {},
      };
    },
    { key: loadKey, enabled: shouldFetch },
  );

  const baseData: CatalogPayload | null = hasLocalMutation
    ? localMutation.data
    : usableInitial
      ? {
          projects: usableInitial.projects,
          workspaceStatuses: usableInitial.workspaceStatuses,
        }
      : fetchedData;

  const projects = baseData?.projects ?? EMPTY_CATALOG.projects;

  const workspaceStatuses = useMemo(() => {
    const baseStatuses = baseData?.workspaceStatuses ?? EMPTY_CATALOG.workspaceStatuses;
    const merged: Record<string, ProjectWorkspaceStatus> = { ...baseStatuses };
    const activeIds = baseData ? new Set(baseData.projects.map((project) => project.id)) : null;
    for (const [projectId, entry] of Object.entries(savedOverrides)) {
      if (entry.userId !== userId) continue;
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
        projects: nextProjects,
        workspaceStatuses: base.workspaceStatuses,
      }));
    },
    [applyCatalogMutation],
  );

  const markWorkspaceSaved = useCallback(
    (projectId: string, updatedAt: number) => {
      setSavedOverrides((prev) => {
        const existing = prev[projectId];
        if (
          existing &&
          existing.userId === userId &&
          (existing.status.updatedAt ?? 0) > updatedAt
        ) {
          return prev;
        }
        return {
          ...prev,
          [projectId]: { userId, status: { hasWorkspace: true, updatedAt } },
        };
      });
    },
    [userId],
  );

  const status: "loading" | "ready" | "error" = baseData
    ? "ready"
    : error && shouldFetch
      ? "error"
      : loading || shouldFetch
        ? "loading"
        : "loading";

  return {
    status,
    retry: reload,
    catalog: {
      projects,
      workspaceStatuses,
      removeProject,
      addProject,
      replaceProjects,
      markWorkspaceSaved,
    },
  };
}
