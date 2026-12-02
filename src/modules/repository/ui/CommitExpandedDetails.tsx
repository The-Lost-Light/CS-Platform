import { useI18n } from "@modules/i18n";
import { Button, FeedbackBanner } from "@shared/ui";
import { ChevronRight, LoaderCircle } from "lucide-react";

import type { DiffMode } from "../model/diff";
import type { RepoCommit } from "../model/repository";
import { RepoDiff } from "./RepoDiff";

export function CommitExpandedDetails({
  commit,
  branchName,
  isLoadingCommit,
  loadingMoreFilesCommitSha = null,
  onLoadMoreCommitFiles,
  diffMode,
}: {
  commit: RepoCommit;
  branchName?: string;
  isLoadingCommit: boolean;
  loadingMoreFilesCommitSha?: string | null;
  onLoadMoreCommitFiles?: (sha: string) => void;
  diffMode: DiffMode;
}) {
  const { t, locale } = useI18n();
  const author = commit.commit?.author?.name || commit.author?.login || "Developer";
  const commitDate = new Date(commit.commit?.author?.date || "");
  const dateStr = Number.isNaN(commitDate.getTime()) ? "" : commitDate.toLocaleDateString(locale);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-outline-subtle text-xs text-on-muted">
        <div className="flex flex-wrap items-center gap-y-1 min-w-0">
          {branchName && (
            <>
              <span>
                {t("github.branchLabel")}
                <span className="font-mono font-semibold text-on-surface">{branchName}</span>
              </span>
              <span aria-hidden="true" className="mx-1.5">
                ·
              </span>
            </>
          )}
          <span>
            {t("github.authorLabel")}
            <span className="font-semibold text-on-surface">{author}</span>
            {dateStr && (
              <>
                {t("github.dateLabel")}
                <span className="font-mono">{dateStr}</span>
              </>
            )}
          </span>
        </div>
        {commit.stats && (
          <span className="font-mono text-[11px] shrink-0">
            <span className="text-success">+{commit.stats.additions}</span>{" "}
            <span className="text-danger">-{commit.stats.deletions}</span>
          </span>
        )}
      </div>

      {isLoadingCommit ? (
        <div className="flex items-center gap-2 text-xs text-on-muted py-2">
          <LoaderCircle aria-hidden="true" className="w-4 h-4 animate-spin shrink-0" />
          <span>{t("common.loading")}</span>
        </div>
      ) : (
        <>
          {(commit.diffError || !commit.files) && (
            <FeedbackBanner kind="error" className="text-xs">
              {t("github.diff.loadFailed")}
            </FeedbackBanner>
          )}
          {!commit.diffError && commit.files?.length === 0 && (
            <p className="text-xs text-on-muted">{t("github.diff.noFiles")}</p>
          )}
          {commit.files?.map((f) => (
            <details
              key={f.filename}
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
          {commit.hasMoreFiles && onLoadMoreCommitFiles && (
            <div className="pt-1 flex justify-center">
              <Button
                variant="outlined"
                loading={loadingMoreFilesCommitSha === commit.sha}
                disabled={loadingMoreFilesCommitSha === commit.sha}
                onClick={() => onLoadMoreCommitFiles(commit.sha)}
                iconClassName="w-3.5 h-3.5"
                className="w-full"
              >
                <span>
                  {loadingMoreFilesCommitSha === commit.sha
                    ? t("common.loading")
                    : t("github.diff.loadMoreFiles")}
                </span>
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
