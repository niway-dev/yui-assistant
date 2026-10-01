import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { cloudflare } from "@cloudflare/vite-plugin";

// The landing site has no server data, no auth and no oRPC (see CLAUDE.md,
// apps/web/README.md): every route is static copy, so the whole site is
// built as prerendered HTML instead of running TanStack Start's SSR handler
// per request. `crawlLinks` discovers /en and /es by following the nav's
// locale switch and the root "/" page's links, so no route list has to be
// kept in sync here by hand.
export default defineConfig({
  plugins: [
    tailwindcss(),
    tsconfigPaths(),
    tanstackStart({
      prerender: {
        enabled: true,
        crawlLinks: true,
      },
    }),
    cloudflare({ viteEnvironment: { name: "ssr" }, inspectorPort: 9234 }),
    viteReact(),
  ],
  server: {
    port: 3002,
  },
});
