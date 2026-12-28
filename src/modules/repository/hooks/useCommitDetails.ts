import { useCallback, useEffect, useRef, useState } from "react";

import { appendUniqueBy, type RepoCommitDetails } from "../model/repository";
import {
  fetchGitHubCommitDetails,
  getCachedCommitDetails,
  type GitHubCommitDetailsLoader,
} from "../services/github";

interface CommitDetailsState {
  key: string;
  details: RepoCommitDetails | null;
  nextPage: number;
  loading: boolean;
  loadingMore: boolean;
}

function readValidCachedDetails(repo: string, sha: string): RepoCommitDetails | null {
  const cached = getCachedCommitDetails(repo, sha, 1);
  return cached && Array.isArray(cached.files) && !cached.diffError ? cached : null;
}

export function useCommitDetails({
  repo,
  sha,
  loadCommitDetails = fetchGitHubCommitDetails,
}: {
  repo: string;
  sha: string;
  loadCommitDetails?: GitHubCommitDetailsLoader;
}) {
  const targetKey = `${repo.toLowerCase()}:${sha.trim()}`;
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState<CommitDetailsState>(() => {
    const cached = readValidCachedDetails(repo, sha);
    return {
      key: targetKey,
      details: cached,
      nextPage: cached ? Math.max(2, Math.floor((cached.files?.length ?? 0) / 100) + 1) : 2,
      loading: !cached,
      loadingMore: false,
    };
  });

  const loadMoreControllerRef = useRef<AbortController | null>(null);

  const cachedForCurrent = state.key === targetKey ? null : readValidCachedDetails(repo, sha);
  const activeState: CommitDetailsState =
    state.key === targetKey
      ? state
      : {
          key: targetKey,
          details: cachedForCurrent,
          nextPage: cachedForCurrent
            ? Math.max(2, Math.floor((cachedForCurrent.files?.length ?? 0) / 100) + 1)
            : 2,
          loading: !cachedForCurrent,
          loadingMore: false,
        };

  useEffect(() => {
    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = null;
    return () => {
      loadMoreControllerRef.current?.abort();
      loadMoreControllerRef.current = null;
    };
  }, [targetKey]);

  useEffect(() => {
    const cached = reloadToken === 0 ? readValidCachedDetails(repo, sha) : null;
    if (cached) {
      return;
    }
    const controller = new AbortController();
    void loadCommitDetails(repo, sha, 1, controller.signal).then(
      (details) => {
        if (controller.signal.aborted) return;
        setState({
          key: targetKey,
          details: Array.isArray(details.files) ? details : { ...details, diffError: true },
          nextPage: Math.max(2, Math.floor((details.files?.length ?? 0) / 100) + 1),
          loading: false,
          loadingMore: false,
        });
      },
      () => {
        if (controller.signal.aborted) return;
        setState({
          key: targetKey,
          details: { sha, diffError: true },
          nextPage: 2,
          loading: false,
          loadingMore: false,
        });
      },
    );
    return () => controller.abort();
  }, [repo, sha, targetKey, loadCommitDetails, reloadToken]);

  const loadMoreFiles = useCallback(async () => {
    const current = activeState.details;
    if (!current?.hasMoreFiles || activeState.loadingMore || activeState.loading) return;
    const pageToFetch = activeState.nextPage;
    loadMoreControllerRef.current?.abort();
    const controller = new AbortController();
    loadMoreControllerRef.current = controller;

    setState({
      ...activeState,
      loadingMore: true,
    });
    try {
      const incoming = await loadCommitDetails(repo, sha, pageToFetch, controller.signal);
      if (controller.signal.aborted) return;
      if (incoming.diffError || !Array.isArray(incoming.files)) {
        setState((prev) =>
          prev.key !== targetKey
            ? prev
            : {
                ...prev,
                details: {
                  ...(prev.details ?? current),
                  diffError: true,
                  hasMoreFiles: true,
                },
                loadingMore: false,
              },
        );
        return;
      }
      setState((prev) => {
        if (prev.key !== targetKey) return prev;
        const base = prev.details ?? current;
        return {
          ...prev,
          details: {
            sha,
            stats: incoming.stats ?? base.stats,
            files: appendUniqueBy(base.files ?? [], incoming.files ?? [], (file) => file.filename),
            diffError: undefined,
            hasMoreFiles: Boolean(incoming.hasMoreFiles),
          },
          nextPage: pageToFetch + 1,
          loadingMore: false,
        };
      });
    } catch {
      if (controller.signal.aborted) return;
      setState((prev) =>
        prev.key !== targetKey
          ? prev
          : {
              ...prev,
              details: {
                ...(prev.details ?? current),
                diffError: true,
                hasMoreFiles: true,
              },
              loadingMore: false,
            },
      );
    } finally {
      if (loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null;
      }
    }
  }, [activeState, loadCommitDetails, repo, sha, targetKey]);

  const retry = useCallback(() => {
    if (Array.isArray(activeState.details?.files) && activeState.details.hasMoreFiles) {
      void loadMoreFiles();
      return;
    }
    setState({
      key: targetKey,
      details: null,
      nextPage: 2,
      loading: true,
      loadingMore: false,
    });
    setReloadToken((value) => value + 1);
  }, [activeState.details, loadMoreFiles, targetKey]);

  return {
    details: activeState.details,
    isLoading: activeState.loading,
    isLoadingMore: activeState.loadingMore,
    loadMoreFiles,
    retry,
  };
}
