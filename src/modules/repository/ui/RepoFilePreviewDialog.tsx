import { useI18n } from "@modules/i18n";
import { Dialog, FeedbackBanner } from "@shared/ui";
import { useAsyncLoad } from "@shared/useAsyncLoad";
import { FileCode2 } from "lucide-react";

import type { TreeNode } from "../model/fileTree";
import { MAX_FILE_PREVIEW_BYTES } from "../model/repository";
import { fetchGitHubFilePreview } from "../services/github";

export function RepoFilePreviewDialog({
  repo,
  branch,
  file,
  onDismiss,
}: {
  repo: string;
  branch: string;
  file: TreeNode;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const tooLarge = (file.size ?? 0) > MAX_FILE_PREVIEW_BYTES;
  const { data, loading, error, reload } = useAsyncLoad(
    (signal) => fetchGitHubFilePreview(repo, branch, file.path, signal),
    { key: JSON.stringify([repo, branch, file.path]), enabled: !tooLarge },
  );

  return (
    <Dialog
      title={file.path}
      icon={FileCode2}
      closeLabel={t("common.close")}
      onDismiss={onDismiss}
      wide
    >
      <p className="font-mono text-xs text-on-muted">
        {t("github.branchLabel")}
        {branch}
      </p>
      {loading && <p role="status">{t("common.loading")}</p>}
      {error && (
        <FeedbackBanner kind="error" retryLabel={t("auth.retry")} onRetry={reload}>
          {t("github.fileLoadFailed")}
        </FeedbackBanner>
      )}
      {(tooLarge || data?.kind === "tooLarge") && <p>{t("github.fileTooLarge")}</p>}
      {data?.kind === "unsupported" && <p>{t("github.fileUnsupported")}</p>}
      {data?.kind === "text" &&
        (data.text ? (
          <pre
            tabIndex={0}
            className="overflow-x-auto rounded-lg bg-surface-sunken p-4 font-mono text-xs leading-relaxed"
          >
            <code>{data.text}</code>
          </pre>
        ) : (
          <p>{t("github.fileEmpty")}</p>
        ))}
    </Dialog>
  );
}
