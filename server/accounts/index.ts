import { isAdmin, isInactiveUser, isSameOrigin } from "@server/access";
import { readLimitedJson } from "@shared/http/readLimitedText";
import { defineHandler } from "void";
import { getAuth, requireAuth } from "void/auth";

import { changeAccountPassword, updateAccount, type AccountTarget } from "./store";

export {
  changeAccountPassword,
  cleanupExpiredAuthRecords,
  deleteAccount,
  listAccounts,
  type AccountTarget,
} from "./store";

const MAX_ACCOUNT_BODY_BYTES = 4 * 1024;

export function accountEditHandler(
  scope: AccountTarget["scope"],
  operation: "profile" | "password",
) {
  return defineHandler(async (c) => {
    const actor = requireAuth(c);
    if (isInactiveUser(actor)) return c.json({ error: "unauthorized" }, 401);
    if (!isSameOrigin(c.req.raw) || (scope === "admin" && !isAdmin(actor)))
      return c.json({ error: "forbidden" }, 403);
    const target: AccountTarget =
      scope === "self"
        ? { scope, id: actor.id }
        : { scope, id: c.req.param("id") ?? "", actorId: actor.id };
    if (!c.req.raw.body) return c.json({ error: "invalid" }, 400);
    const parsed = await readLimitedJson(c.req.raw, MAX_ACCOUNT_BODY_BYTES);
    if (!parsed.ok) return c.json({ error: parsed.error }, parsed.error === "tooLarge" ? 413 : 400);
    const result =
      operation === "profile"
        ? await updateAccount(target, parsed.value)
        : await changeAccountPassword(target, parsed.value, (await getAuth(c).$context).password);
    if (result === "updated") return { success: true, signedOut: target.id === actor.id };
    return c.json(
      { error: result },
      result === "notFound"
        ? 404
        : result === "invalid" || result === "invalidCurrentPassword"
          ? 400
          : 409,
    );
  });
}
