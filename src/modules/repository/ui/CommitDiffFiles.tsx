import { useI18n } from "@modules/i18n";
import { Button, FeedbackBanner } from "@shared/ui";
import { ChevronRight, LoaderCircle } from "lucide-react";

import type { DiffMode } from "../model/diff";
import type { RepoCommit } from "../model/repository";
import { RepoDiff } from "./RepoDiff";

export interface CommitDiffFilesProps {
  files?: RepoCommit["files"];
  diffError?: boolean;
  hasMoreFiles?: boolean;
  isLoading: boolean;
  isLoadingMoreFiles?: boolean;
  onLoadMoreFiles?: () => void;
  onRetry?: () => void;
  diffMode: DiffMode;
  defaultOpenCount?: number;
}

export function CommitDiffFiles({
  files,
  diffError,
  hasMoreFiles,
  isLoading,
  isLoadingMoreFiles = false,
  onLoadMoreFiles,
  onRetry,
  diffMode,
  defaultOpenCount = 0,
}: CommitDiffFilesProps) {
  const { t } = useI18n();

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-xs text-on-muted py-2">
        <LoaderCircle aria-hidden="true" className="w-4 h-4 animate-spin shrink-0" />
        <span>{t("common.loading")}</span>
      </div>
    );
  }

  return (
    <>
      {(diffError || !files) && (
        <FeedbackBanner
          kind="error"
          className="text-xs"
          retryLabel={onRetry ? t("auth.retry") : undefined}
          onRetry={onRetry}
        >
          {t("github.diff.loadFailed")}
        </FeedbackBanner>
      )}
      {!diffError && files?.length === 0 && (
        <p className="text-xs text-on-muted">{t("github.diff.noFiles")}</p>
      )}
      {files?.map((f, index) => (
        <details
          key={f.filename}
          open={index < defaultOpenCount ? true : undefined}
          className="group/file rounded-xl border border-outline-subtle overflow-hidden bg-surface"
        >
          <summary className="ui-diff-file-summary">
            <div className="flex items-center gap-2 min-w-0">
              <ChevronRight
                aria-hidden="true"
                className="w-3.5 h-3.5 text-on-muted shrink-0 transition-transform group-open/file:rotate-90"
              />
              <span className="text-on-surface truncate">{f.filename}</span>
            </div>
            <span className="shrink-0">
              <span className="text-success">+{f.additions}</span>{" "}
              <span className="text-danger">-{f.deletions}</span>
            </span>
          </summary>
          <div className="border-t border-outline-subtle">
            {f.patch ? (
              <RepoDiff patch={f.patch} mode={diffMode} />
            ) : (
              <p className="p-3 text-xs text-on-muted">{t("github.diff.noPatch")}</p>
            )}
          </div>
        </details>
      ))}
      {hasMoreFiles && onLoadMoreFiles && (
        <div className="pt-1 flex justify-center">
          <Button
            variant="outlined"
            loading={isLoadingMoreFiles}
            disabled={isLoadingMoreFiles}
            onClick={onLoadMoreFiles}
            iconClassName="w-3.5 h-3.5"
            className="w-full"
          >
            <span>{isLoadingMoreFiles ? t("common.loading") : t("github.diff.loadMoreFiles")}</span>
          </Button>
        </div>
      )}
    </>
  );
}
