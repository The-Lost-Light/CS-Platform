import { useI18n } from "@modules/i18n";
import { Chip, Dialog, SegmentedControl } from "@shared/ui";
import { ExternalLink, GitCommitHorizontal } from "lucide-react";
import { useState } from "react";

import { useCommitDetails } from "../hooks/useCommitDetails";
import type { DiffMode } from "../model/diff";
import type { GitHubCommitDetailsLoader } from "../services/github";
import { CommitDiffFiles } from "./CommitDiffFiles";

export interface CommitDiffTarget {
  sha: string;
  message: string;
  author?: string;
  time?: string;
  branchName?: string;
  isLate?: boolean;
  lateLabel?: string;
}

export function CommitDiffDialog({
  repo,
  commit,
  onDismiss,
  loadCommitDetails,
}: {
  repo: string;
  commit: CommitDiffTarget;
  onDismiss: () => void;
  loadCommitDetails?: GitHubCommitDetailsLoader;
}) {
  const { t } = useI18n();
  const [diffMode, setDiffMode] = useState<DiffMode>("unified");
  const { details, isLoading, isLoadingMore, loadMoreFiles, retry } = useCommitDetails({
    repo,
    sha: commit.sha,
    loadCommitDetails,
  });

  const trimmedMessage = commit.message.trim();
  const newlineIndex = trimmedMessage.indexOf("\n");
  const headline =
    newlineIndex === -1
      ? trimmedMessage || commit.sha.slice(0, 8)
      : trimmedMessage.slice(0, newlineIndex).trim() || commit.sha.slice(0, 8);
  const body = newlineIndex === -1 ? "" : trimmedMessage.slice(newlineIndex + 1).trim();

  return (
    <Dialog
      size="xl"
      closeOnBackdropClick
      icon={GitCommitHorizontal}
      title={headline}
      closeLabel={t("common.close")}
      onDismiss={onDismiss}
      headerAction={
        <SegmentedControl
          size="sm"
          value={diffMode}
          onChange={setDiffMode}
          options={[
            { value: "unified", label: t("github.diff.unified") },
            { value: "split", label: t("github.diff.split") },
          ]}
        />
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-outline-subtle text-xs text-on-muted">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <Chip size="sm" variant="secondary" mono>
            {commit.sha.slice(0, 8)}
          </Chip>
          {commit.branchName && (
            <span>
              {t("github.branchLabel")}
              <span className="font-mono font-semibold text-on-surface">{commit.branchName}</span>
            </span>
          )}
          {commit.author && (
            <span>
              {t("github.authorLabel")}
              <bdi className="font-semibold text-on-surface">{commit.author}</bdi>
            </span>
          )}
          {commit.time && <span className="font-mono">{commit.time}</span>}
          {commit.isLate && commit.lateLabel && (
            <Chip size="sm" variant="warning">
              {commit.lateLabel}
            </Chip>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {details?.stats && (
            <span className="font-mono text-[11px]">
              <span className="text-success">+{details.stats.additions}</span>{" "}
              <span className="text-danger">-{details.stats.deletions}</span>
            </span>
          )}
          <a
            href={`https://github.com/${repo}/commit/${commit.sha}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            <span>{t("github.viewOnGitHub")}</span>
            <ExternalLink aria-hidden="true" className="size-3.5" />
          </a>
        </div>
      </div>

      {body && (
        <p className="rounded-xl border border-outline-subtle bg-surface-sunken px-3.5 py-2.5 text-xs text-on-surface whitespace-pre-wrap wrap-anywhere">
          {body}
        </p>
      )}

      <CommitDiffFiles
        files={details?.files}
        diffError={details?.diffError}
        hasMoreFiles={details?.hasMoreFiles}
        isLoading={isLoading}
        isLoadingMoreFiles={isLoadingMore}
        onLoadMoreFiles={() => {
          void loadMoreFiles();
        }}
        onRetry={retry}
        diffMode={diffMode}
        defaultOpenCount={3}
      />
    </Dialog>
  );
}
