import { useI18n } from "@modules/i18n";
import {
  formatTaipeiDateTime,
  submissionHref,
  toTaipeiIsoString,
  type Project,
} from "@modules/projects";
import {
  AvatarBadge,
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

import type { WorkspaceFilter, WorkspaceListModel, WorkspaceSubject } from "../model/workspaceList";

function SubjectIdentity({ subject }: { subject: WorkspaceSubject }) {
  const { t, locale } = useI18n();
  if ("email" in subject) {
    return (
      <>
        <AvatarBadge name={subject.name} size="md" />
        <div className="min-w-0">
          <div className="font-semibold text-on-surface group-hover:text-primary truncate transition-colors">
            {subject.name}
          </div>
          <div className="font-mono text-xs text-on-muted truncate">{subject.email}</div>
        </div>
      </>
    );
  }
  const memberText =
    subject.members.length > 0
      ? `${t("groups.count", { count: subject.members.length })} · ${subject.members
          .map((member) => member.name)
          .join(locale === "en" ? ", " : "、")}`
      : t("groups.noMembers");

  return (
    <>
      <IconBadge icon={Users} tone={subject.hasWorkspace ? "primary" : "tonal"} size="md" />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-on-surface group-hover:text-primary truncate transition-colors">
            {subject.name}
          </span>
          {subject.members.length === 0 && (
            <Chip variant="warning" size="sm" className="shrink-0">
              {t("groups.disbanded")}
            </Chip>
          )}
        </div>
        <div className="text-xs text-on-muted truncate">{memberText}</div>
      </div>
    </>
  );
}

export function WorkspaceList({
  project,
  list,
  onSelect,
  onFilterChange,
  loading = false,
  error = false,
  onRetry,
}: {
  project: Project;
  list: WorkspaceListModel;
  onSelect: (subjectId: string) => void;
  onFilterChange: (filter: WorkspaceFilter) => void;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  const kind = project.mode === "group" ? "group" : "student";
  const { sorted, visible, filter, overdue, submittedCount, late } = list;
  const total = sorted.length;
  const filterOptions = [
    { value: "all" as const, label: t("workspace.filter.all", { count: total }) },
    {
      value: "submitted" as const,
      label: t("workspace.filter.submitted", { count: submittedCount }),
    },
    {
      value: "empty" as const,
      label: t("workspace.filter.empty", { count: total - submittedCount }),
    },
    ...(project.dueDate
      ? [{ value: "late" as const, label: t("workspace.filter.late", { count: late.size }) }]
      : []),
  ];

  return (
    <PageContainer>
      <PageHeaderCard
        compact
        icon={FolderGit2}
        title={project.title}
        titleAttr={project.title}
        description={t(kind === "group" ? "home.viewGroupProjects" : "home.viewStudentProjects")}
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
          title={t(`workspace.${kind}ListTitle`, { count: total })}
          actions={
            !loading &&
            !error && (
              <Chip variant="primary" mono>
                {t(`workspace.${kind}SubmittedCount`, {
                  submitted: submittedCount,
                  total,
                })}
              </Chip>
            )
          }
        />

        {error ? (
          <div className="p-5 sm:p-6">
            <FeedbackBanner kind="error" onRetry={onRetry} retryLabel={t("auth.retry")}>
              {t(`workspace.${kind}ListError`)}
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
                aria-label={t(`workspace.${kind}Search`)}
                placeholder={t(`workspace.${kind}SearchPlaceholder`)}
                wrapperClassName="flex-1 min-w-0"
                value={filter.search}
                onChange={(event) => onFilterChange({ ...filter, search: event.target.value })}
              />
              <SegmentedControl
                size="sm"
                ariaLabel={t(`workspace.${kind}FilterLabel`)}
                value={filter.status}
                onChange={(status) => onFilterChange({ ...filter, status })}
                options={filterOptions}
                className="flex-wrap rounded-2xl sm:rounded-full self-start lg:self-auto"
              />
            </div>

            <CardList isEmpty={visible.length === 0} emptyMessage={t("admin.empty")}>
              {visible.map((subject) => (
                <Link
                  key={subject.id}
                  href={submissionHref(project, subject.id)}
                  onClick={(event) => {
                    if (isPlainLeftClick(event)) {
                      event.preventDefault();
                      onSelect(subject.id);
                    }
                  }}
                  className="ui-list-row group w-full text-left bg-transparent gap-4 cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-primary"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <SubjectIdentity subject={subject} />
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2.5 shrink-0">
                    {subject.hasWorkspace && subject.updatedAt !== null && (
                      <span className="inline-flex items-center gap-1 font-mono text-xs text-on-muted">
                        <Clock aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                        <time dateTime={toTaipeiIsoString(subject.updatedAt)}>
                          {formatTaipeiDateTime(subject.updatedAt)}
                        </time>
                      </span>
                    )}
                    <Chip
                      variant={subject.hasWorkspace ? "success" : "neutral"}
                      icon={subject.hasWorkspace ? CheckCircle2 : undefined}
                    >
                      <span>
                        {t(`workspace.${kind}${subject.hasWorkspace ? "Saved" : "Empty"}`)}
                      </span>
                    </Chip>
                    {late.has(subject) && (
                      <Chip variant="danger" size="sm" icon={AlertCircle}>
                        <span>
                          {t(subject.hasWorkspace ? `workspace.${kind}Late` : "project.overdue")}
                        </span>
                      </Chip>
                    )}
                    <ChevronIndicator />
                  </div>
                </Link>
              ))}
            </CardList>
          </>
        )}
      </Card>
    </PageContainer>
  );
}
