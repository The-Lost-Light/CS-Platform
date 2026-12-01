import { getSessionUser } from "@server/access";
import { listCatalogSummary } from "@server/projects";
import { defineHandler } from "void";

export const ssr = false;

export const loader = defineHandler(async (c) => {
  c.header("Cache-Control", "private, no-store");
  const sessionUser = getSessionUser();
  if (!sessionUser) {
    c.set("shared", { sessionUser: null, initialCatalog: null });
    return {};
  }
  const summary = await listCatalogSummary(sessionUser.id);
  c.set("shared", {
    sessionUser,
    initialCatalog: {
      userId: sessionUser.id,
      hasContent: false,
      ...summary,
    },
  });
  return {};
});
