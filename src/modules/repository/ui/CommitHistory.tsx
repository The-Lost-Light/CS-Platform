import { useI18n } from "@modules/i18n";
import { Button, Card, CardHeader, Chip, EmptyState, Panel, SegmentedControl } from "@shared/ui";
import { ChevronDown, ChevronRight, GitBranch, GitCommit, GitMerge, Tag } from "lucide-react";
import { useMemo, useState } from "react";

import type { DiffMode } from "../model/diff";
import { buildGitGraph } from "../model/gitGraph";
import type { RepoBranch, RepoBundle, RepoTag } from "../model/repository";
import { CommitExpandedDetails } from "./CommitExpandedDetails";
import { CommitGraphRail, getCommitGraphGutterWidth, type GraphRailHover } from "./CommitGraphRail";

export function CommitHistory({
  commits,
  totalCommits,
  expandedCommitSha,
  setExpandedCommitSha,
  loadingCommitSha = null,
  loadingMoreFilesCommitSha = null,
  onLoadMoreCommitFiles,
  hasMoreCommits,
  isLoadingMore = false,
  onLoadMore,
  diffMode,
  setDiffMode,
  branches = [],
  tags = [],
  defaultBranch = "main",
  selectedBranch,
}: Pick<RepoBundle, "commits" | "totalCommits"> & {
  expandedCommitSha: string | null;
  setExpandedCommitSha: (value: string | null) => void;
  loadingCommitSha?: string | null;
  loadingMoreFilesCommitSha?: string | null;
  onLoadMoreCommitFiles?: (sha: string) => void;
  hasMoreCommits?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  diffMode: DiffMode;
  setDiffMode: (value: DiffMode) => void;
  branches?: RepoBranch[];
  tags?: RepoTag[];
  defaultBranch?: string;
  selectedBranch?: string;
}) {
  const { t, locale } = useI18n();
  const [hoveredGraph, setHoveredGraph] = useState<(GraphRailHover & { rowSha: string }) | null>(
    null,
  );
  const resolvedTotalCommits = Math.max(totalCommits ?? commits.length, commits.length);
  const showLoadMore = hasMoreCommits ?? commits.length < resolvedTotalCommits;

  const currentBranchRefs = useMemo<RepoBranch[]>(() => {
    if (!selectedBranch) return [];
    const matched = branches.find((branch) => branch.name === selectedBranch);
    if (matched) return [matched];
    const headSha = commits[0]?.sha;
    return headSha ? [{ name: selectedBranch, protected: false, commit: { sha: headSha } }] : [];
  }, [branches, selectedBranch, commits]);

  const model = useMemo(
    () =>
      buildGitGraph({
        commits,
        branches: currentBranchRefs,
        knownBranches: branches,
        tags,
        defaultBranch,
        selectedBranch,
      }),
    [commits, currentBranchRefs, branches, tags, defaultBranch, selectedBranch],
  );

  const gutterWidth = getCommitGraphGutterWidth(model.maxColumns);

  return (
    <Card as="div" overflowHidden className="lg:col-span-8 min-w-0 flex flex-col h-180">
      <CardHeader
        icon={GitCommit}
        iconSize="sm"
        headingAs="h3"
        title={t("github.commitCount", { count: resolvedTotalCommits.toLocaleString(locale) })}
        titleClassName="text-sm"
        layoutClassName="min-h-16 flex flex-wrap items-center justify-between gap-2 shrink-0"
        actions={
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
      />

      <div className="p-5 flex-1 min-h-0 flex flex-col">
        <div className="flex-1 min-h-0 space-y-3 overflow-y-auto pr-1">
          {model.rows.length === 0 ? (
            <EmptyState>{t("github.graph.empty")}</EmptyState>
          ) : (
            <Panel className="overflow-hidden" onMouseLeave={() => setHoveredGraph(null)}>
              {model.rows.map((row) => {
                const c = row.commit;
                const isExpanded = expandedCommitSha === c.sha;
                const isLoadingCommit = loadingCommitSha === c.sha;
                const title = (c.commit?.message || "").split("\n")[0];

                return (
                  <div
                    key={c.sha}
                    className="flex items-stretch border-b last:border-b-0 border-outline-subtle/60"
                  >
                    <CommitGraphRail
                      row={row}
                      gutterWidth={gutterWidth}
                      isExpanded={isExpanded}
                      activeHoverBranch={hoveredGraph?.branchName ?? null}
                      tooltip={hoveredGraph?.rowSha === c.sha ? hoveredGraph : null}
                      onHoverChange={(hover) =>
                        setHoveredGraph(hover ? { ...hover, rowSha: c.sha } : null)
                      }
                    />

                    <div className="flex-1 min-w-0">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedCommitSha(isExpanded ? null : c.sha)}
                        className="w-full min-h-[44px] px-3 py-2 text-left flex items-center justify-between gap-2.5 hover:bg-surface-hover transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <Chip variant="secondary" size="sm" mono className="px-2 shrink-0">
                            {c.sha.slice(0, 7)}
                          </Chip>
                          {row.isMerge && (
                            <Chip variant="primary" size="sm" icon={GitMerge} className="shrink-0">
                              {t("github.graph.mergeBadge")}
                            </Chip>
                          )}
                          {row.branches.map((branch) => (
                            <Chip
                              key={branch.name}
                              variant="success"
                              size="sm"
                              mono
                              icon={GitBranch}
                              className="max-w-36 shrink-0"
                            >
                              <span className="truncate">{branch.name}</span>
                            </Chip>
                          ))}
                          {row.tags.map((tag) => (
                            <Chip
                              key={tag.name}
                              variant="warning"
                              size="sm"
                              mono
                              icon={Tag}
                              className="max-w-32 shrink-0"
                            >
                              <span className="truncate">{tag.name}</span>
                            </Chip>
                          ))}
                          <span className="text-xs font-bold text-on-surface truncate min-w-0 flex-1">
                            {title}
                          </span>
                        </div>

                        {isExpanded ? (
                          <ChevronDown
                            aria-hidden="true"
                            className="w-4 h-4 text-on-muted shrink-0"
                          />
                        ) : (
                          <ChevronRight
                            aria-hidden="true"
                            className="w-4 h-4 text-on-muted shrink-0"
                          />
                        )}
                      </button>

                      {isExpanded && (
                        <div className="p-3.5 border-t border-outline-subtle space-y-3 bg-surface-container/70">
                          <CommitExpandedDetails
                            commit={c}
                            branchName={row.branchName}
                            isLoadingCommit={isLoadingCommit}
                            loadingMoreFilesCommitSha={loadingMoreFilesCommitSha}
                            onLoadMoreCommitFiles={onLoadMoreCommitFiles}
                            diffMode={diffMode}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </Panel>
          )}

          {showLoadMore && (
            <div className="pt-1 flex justify-center">
              <Button
                variant="outlined"
                loading={isLoadingMore}
                disabled={isLoadingMore}
                onClick={onLoadMore}
                iconClassName="w-3.5 h-3.5"
                className="w-full"
              >
                <span>{isLoadingMore ? t("common.loading") : t("github.loadMoreCommits")}</span>
              </Button>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
