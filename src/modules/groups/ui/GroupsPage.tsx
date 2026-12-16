import { useI18n, type MessageKey } from "@modules/i18n";
import {
  GROUP_NAME_LIMIT,
  summarizeGroupDirectory,
  type CourseGroup,
  type GroupDirectory,
} from "@shared/courseGroups";
import {
  AvatarBadge,
  Button,
  ButtonLink,
  Card,
  CardHeader,
  CardList,
  Chip,
  FeedbackBanner,
  FormDialog,
  FormField,
  IconBadge,
  IconLink,
  PageContainer,
  PageHeaderCard,
  TextInput,
  TransientNotice,
  useTransientNotice,
} from "@shared/ui";
import {
  AlertTriangle,
  CheckCircle2,
  FolderGit2,
  Pencil,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";
import { useId, useState } from "react";

type GroupDialogState =
  | { kind: "create"; name: string }
  | { kind: "leave"; group: CourseGroup }
  | { kind: "rename"; group: CourseGroup; name: string }
  | { kind: "delete"; group: CourseGroup }
  | null;

export function GroupsPage({
  initial,
  accountId,
  isAdmin = false,
  projectId,
  onDirectoryChange,
}: {
  initial: GroupDirectory;
  accountId: string;
  isAdmin?: boolean;
  projectId?: string;
  onDirectoryChange?: (directory: GroupDirectory) => void;
}) {
  const { t, locale } = useI18n();
  const [directory, setDirectory] = useState(initial);
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<GroupDialogState>(null);
  const [busy, setBusy] = useState(false);
  const [bannerError, setBannerError] = useState<MessageKey | null>(null);
  const [dialogError, setDialogError] = useState<MessageKey | null>(null);
  const { notice, show: showNotice } = useTransientNotice<MessageKey>();
  const confirmDescriptionId = useId();

  const { myGroup, memberCount } = summarizeGroupDirectory(directory);
  const query = search.trim().toLowerCase();
  const visibleGroups = query
    ? directory.groups.filter(
        (group) =>
          group.name.toLowerCase().includes(query) ||
          group.members.some((member) => member.name.toLowerCase().includes(query)),
      )
    : directory.groups;

  function applyDirectory(next: GroupDirectory) {
    setDirectory(next);
    onDirectoryChange?.(next);
  }

  function dismissDialog() {
    if (busy) return;
    setDialog(null);
    setDialogError(null);
  }

  function openCreateDialog() {
    setBannerError(null);
    setDialogError(null);
    setDialog({ kind: "create", name: "" });
  }

  function openLeaveDialog(group: CourseGroup) {
    setBannerError(null);
    setDialogError(null);
    setDialog({ kind: "leave", group });
  }

  function openRenameDialog(group: CourseGroup) {
    setBannerError(null);
    setDialogError(null);
    setDialog({ kind: "rename", group, name: group.name });
  }

  function openDeleteDialog(group: CourseGroup) {
    setBannerError(null);
    setDialogError(null);
    setDialog({ kind: "delete", group });
  }

  async function mutateGroups(
    method: "POST" | "PATCH" | "DELETE",
    input: { name: string } | { groupId: string } | { groupId: string; name: string },
    successNotice: MessageKey,
    inDialog = false,
  ) {
    setBusy(true);
    setBannerError(null);
    setDialogError(null);
    try {
      const response = await fetch("/api/groups", {
        method,
        headers: { "Content-Type": "application/json", "X-Workspace-Account": accountId },
        body: JSON.stringify(input),
      });
      if (response.status === 409 || response.status === 404) {
        const errorKey: MessageKey =
          response.status === 404 ? "groups.unavailable" : "groups.conflict";
        if (inDialog) setDialogError(errorKey);
        else setBannerError(errorKey);
        const latest = await fetch("/api/groups", { cache: "no-store" });
        if (latest.ok) applyDirectory(await latest.json());
        return;
      }
      if (!response.ok) throw new Error();
      applyDirectory(await response.json());
      setDialog(null);
      showNotice(successNotice);
    } catch {
      const errorKey: MessageKey = "groups.error";
      if (inDialog) setDialogError(errorKey);
      else setBannerError(errorKey);
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageContainer>
      <PageHeaderCard
        icon={Users}
        title={t("groups.title")}
        description={t(isAdmin ? "groups.adminDescription" : "groups.description")}
        actionsClassName="self-start sm:self-auto"
        actions={
          <>
            <TransientNotice message={notice && t(notice)} />
            {!isAdmin && myGroup && projectId && (
              <ButtonLink
                href={`/projects/${encodeURIComponent(projectId)}`}
                variant="tonal"
                icon={FolderGit2}
              >
                {t("groups.backToProject")}
              </ButtonLink>
            )}
            <IconLink href="/" icon={X} label={t("common.backHome")} withTitle />
          </>
        }
      />

      {bannerError && <FeedbackBanner kind="error">{t(bannerError)}</FeedbackBanner>}

      {!isAdmin &&
        (myGroup ? (
          <Card overflowHidden>
            <CardHeader
              icon={CheckCircle2}
              iconTone="success"
              title={t("groups.mine")}
              actions={
                <Button
                  variant="danger-tonal"
                  size="sm"
                  disabled={busy}
                  aria-haspopup="dialog"
                  onClick={() => openLeaveDialog(myGroup)}
                >
                  {t("groups.leave")}
                </Button>
              }
            />
            <div className="p-5 sm:p-6 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-base sm:text-lg font-bold text-on-surface wrap-anywhere">
                  {myGroup.name}
                </h3>
                <Chip variant="primary" size="sm" mono>
                  {t("groups.count", { count: myGroup.members.length })}
                </Chip>
              </div>
              <div className="flex flex-wrap gap-2">
                {myGroup.members.map((member) => (
                  <div key={member.id} className="ui-meta-pill">
                    <AvatarBadge name={member.name} size="sm" />
                    <span className="text-xs font-medium text-on-surface">{member.name}</span>
                    {member.id === accountId && (
                      <Chip variant="secondary" size="sm">
                        {t("admin.you")}
                      </Chip>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </Card>
        ) : (
          <Card padded className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <IconBadge icon={Users} tone="tonal" size="md" />
              <div className="min-w-0 space-y-0.5">
                <h2 className="text-base font-bold text-on-surface">
                  {t("groups.homeUngroupedTitle")}
                </h2>
                <p className="text-xs sm:text-sm text-on-muted">{t("groups.ungroupedGuide")}</p>
              </div>
            </div>
            <Button
              icon={Plus}
              disabled={busy}
              aria-haspopup="dialog"
              onClick={openCreateDialog}
              className="shrink-0 self-start sm:self-auto"
            >
              {t("groups.createAction")}
            </Button>
          </Card>
        ))}

      <Card overflowHidden>
        <CardHeader
          as="header"
          icon={Users}
          title={t("groups.listTitle", { count: directory.groups.length })}
          actions={
            <Chip variant="outline" mono>
              {t("groups.groupedMemberCount", {
                count: memberCount,
                total: directory.studentCount,
              })}
            </Chip>
          }
        />

        {directory.groups.length > 0 && (
          <div className="p-5 sm:p-6 border-b border-outline-subtle">
            <TextInput
              icon={Search}
              type="search"
              compact
              aria-label={t("groups.search")}
              placeholder={t("groups.searchPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        )}

        <CardList
          isEmpty={visibleGroups.length === 0}
          emptyMessage={t(directory.groups.length === 0 ? "groups.empty" : "admin.empty")}
        >
          {visibleGroups.map((group) => {
            const isMine = directory.myGroupId === group.id;
            const disbanded = isAdmin && group.members.length === 0;
            const memberNames = group.members
              .map((member) => member.name)
              .join(locale === "en" ? ", " : "、");

            return (
              <div className="ui-list-row" key={group.id}>
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <IconBadge icon={Users} tone={isMine ? "primary" : "tonal"} size="md" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <h3 className="font-semibold text-on-surface wrap-anywhere">{group.name}</h3>
                      {disbanded ? (
                        <Chip variant="warning" size="sm">
                          {t("groups.disbanded")}
                        </Chip>
                      ) : (
                        <Chip variant={isMine ? "success" : "neutral"} size="sm">
                          {t("groups.count", { count: group.members.length })}
                        </Chip>
                      )}
                      {isMine && (
                        <Chip variant="primary" size="sm">
                          {t("groups.mine")}
                        </Chip>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-on-muted wrap-anywhere">
                      {disbanded ? t("groups.disbandedHelp") : memberNames}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                  {isAdmin ? (
                    <>
                      <Button
                        variant="tonal"
                        size="sm"
                        disabled={busy}
                        aria-haspopup="dialog"
                        onClick={() => openRenameDialog(group)}
                      >
                        {t("admin.edit")}
                      </Button>
                      <Button
                        variant="danger-tonal"
                        size="sm"
                        disabled={busy}
                        aria-haspopup="dialog"
                        onClick={() => openDeleteDialog(group)}
                      >
                        {t("admin.delete")}
                      </Button>
                    </>
                  ) : !myGroup ? (
                    <Button
                      variant="tonal"
                      disabled={busy}
                      onClick={() =>
                        void mutateGroups("POST", { groupId: group.id }, "groups.joinedNotice")
                      }
                    >
                      {t("groups.join")}
                    </Button>
                  ) : (
                    isMine && (
                      <Button
                        variant="outlined"
                        disabled={busy}
                        aria-haspopup="dialog"
                        onClick={() => openLeaveDialog(group)}
                      >
                        {t("groups.leave")}
                      </Button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </CardList>
      </Card>

      {dialog?.kind === "create" && (
        <FormDialog
          title={t("groups.createAction")}
          icon={Plus}
          closeLabel={t("common.close")}
          onDismiss={dismissDialog}
          pending={busy}
          error={dialogError && t(dialogError)}
          cancelLabel={t("admin.cancel")}
          submitLabel={t(busy ? "common.loading" : "groups.create")}
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = dialog.name.trim();
            if (trimmed) void mutateGroups("POST", { name: trimmed }, "groups.createdNotice", true);
          }}
        >
          <FormField label={t("groups.name")}>
            <TextInput
              value={dialog.name}
              maxLength={GROUP_NAME_LIMIT}
              required
              autoFocus
              onChange={(event) => setDialog({ kind: "create", name: event.target.value })}
            />
          </FormField>
        </FormDialog>
      )}

      {dialog?.kind === "leave" && (
        <FormDialog
          role="alertdialog"
          describedBy={confirmDescriptionId}
          title={t("groups.confirmLeaveTitle", { name: dialog.group.name })}
          icon={AlertTriangle}
          iconTone="warning"
          closeLabel={t("common.close")}
          onDismiss={dismissDialog}
          pending={busy}
          error={dialogError && t(dialogError)}
          cancelLabel={t("admin.cancel")}
          submitLabel={t(busy ? "common.loading" : "groups.leave")}
          submitVariant="danger"
          onConfirm={() =>
            void mutateGroups("DELETE", { groupId: dialog.group.id }, "groups.leftNotice", true)
          }
        >
          <p id={confirmDescriptionId} className="text-sm leading-relaxed text-on-muted">
            {t(
              dialog.group.members.length === 1 ? "groups.lastMemberLeaveHelp" : "groups.leaveHelp",
            )}
          </p>
        </FormDialog>
      )}

      {dialog?.kind === "rename" && (
        <FormDialog
          title={t("groups.renameTitle")}
          icon={Pencil}
          closeLabel={t("common.close")}
          onDismiss={dismissDialog}
          pending={busy}
          error={dialogError && t(dialogError)}
          cancelLabel={t("admin.cancel")}
          submitLabel={t(busy ? "common.loading" : "admin.save")}
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = dialog.name.trim();
            if (trimmed) {
              void mutateGroups(
                "PATCH",
                { groupId: dialog.group.id, name: trimmed },
                "groups.renamedNotice",
                true,
              );
            }
          }}
        >
          <FormField label={t("groups.name")}>
            <TextInput
              value={dialog.name}
              maxLength={GROUP_NAME_LIMIT}
              required
              autoFocus
              onChange={(event) =>
                setDialog({ kind: "rename", group: dialog.group, name: event.target.value })
              }
            />
          </FormField>
        </FormDialog>
      )}

      {dialog?.kind === "delete" && (
        <FormDialog
          role="alertdialog"
          describedBy={confirmDescriptionId}
          title={t("admin.confirmDelete", { name: dialog.group.name })}
          icon={AlertTriangle}
          iconTone="danger"
          closeLabel={t("common.close")}
          onDismiss={dismissDialog}
          pending={busy}
          error={dialogError && t(dialogError)}
          cancelLabel={t("admin.cancel")}
          submitLabel={t(busy ? "common.loading" : "admin.delete")}
          submitVariant="danger"
          onConfirm={() =>
            void mutateGroups("DELETE", { groupId: dialog.group.id }, "groups.deletedNotice", true)
          }
        >
          <p id={confirmDescriptionId} className="text-sm leading-relaxed text-on-muted">
            {t("groups.deleteHelp")}
          </p>
        </FormDialog>
      )}
    </PageContainer>
  );
}
