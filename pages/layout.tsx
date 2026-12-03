import { AuthProvider, AuthGate, useAuth, type User } from "@modules/auth";

import "@app/styles/fonts.css";
import "@app/styles/index.css";
import { ProjectCatalogProvider, type InitialCatalogSnapshot } from "@modules/catalog";
import { I18nProvider } from "@modules/i18n";
import { SettingsDialog, SettingsProvider } from "@modules/settings";
import { ThemeProvider } from "@modules/theme";
import { SharedContext, useRouter } from "@void/react";
import { useContext, type ReactNode } from "react";

interface PageSharedState {
  sessionUser?: User | null;
  initialCatalog?: InitialCatalogSnapshot | null;
}

function SettingsShell({
  children,
  initialCatalog,
  deferCatalog,
  requireContent,
}: {
  children: ReactNode;
  initialCatalog?: InitialCatalogSnapshot | null;
  deferCatalog: boolean;
  requireContent: boolean;
}) {
  const { currentUser } = useAuth();
  const accountScope = currentUser ? (currentUser.id ?? currentUser.studentId) : null;

  return (
    <SettingsProvider>
      <div className="min-h-screen flex flex-col bg-canvas text-on-surface transition-colors duration-200">
        <AuthGate>
          <ProjectCatalogProvider
            userId={currentUser?.id}
            initialCatalog={initialCatalog}
            deferFetch={deferCatalog}
            requireContent={requireContent}
          >
            <main className="flex-1 min-w-0">{children}</main>
          </ProjectCatalogProvider>
        </AuthGate>
      </div>
      <SettingsDialog
        key={accountScope}
        account={
          currentUser
            ? {
                id: currentUser.id,
                name: currentUser.name,
                email: currentUser.studentId,
                role: currentUser.role,
              }
            : undefined
        }
      />
    </SettingsProvider>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const shared = useContext(SharedContext) as PageSharedState | null;
  const router = useRouter();
  const path = typeof router?.path === "string" ? router.path : "";
  const deferCatalog = path.startsWith("/projects/") || path === "/groups";
  const requireContent = path === "/admin";

  return (
    <ThemeProvider>
      <I18nProvider>
        <AuthProvider initialUser={shared?.sessionUser}>
          <SettingsShell
            initialCatalog={shared?.initialCatalog}
            deferCatalog={deferCatalog}
            requireContent={requireContent}
          >
            {children}
          </SettingsShell>
        </AuthProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
