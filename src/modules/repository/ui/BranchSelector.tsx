import { useI18n } from "@modules/i18n";
import { Button, DropdownSelect, type DropdownSelectOption } from "@shared/ui";
import { GitBranch, LoaderCircle } from "lucide-react";

import type { RepoBranch } from "../model/repository";

interface BranchSelectorProps {
  defaultBranch: string;
  branches: RepoBranch[];
  totalBranches: number;
  selectedBranch: string;
  onBranchChange: (branch: string) => void;
  isLoading?: boolean;
  hasMoreBranches?: boolean;
  isLoadingMoreBranches?: boolean;
  onLoadMoreBranches?: () => void;
  initialOpen?: boolean;
}

export function BranchSelector({
  defaultBranch,
  branches,
  totalBranches,
  selectedBranch,
  onBranchChange,
  isLoading = false,
  hasMoreBranches = false,
  isLoadingMoreBranches = false,
  onLoadMoreBranches,
  initialOpen = false,
}: BranchSelectorProps) {
  const { t, locale } = useI18n();

  const branchNames = Array.from(
    new Set([defaultBranch || "main", ...branches.map((b) => b.name), selectedBranch]),
  );
  const options: DropdownSelectOption[] = branchNames.map((name) => {
    const isSelected = name === selectedBranch;
    return {
      value: name,
      label: name,
      title: name,
      icon: GitBranch,
      iconClassName: isSelected ? "text-on-primary-container" : "text-success",
      labelClassName: "font-mono",
    };
  });

  const loadedCount = branches.length.toLocaleString(locale);
  const exactTotal = Math.max(totalBranches, branches.length).toLocaleString(locale);

  return (
    <DropdownSelect
      value={selectedBranch}
      onChange={onBranchChange}
      options={options}
      disabled={isLoading}
      initialOpen={initialOpen}
      ariaLabel={`${t("github.branchLabel")}${selectedBranch}`}
      menuAriaLabel={t("github.branches")}
      wrapperClassName="max-w-full"
      triggerClassName="ui-chip-success border font-mono text-[11px] font-bold min-w-0 max-w-full transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-70"
      triggerOpenClassName="border-success ring-2 ring-success/25 shadow-m3-1"
      triggerClosedClassName="border-success-outline/60 hover:border-success-outline hover:shadow-m3-1"
      menuClassName="w-72 max-w-[calc(100vw-3rem)]"
      chevronClassName="w-3.5 h-3.5"
      trailingIcon={
        isLoading ? (
          <LoaderCircle aria-hidden="true" className="w-3.5 h-3.5 shrink-0 animate-spin" />
        ) : undefined
      }
      triggerContent={() => (
        <>
          <GitBranch aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
          <span className="shrink-0">{t("github.branchLabel")}</span>
          <span className="truncate">{selectedBranch}</span>
        </>
      )}
      menuHeader={
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 mb-1 border-b border-outline-subtle text-[11px] font-semibold text-on-muted">
          <span className="truncate">{t("github.branches")}</span>
          <span className="font-mono shrink-0 text-on-subtle">
            {hasMoreBranches ? `${loadedCount} / ${exactTotal}` : exactTotal}
          </span>
        </div>
      }
      menuFooter={
        hasMoreBranches && onLoadMoreBranches ? (
          <Button
            variant="tonal"
            size="sm"
            loading={isLoadingMoreBranches}
            disabled={isLoadingMoreBranches}
            onClick={onLoadMoreBranches}
            className="mt-1 w-full py-2"
          >
            <span>
              {isLoadingMoreBranches ? t("common.loading") : t("github.loadMoreBranches")}
            </span>
          </Button>
        ) : undefined
      }
    />
  );
}
