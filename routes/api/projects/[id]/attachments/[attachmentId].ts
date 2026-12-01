import { isInactiveUser } from "@server/access";
import { downloadProjectAttachment } from "@server/projects";
import { defineHandler } from "void";
import { requireAuth } from "void/auth";

export const GET = defineHandler(async (c) => {
  const user = requireAuth(c);
  if (isInactiveUser(user)) return c.json({ error: "unauthorized" }, 401);
  return (
    (await downloadProjectAttachment(c.req.param("id") ?? "", c.req.param("attachmentId") ?? "")) ??
    c.notFound()
  );
});
