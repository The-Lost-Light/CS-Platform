import { useI18n } from "@modules/i18n";
import type { Project } from "@modules/projects";
import {
  BranchSelector,
  useBranchPagination,
  type RepoBundle,
  type useRepository,
} from "@modules/repository";
import type { WorkspaceSnapshot } from "@modules/workspace-model";
import type { SavedCommitAnalysis } from "@shared/analysisApi";
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  FeedbackBanner,
  LoadingPanel,
  Panel,
} from "@shared/ui";
import { useAsyncLoad } from "@shared/useAsyncLoad";
import { RefreshCw, Sparkles } from "lucide-react";
import { useState } from "react";

import type { AnalysisSubjectIdentity } from "../model/commitAnalysis";
import { loadPlatformAnalysis } from "../services/commitAnalysis";
import type { DesignHistorySessions } from "../services/workspaceApi";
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
  const pages = useBranchPagination(bundle);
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
  project,
  repository,
  snapshot,
  designSessions,
  onOpenC4Compare,
  subjectIdentity,
}: {
  project: Project;
  repository: ReturnType<typeof useRepository>;
  snapshot: WorkspaceSnapshot;
  designSessions?: DesignHistorySessions | null;
  onOpenC4Compare?: () => void;
  subjectIdentity?: AnalysisSubjectIdentity;
}) {
  const { t } = useI18n();
  const { repoBundle: bundle, isLoadingRepo, repoError, repoUrl } = repository;
  const loadKey = JSON.stringify([project.id, snapshot.accountId]);
  const platform = useAsyncLoad(
    (signal) => loadPlatformAnalysis(project.id, snapshot.accountId, signal),
    { key: loadKey, enabled: Boolean(repoUrl) },
  );
  const provider = platform.data?.provider ?? null;
  const [localAnalyses, setLocalAnalyses] = useState<Record<string, SavedCommitAnalysis>>({});
  const branchKey = bundle
    ? JSON.stringify([project.id, snapshot.accountId, bundle.selectedBranch])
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

  if (!repoUrl) {
    return (
      <Card as="section">
        <CardHeader icon={Sparkles} title={t("analysis.title")} truncateTitle={false} />
        <div className="p-5 sm:p-6">
          <EmptyState>{t("analysis.noRepo")}</EmptyState>
        </div>
      </Card>
    );
  }

  const repoControls = (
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
    </div>
  );

  const statusNotices = (
    <>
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
    </>
  );

  if (isLoadingRepo || !bundle || !snapshot.draft) {
    return (
      <Card as="section">
        <CardHeader icon={Sparkles} title={t("analysis.title")} truncateTitle={false} />
        <div className="p-5 sm:p-6 space-y-5">
          <Panel className="p-4 space-y-3">
            {repoControls}
            {statusNotices}
          </Panel>
          {isLoadingRepo && <LoadingPanel label={t("common.loading")} />}
        </div>
      </Card>
    );
  }

  return (
    <AnalysisTimeline
      key={JSON.stringify([
        project.id,
        snapshot.accountId,
        snapshot.revision,
        bundle.repo.full_name,
        bundle.selectedBranch,
        bundle.commits[0]?.sha,
      ])}
      project={project}
      subjectId={snapshot.accountId}
      workspaceRevision={snapshot.revision}
      bundle={bundle}
      draft={snapshot.draft}
      provider={provider}
      savedAnalysis={savedAnalysis}
      onSavedAnalysis={(saved) =>
        setLocalAnalyses((prev) => ({
          ...prev,
          [JSON.stringify([project.id, snapshot.accountId, saved.branch])]: saved,
        }))
      }
      subjectIdentity={subjectIdentity}
      designSessions={designSessions}
      onOpenC4Compare={onOpenC4Compare}
      repoControls={repoControls}
      statusNotices={statusNotices}
    />
  );
}
