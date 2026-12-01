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

export function isBannedUser(user: object, now = Date.now()): boolean {
  if (!("banned" in user) || !user.banned) return false;
  if ("banExpires" in user && user.banExpires != null) {
    const raw = user.banExpires;
    const expiresAt =
      raw instanceof Date
        ? raw.getTime()
        : typeof raw === "number"
          ? raw
          : typeof raw === "string"
            ? Date.parse(raw)
            : Number.NaN;
    if (Number.isFinite(expiresAt) && expiresAt <= now) return false;
  }
  return true;
}

export function isInactiveUser(user: object, now = Date.now()): boolean {
  return isDeletedUser(user) || isBannedUser(user, now);
}

export function toSessionUser(
  user:
    | {
        id: string;
        email: string;
        name: string;
        role?: unknown;
        deleted?: unknown;
        banned?: unknown;
        banExpires?: unknown;
      }
    | null
    | undefined,
): SessionUser | null {
  if (!user || isInactiveUser(user)) return null;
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
  return !isInactiveUser(user) && "role" in user && user.role === "admin";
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
    if (isInactiveUser(user)) return c.json({ error: "unauthorized" }, 401);
    if (!isAdmin(user)) return c.json({ error: "forbidden" }, 403);
    return handler(c, user);
  });
}

export function defineAdminMutationHandler<R>(
  handler: (c: CloudContext, user: ReturnType<typeof requireAuth>) => R,
) {
  return defineHandler((c) => {
    const user = requireAuth(c);
    if (isInactiveUser(user)) return c.json({ error: "unauthorized" }, 401);
    if (!allowsAdminMutation(user, c.req.raw)) return c.json({ error: "forbidden" }, 403);
    return handler(c, user);
  });
}
