import { getSessionUser } from "@server/access";
import { defineHandler } from "void";

export const GET = defineHandler(() => ({
  user: getSessionUser(),
}));
