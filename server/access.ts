import type { Project, ProjectWorkspaceStatus } from "@modules/projects";
import { defineHandler, type CloudContext } from "void";
import { getUser, requireAuth } from "void/auth";

export interface SessionUser {
  id: string;
  studentId: string;
  name: string;
  role: string;
}

export interface InitialCatalogData {
  userId: string;
  hasContent: boolean;
  projects: Project[];
  workspaceStatuses: Record<string, ProjectWorkspaceStatus>;
}

export interface AppSharedData {
  sessionUser: SessionUser | null;
  initialCatalog?: InitialCatalogData | null;
}

declare module "void" {
  interface CloudContextVariables {
    shared: AppSharedData;
  }
}

export function isDeletedUser(user: object): boolean {
  return "deleted" in user && Boolean(user.deleted);
}

export function toSessionUser(
  user:
    | { id: string; email: string; name: string; role?: unknown; deleted?: unknown }
    | null
    | undefined,
): SessionUser | null {
  if (!user || isDeletedUser(user)) return null;
  return {
    id: user.id,
    studentId: user.email,
    name: user.name,
    role: typeof user.role === "string" && user.role ? user.role : "user",
  };
}

export function getSessionUser(): SessionUser | null {
  return toSessionUser(getUser());
}

export function isAdmin(user: object): boolean {
  return !isDeletedUser(user) && "role" in user && user.role === "admin";
}

export function allowsAdminMutation(user: object, request: Request): boolean {
  return isAdmin(user) && isSameOrigin(request);
}

export function isSameOrigin(request: Request): boolean {
  return request.headers.get("origin") === new URL(request.url).origin;
}

export function defineAdminHandler<R>(
  handler: (c: CloudContext, user: ReturnType<typeof requireAuth>) => R,
) {
  return defineHandler((c) => {
    const user = requireAuth(c);
    if (!isAdmin(user)) return c.json({ error: "forbidden" }, 403);
    return handler(c, user);
  });
}

export function defineAdminMutationHandler<R>(
  handler: (c: CloudContext, user: ReturnType<typeof requireAuth>) => R,
) {
  return defineHandler((c) => {
    const user = requireAuth(c);
    if (!allowsAdminMutation(user, c.req.raw)) return c.json({ error: "forbidden" }, 403);
    return handler(c, user);
  });
}
