import { useI18n } from "@modules/i18n";

import type { DiffMode } from "../model/diff";
import type { RepoCommit } from "../model/repository";
import { CommitDiffFiles } from "./CommitDiffFiles";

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

      <CommitDiffFiles
        files={commit.files}
        diffError={commit.diffError}
        hasMoreFiles={commit.hasMoreFiles}
        isLoading={isLoadingCommit}
        isLoadingMoreFiles={loadingMoreFilesCommitSha === commit.sha}
        onLoadMoreFiles={
          onLoadMoreCommitFiles ? () => onLoadMoreCommitFiles(commit.sha) : undefined
        }
        diffMode={diffMode}
      />
    </>
  );
}
