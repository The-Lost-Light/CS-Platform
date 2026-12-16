import { useI18n } from "@modules/i18n";
import {
  formatTaipeiDateTime,
  isProjectOverdue,
  isWorkspaceLate,
  toTaipeiIsoString,
  useLiveNow,
  type Project,
} from "@modules/projects";
import type { GroupWorkspaceSummary } from "@modules/workspace-model";
import {
  Card,
  CardHeader,
  CardList,
  ChevronIndicator,
  Chip,
  FeedbackBanner,
  IconBadge,
  IconLink,
  isPlainLeftClick,
  LoadingPanel,
  PageContainer,
  PageHeaderCard,
  SegmentedControl,
  TextInput,
} from "@shared/ui";
import { Link } from "@void/react";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock,
  FolderGit2,
  Search,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";

import {
  filterGroupWorkspaces,
  isGroupOverdue,
  sortGroupWorkspaces,
  type GroupStatusFilter,
} from "../model/groupList";

export function GroupWorkspaceList({
  project,
  groups,
  onSelectGroup,
  loading = false,
  error = false,
  onRetry,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  now,
}: {
  project: Project;
  groups: GroupWorkspaceSummary[];
  onSelectGroup: (groupId: string) => void;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  search?: string;
  onSearchChange?: (value: string) => void;
  statusFilter?: GroupStatusFilter;
  onStatusFilterChange?: (value: GroupStatusFilter) => void;
  now?: number;
}) {
  const { t, locale } = useI18n();
  const currentNow = useLiveNow([project.dueDate], now);
  const [localSearch, setLocalSearch] = useState("");
  const [localFilter, setLocalFilter] = useState<GroupStatusFilter>("all");
  const activeSearch = search ?? localSearch;
  const setSearch = onSearchChange ?? setLocalSearch;
  const activeFilter = statusFilter ?? localFilter;
  const setStatusFilter = onStatusFilterChange ?? setLocalFilter;

  const overdue = isProjectOverdue(project.dueDate, currentNow);
  const sortedGroups = sortGroupWorkspaces(groups);
  const submittedCount = groups.filter((group) => group.hasWorkspace).length;
  const emptyCount = groups.length - submittedCount;
  const lateCount = groups.filter((group) =>
    isGroupOverdue(group, project.dueDate, currentNow),
  ).length;
  const visibleGroups = filterGroupWorkspaces(sortedGroups, {
    search: activeSearch,
    status: activeFilter,
    dueDate: project.dueDate,
    now: currentNow,
  });

  const filterOptions = [
    { value: "all" as const, label: t("workspace.filter.all", { count: groups.length }) },
    {
      value: "submitted" as const,
      label: t("workspace.filter.submitted", { count: submittedCount }),
    },
    { value: "empty" as const, label: t("workspace.filter.empty", { count: emptyCount }) },
    ...(project.dueDate
      ? [{ value: "late" as const, label: t("workspace.filter.late", { count: lateCount }) }]
      : []),
  ];

  return (
    <PageContainer>
      <PageHeaderCard
        compact
        icon={FolderGit2}
        title={project.title}
        titleAttr={project.title}
        description={t("home.viewGroupProjects")}
        actions={
          <>
            {project.dueDate && (
              <Chip variant={overdue ? "danger" : "outline"} icon={CalendarClock}>
                <span>
                  {project.dueDate} (UTC+8)
                  {overdue ? ` · ${t("project.overdue")}` : ""}
                </span>
              </Chip>
            )}
            <IconLink href="/" icon={X} label={t("common.backHome")} withTitle />
          </>
        }
      />

      <Card overflowHidden>
        <CardHeader
          as="header"
          icon={Users}
          title={t("workspace.groupListTitle", { count: groups.length })}
          actions={
            !loading &&
            !error && (
              <Chip variant="primary" mono>
                {t("workspace.groupSubmittedCount", {
                  submitted: submittedCount,
                  total: groups.length,
                })}
              </Chip>
            )
          }
        />

        {error ? (
          <div className="p-5 sm:p-6">
            <FeedbackBanner kind="error" onRetry={onRetry} retryLabel={t("auth.retry")}>
              {t("workspace.groupListError")}
            </FeedbackBanner>
          </div>
        ) : loading ? (
          <div className="p-5 sm:p-6">
            <LoadingPanel label={t("common.loading")} />
          </div>
        ) : (
          <>
            <div className="p-5 sm:p-6 border-b border-outline-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <TextInput
                icon={Search}
                type="search"
                compact
                aria-label={t("workspace.groupSearch")}
                placeholder={t("workspace.groupSearchPlaceholder")}
                wrapperClassName="flex-1 min-w-0"
                value={activeSearch}
                onChange={(event) => setSearch(event.target.value)}
              />
              <SegmentedControl
                size="sm"
                ariaLabel={t("workspace.groupFilterLabel")}
                value={activeFilter}
                onChange={setStatusFilter}
                options={filterOptions}
                className="flex-wrap rounded-2xl sm:rounded-full self-start lg:self-auto"
              />
            </div>

            <CardList isEmpty={visibleGroups.length === 0} emptyMessage={t("admin.empty")}>
              {visibleGroups.map((group) => {
                const lateSave =
                  group.hasWorkspace && isWorkspaceLate(project.dueDate, group.updatedAt);
                const missingOverdue = !group.hasWorkspace && overdue;
                const memberText =
                  group.members.length > 0
                    ? `${t("groups.count", { count: group.members.length })} · ${group.members
                        .map((member) => member.name)
                        .join(locale === "en" ? ", " : "、")}`
                    : t("groups.noMembers");
                return (
                  <Link
                    key={group.id}
                    href={`/projects/${encodeURIComponent(project.id)}?group=${encodeURIComponent(group.id)}`}
                    onClick={(event) => {
                      if (isPlainLeftClick(event)) {
                        event.preventDefault();
                        onSelectGroup(group.id);
                      }
                    }}
                    className="ui-list-row group w-full text-left bg-transparent gap-4 cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-primary"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <IconBadge
                        icon={Users}
                        tone={group.hasWorkspace ? "primary" : "tonal"}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-on-surface group-hover:text-primary truncate transition-colors">
                            {group.name}
                          </span>
                          {group.members.length === 0 && (
                            <Chip variant="warning" size="sm" className="shrink-0">
                              {t("groups.disbanded")}
                            </Chip>
                          )}
                        </div>
                        <div className="text-xs text-on-muted truncate">{memberText}</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2.5 shrink-0">
                      {group.hasWorkspace && group.updatedAt !== null && (
                        <span className="inline-flex items-center gap-1 font-mono text-xs text-on-muted">
                          <Clock aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                          <time dateTime={toTaipeiIsoString(group.updatedAt)}>
                            {formatTaipeiDateTime(group.updatedAt)}
                          </time>
                        </span>
                      )}
                      <Chip
                        variant={group.hasWorkspace ? "success" : "neutral"}
                        icon={group.hasWorkspace ? CheckCircle2 : undefined}
                      >
                        <span>
                          {t(group.hasWorkspace ? "workspace.groupSaved" : "workspace.groupEmpty")}
                        </span>
                      </Chip>
                      {lateSave && (
                        <Chip variant="danger" size="sm" icon={AlertCircle}>
                          <span>{t("workspace.groupLate")}</span>
                        </Chip>
                      )}
                      {missingOverdue && (
                        <Chip variant="danger" size="sm" icon={AlertCircle}>
                          <span>{t("project.overdue")}</span>
                        </Chip>
                      )}
                      <ChevronIndicator />
                    </div>
                  </Link>
                );
              })}
            </CardList>
          </>
        )}
      </Card>
    </PageContainer>
  );
}
