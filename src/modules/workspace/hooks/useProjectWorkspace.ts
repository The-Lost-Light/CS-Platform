import type { DesignTab } from "@modules/c4-editor";
import {
  useRepository,
  fetchGitHubProjectBundle,
  type GitHubProjectLoader,
} from "@modules/repository";
import type { WorkspaceSnapshot, PersonalWorkspace } from "@modules/workspace-model";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useProjectDraft } from "./useProjectDraft";

export type WorkspaceTab = "assignment" | "design" | "github";

/** Defers initial GitHub synchronization until the Repo tab is opened outside history mode. */
export function shouldAutoSyncRepo(
  activeTab: WorkspaceTab,
  suspendRepoSync: boolean,
  initialRepoUrl: string,
  alreadySynced: boolean,
): boolean {
  return (
    !alreadySynced && !suspendRepoSync && activeTab === "github" && Boolean(initialRepoUrl.trim())
  );
}

export function useProjectWorkspace(
  snapshot: WorkspaceSnapshot,
  loadRepository: GitHubProjectLoader = fetchGitHubProjectBundle,
  initialActiveTab: WorkspaceTab = "assignment",
  initialDesignTab: DesignTab = "readme",
  record?: (change: Partial<PersonalWorkspace>, group?: symbol) => void,
  suspendRepoSync = false,
) {
  const [initialRepoUrl, setInitialRepoUrl] = useState(snapshot.draft?.repoUrl ?? "");
  const repository = useRepository(initialRepoUrl, loadRepository, null, undefined, (repoUrl) =>
    record?.({ repoUrl }),
  );
  const draft = useProjectDraft(snapshot.draft, record);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialActiveTab);
  const [designTab, setDesignTab] = useState<DesignTab>(initialDesignTab);
  const autoSynced = useRef(false);
  const triggerInitialSync = useEffectEvent((repoUrl: string) => {
    void repository.handleLoadRepo(repoUrl);
  });
  useEffect(() => {
    if (shouldAutoSyncRepo(activeTab, suspendRepoSync, initialRepoUrl, autoSynced.current)) {
      autoSynced.current = true;
      triggerInitialSync(initialRepoUrl);
    }
  }, [activeTab, initialRepoUrl, suspendRepoSync]);
  return {
    repository,
    applyRemote(this: void, next: PersonalWorkspace, previous: PersonalWorkspace) {
      draft.applyRemote(next, previous);
      if (previous.repoUrl !== next.repoUrl) {
        repository.replaceRemoteUrl(next.repoUrl);
        autoSynced.current = false;
        setInitialRepoUrl(next.repoUrl);
      }
    },
    draft,
    activeTab,
    setActiveTab,
    designTab,
    setDesignTab,
  };
}
