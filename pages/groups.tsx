import { useAuth } from "@modules/auth";
import { useProjectCatalog } from "@modules/catalog";
import { GroupsPage } from "@modules/groups";
import type { GroupDirectory } from "@shared/courseGroups";

export default function Groups({
  directory,
  accountId,
  projectId,
}: {
  directory: GroupDirectory;
  accountId: string;
  projectId?: string;
}) {
  const { currentUser } = useAuth();
  const { syncGroupDirectory } = useProjectCatalog();
  return (
    currentUser?.id === accountId && (
      <GroupsPage
        key={accountId}
        initial={directory}
        accountId={accountId}
        isAdmin={currentUser.role === "admin"}
        projectId={projectId}
        onDirectoryChange={syncGroupDirectory}
      />
    )
  );
}
