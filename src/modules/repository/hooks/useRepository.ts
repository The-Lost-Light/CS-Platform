import { isMessageKey, type MessageKey } from "@modules/i18n";
import {
  isValidWorkspaceRepoUrl,
  parseGitHubRepoUrl,
  resolveWorkspaceRepoUrl,
} from "@shared/githubRepoUrl";
import { useEffect, useState } from "react";

import type { RepoBundle } from "../model/repository";
import {
  fetchGitHubBranchSnapshot,
  fetchGitHubProjectBundle,
  type GitHubBranchLoader,
  type GitHubProjectLoader,
} from "../services/github";

function isAbortError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "name" in err && err.name === "AbortError";
}

/** Coordinates overlapping async requests, aborting superseded or unmounted calls. */
export function createLatestRequestRunner() {
  let latest = 0;
  let activeController: AbortController | null = null;

  return {
    async run<T>(
      load: (signal: AbortSignal) => Promise<T>,
      callbacks: {
        onStart?: () => void;
        onSuccess: (value: T) => void;
        onError: (err: unknown) => void;
        onFinish?: () => void;
      },
    ) {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      const request = ++latest;
      callbacks.onStart?.();
      try {
        const value = await load(controller.signal);
        if (request === latest && !controller.signal.aborted) {
          callbacks.onSuccess(value);
        }
      } catch (err) {
        if (request === latest && !controller.signal.aborted && !isAbortError(err)) {
          callbacks.onError(err);
        }
      } finally {
        if (activeController === controller) activeController = null;
        if (request === latest) callbacks.onFinish?.();
      }
    },
    abort() {
      latest++;
      activeController?.abort();
      activeController = null;
    },
  };
}

function toRepoError(err: unknown): { key: MessageKey } | { message: string } {
  return err instanceof Error
    ? isMessageKey(err.message)
      ? { key: err.message }
      : { message: err.message }
    : { key: "workspace.errors.syncFailed" };
}

export function useRepository(
  defaultRepoUrl: string,
  loadRepository: GitHubProjectLoader = fetchGitHubProjectBundle,
  initialRepoBundle: RepoBundle | null = null,
  loadBranch?: GitHubBranchLoader,
  onUrlChange?: (url: string) => void,
) {
  const [repoUrlInput, setRepoUrlInputState] = useState(defaultRepoUrl);
  const [repoUrl, setRepoUrl] = useState(() => resolveWorkspaceRepoUrl(defaultRepoUrl));
  const setRepoUrlInput = (next: string) => {
    setRepoUrlInputState(next);
    setRepoUrl((current) => resolveWorkspaceRepoUrl(next, current));
    if (isValidWorkspaceRepoUrl(next)) onUrlChange?.(next.trim());
  };
  const [repoBundle, setRepoBundle] = useState<RepoBundle | null>(initialRepoBundle);
  const [isEditingRepo, setIsEditingRepo] = useState(false);
  const [isLoadingRepo, setIsLoadingRepo] = useState(false);
  const [repoError, setRepoError] = useState<{ key: MessageKey } | { message: string } | null>(
    null,
  );
  const [runner] = useState(() => createLatestRequestRunner());
  useEffect(() => () => runner.abort(), [runner]);
  const resolveBranch: GitHubBranchLoader =
    loadBranch ??
    (loadRepository === fetchGitHubProjectBundle
      ? fetchGitHubBranchSnapshot
      : async (targetUrl, branch, signal) => {
          const bundle = await loadRepository(targetUrl, branch, signal);
          return {
            selectedBranch: bundle.selectedBranch,
            commits: bundle.commits,
            totalCommits: bundle.totalCommits ?? bundle.commits.length,
            fileTree: bundle.fileTree,
            rateLimit: bundle.rateLimit,
          };
        });

  function loadLatest<T>(load: (signal: AbortSignal) => Promise<T>, apply: (value: T) => void) {
    return runner.run(load, {
      onStart: () => {
        setIsLoadingRepo(true);
        setRepoError(null);
      },
      onSuccess: apply,
      onError: (err) => setRepoError(toRepoError(err)),
      onFinish: () => setIsLoadingRepo(false),
    });
  }

  const handleLoadRepo = (targetUrl = repoUrlInput, branch?: string) => {
    const sameRepo =
      repoBundle &&
      parseGitHubRepoUrl(targetUrl)?.fullKey.toLowerCase() ===
        repoBundle.repo.full_name.toLowerCase();
    const targetBranch = branch ?? (sameRepo ? repoBundle.selectedBranch : undefined);
    return loadLatest(
      (signal) => loadRepository(targetUrl, targetBranch, signal),
      (bundle) => {
        setRepoBundle(bundle);
        setIsEditingRepo(false);
      },
    );
  };

  const switchBranch = (branch: string) => {
    if (!repoBundle) return;
    const targetRepo = repoBundle.repo.full_name;
    return loadLatest(
      (signal) => resolveBranch(targetRepo, branch, signal),
      (snapshot) => {
        setRepoBundle((current) =>
          current && current.repo.full_name.toLowerCase() === targetRepo.toLowerCase()
            ? {
                ...current,
                selectedBranch: snapshot.selectedBranch,
                commits: snapshot.commits,
                totalCommits: snapshot.totalCommits,
                fileTree: snapshot.fileTree,
                ...(snapshot.rateLimit ? { rateLimit: snapshot.rateLimit } : {}),
              }
            : current,
        );
      },
    );
  };

  return {
    replaceRemoteUrl(url: string) {
      runner.abort();
      setIsLoadingRepo(false);
      setRepoBundle(null);
      setRepoError(null);
      setRepoUrlInputState((current) => (isValidWorkspaceRepoUrl(current) ? url : current));
      setRepoUrl(url);
    },
    repoUrl,
    repoUrlInput,
    setRepoUrlInput,
    repoBundle,
    isEditingRepo,
    startEditingRepo: () => {
      if (!repoUrlInput.trim() && repoBundle?.repo) {
        setRepoUrlInput(repoBundle.repo.html_url || repoBundle.repo.full_name);
      }
      setIsEditingRepo(true);
    },
    isLoadingRepo,
    repoError,
    handleLoadRepo,
    handleBranchChange: (branch: string) => {
      void switchBranch(branch);
    },
  };
}
