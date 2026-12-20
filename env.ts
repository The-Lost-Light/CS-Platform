import { defineEnv, string } from "void/env";

export default defineEnv({
  GITHUB_TOKEN: string().optional(),
  AI_API_URL: string().optional(),
  AI_API_KEY: string().optional(),
  AI_MODEL: string().optional(),
});
