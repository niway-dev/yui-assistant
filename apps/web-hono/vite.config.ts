import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { cloudflare } from "@cloudflare/vite-plugin";

// `apps/web-hono` is the account app served at dashboard.askyui.app
// (ADR-0052). Every page needs a session or talks to the account API, so
// nothing is prerendered: every route runs through the SSR Worker entry in
// wrangler.jsonc's `main`. The public landing lives in `apps/landing`.
export default defineConfig({
  plugins: [
    tailwindcss(),
    tsconfigPaths(),
    tanstackStart({
      prerender: {
        enabled: false,
      },
    }),
    cloudflare({ viteEnvironment: { name: "ssr" }, inspectorPort: 9233 }),
    viteReact(),
  ],
  server: {
    port: 3001,
  },
  // optimizeDeps: {
  //   force: true,
  // },
  // css: {
  //   devSourcemap: true,
  // },
  // build: {
  //   cssCodeSplit: false,
  // },
});
