import { defineConfig } from "void/config";

import { THEME_BOOTSTRAP_SCRIPT } from "./src/modules/theme/model";

export default defineConfig({
  target: "cloudflare",
  head: {
    title: "Course Assignment Platform",
    meta: [
      {
        name: "description",
        content:
          "Course Assignment Platform - A course assignment and architecture visualization platform.",
      },
    ],
    link: [{ rel: "icon", type: "image/svg+xml", href: "/favicon.svg" }],
    script: [{ innerHTML: THEME_BOOTSTRAP_SCRIPT }],
    htmlAttrs: { lang: "en" },
    bodyAttrs: {
      class:
        "bg-canvas text-on-surface antialiased selection:bg-secondary selection:text-on-secondary",
    },
  },
  cloudflare: {
    name: "cap",
  },
});
