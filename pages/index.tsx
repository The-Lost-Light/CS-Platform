import { useAuth } from "@modules/auth";
import { HomeDashboard, useProjectCatalog } from "@modules/catalog";

export default function HomePage() {
  const { currentUser, logout } = useAuth();
  const { projects, workspaceStatuses } = useProjectCatalog();
  return (
    currentUser && (
      <HomeDashboard
        projects={projects}
        workspaceStatuses={workspaceStatuses}
        currentUser={currentUser}
        onLogout={logout}
      />
    )
  );
}
