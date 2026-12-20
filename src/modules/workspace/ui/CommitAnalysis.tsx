import { useI18n } from "@modules/i18n";
import {
  BranchSelector,
  fetchGitHubBranchesPage,
  useBranchPagination,
  type RepoBundle,
  type useRepository,
} from "@modules/repository";
import type { WorkspaceSnapshot } from "@modules/workspace-model";
import type { SavedCommitAnalysis } from "@shared/analysisApi";
import { Button, Card, CardHeader, EmptyState, FeedbackBanner, LoadingPanel } from "@shared/ui";
import { useAsyncLoad } from "@shared/useAsyncLoad";
import { RefreshCw, Sparkles } from "lucide-react";
import { useState } from "react";

import { loadPlatformAnalysis } from "../services/commitAnalysis";
import { AnalysisTimeline } from "./AnalysisTimeline";

function BranchPicker({
  bundle,
  busy,
  onChange,
}: {
  bundle: RepoBundle;
  busy: boolean;
  onChange: (branch: string) => void;
}) {
  const pages = useBranchPagination(bundle, fetchGitHubBranchesPage);
  return (
    <BranchSelector
      {...pages}
      defaultBranch={bundle.repo.default_branch}
      selectedBranch={bundle.selectedBranch}
      onBranchChange={onChange}
      isLoading={busy}
      onLoadMoreBranches={() => void pages.loadMoreBranches()}
    />
  );
}

export default function CommitAnalysis({
  projectId = "",
  repository,
  snapshot,
  dueDate,
}: {
  projectId?: string;
  repository: ReturnType<typeof useRepository>;
  snapshot: WorkspaceSnapshot;
  dueDate: string;
}) {
  const { t } = useI18n();
  const loadKey = JSON.stringify([projectId, snapshot.accountId]);
  const platform = useAsyncLoad(
    (signal) => loadPlatformAnalysis(projectId, snapshot.accountId, signal),
    { key: loadKey },
  );
  const provider = platform.data?.provider ?? null;
  const [localAnalyses, setLocalAnalyses] = useState<Record<string, SavedCommitAnalysis>>({});
  const { repoBundle: bundle, isLoadingRepo, repoError, repoUrl } = repository;
  const branchKey = bundle
    ? JSON.stringify([projectId, snapshot.accountId, bundle.selectedBranch])
    : "";
  const serverSaved = bundle
    ? (platform.data?.analyses.find((entry) => entry.branch === bundle.selectedBranch) ?? null)
    : null;
  const localSaved = branchKey ? (localAnalyses[branchKey] ?? null) : null;
  const savedAnalysis =
    serverSaved && localSaved
      ? localSaved.analyzedAt >= serverSaved.analyzedAt
        ? localSaved
        : serverSaved
      : (localSaved ?? serverSaved);
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader icon={Sparkles} title={t("analysis.title")} truncateTitle={false} />
        <div className="p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {bundle && (
              <>
                <strong className="wrap-anywhere">{bundle.repo.full_name}</strong>
                <BranchPicker
                  bundle={bundle}
                  busy={isLoadingRepo}
                  onChange={repository.handleBranchChange}
                />
              </>
            )}
            {repoUrl && (
              <Button
                variant="ghost"
                icon={RefreshCw}
                size="sm"
                loading={isLoadingRepo}
                disabled={isLoadingRepo}
                onClick={() => void repository.handleLoadRepo()}
              >
                {t("workspace.sync")}
              </Button>
            )}
          </div>
          {repoError && (
            <FeedbackBanner kind="error">
              {"key" in repoError ? t(repoError.key) : repoError.message}
            </FeedbackBanner>
          )}
          {platform.error && (
            <FeedbackBanner kind="error" retryLabel={t("auth.retry")} onRetry={platform.reload}>
              {t("analysis.config")}
            </FeedbackBanner>
          )}
          {!platform.error && (
            <p className="text-sm text-on-surface wrap-anywhere">
              {provider
                ? t("analysis.platform", { origin: provider.origin, model: provider.model })
                : platform.loading
                  ? t("common.loading")
                  : t("analysis.setup")}
            </p>
          )}
          {provider && (
            <p className="text-xs leading-relaxed text-on-muted">{t("analysis.disclosure")}</p>
          )}
        </div>
      </Card>
      {!repoUrl ? (
        <EmptyState>{t("analysis.noRepo")}</EmptyState>
      ) : isLoadingRepo ? (
        <LoadingPanel label={t("common.loading")} />
      ) : bundle && snapshot.draft ? (
        <AnalysisTimeline
          key={JSON.stringify([
            projectId,
            snapshot.accountId,
            snapshot.revision,
            bundle.repo.full_name,
            bundle.selectedBranch,
            bundle.commits[0]?.sha,
          ])}
          projectId={projectId}
          subjectId={snapshot.accountId}
          workspaceRevision={snapshot.revision}
          bundle={bundle}
          draft={snapshot.draft}
          provider={provider}
          savedAnalysis={savedAnalysis}
          onSavedAnalysis={(saved) =>
            setLocalAnalyses((prev) => ({
              ...prev,
              [JSON.stringify([projectId, snapshot.accountId, saved.branch])]: saved,
            }))
          }
          dueDate={dueDate}
        />
      ) : null}
    </div>
  );
}
