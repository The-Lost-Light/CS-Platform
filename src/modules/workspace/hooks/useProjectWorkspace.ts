import type { DesignTab } from "@modules/c4-editor";
import {
  useRepository,
  fetchGitHubProjectBundle,
  type GitHubProjectLoader,
} from "@modules/repository";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { WorkspaceSnapshot, PersonalWorkspace } from "../model/personalWorkspace";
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
  const initialRepoUrl = snapshot.draft?.repoUrl ?? "";
  const repository = useRepository(initialRepoUrl, loadRepository);
  const draft = useProjectDraft(snapshot.draft, record);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialActiveTab);
  const [designTab, setDesignTab] = useState<DesignTab>(initialDesignTab);
  const autoSynced = useRef(false);
  const triggerInitialSync = useEffectEvent((repoUrl: string) => {
    void repository.handleLoadRepo(repoUrl);
  });
  useEffect(() => {
    record?.({ repoUrl: repository.repoUrl.trim() });
  }, [record, repository.repoUrl]);
  useEffect(() => {
    if (shouldAutoSyncRepo(activeTab, suspendRepoSync, initialRepoUrl, autoSynced.current)) {
      autoSynced.current = true;
      triggerInitialSync(initialRepoUrl);
    }
  }, [activeTab, initialRepoUrl, suspendRepoSync]);
  return {
    repository,
    draft,
    activeTab,
    setActiveTab,
    designTab,
    setDesignTab,
  };
}
