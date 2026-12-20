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

/** Both repository views (Repo tab and history AI analysis tab) share one initial sync. */
export function shouldAutoSyncRepo(
  activeTab: WorkspaceTab,
  inHistoryMode: boolean,
  initialRepoUrl: string,
  alreadySynced: boolean,
  historyTab?: "dashboard" | DesignTab | "analysis",
): boolean {
  const needsRepo = inHistoryMode ? historyTab === "analysis" : activeTab === "github";
  return !alreadySynced && needsRepo && Boolean(initialRepoUrl.trim());
}

export function useProjectWorkspace(
  snapshot: WorkspaceSnapshot,
  loadRepository: GitHubProjectLoader = fetchGitHubProjectBundle,
  initialActiveTab: WorkspaceTab = "assignment",
  initialDesignTab: DesignTab = "readme",
  record?: (change: Partial<PersonalWorkspace>, group?: symbol) => void,
  inHistoryMode = false,
  historyTab?: "dashboard" | DesignTab | "analysis",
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
    if (
      shouldAutoSyncRepo(activeTab, inHistoryMode, initialRepoUrl, autoSynced.current, historyTab)
    ) {
      autoSynced.current = true;
      triggerInitialSync(initialRepoUrl);
    }
  }, [activeTab, historyTab, inHistoryMode, initialRepoUrl]);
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
