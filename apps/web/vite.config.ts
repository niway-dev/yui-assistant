import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { varlockCloudflareVitePlugin } from "@varlock/cloudflare-integration";

// The six public routes (Home: "/", "/en", "/es"; Features: "/features",
// "/en/features", "/es/features") are pure static copy (no server data, no
// auth), so they're prerendered to static HTML at build time; every other
// route (auth, dashboard, api/*) keeps running through the SSR Worker entry in
// wrangler.jsonc's `main`. `pages` lists exactly those six routes
// instead of `crawlLinks: true` discovering them (crawling would also try to
// prerender the template's SSR-only routes it can reach by link), and
// `autoStaticPathsDiscovery: false` is required too — left at its default,
// the plugin still prerenders every statically-pathed route in the tree
// (confirmed empirically: a first attempt with only `crawlLinks: false` still
// prerendered `/auth/login` and `/auth/signup`, baking an
// unauthenticated snapshot of those pages into static HTML).
export default defineConfig({
  plugins: [
    tailwindcss(),
    tsconfigPaths(),
    tanstackStart({
      pages: [
        { path: "/" },
        { path: "/en" },
        { path: "/es" },
        { path: "/features" },
        { path: "/en/features" },
        { path: "/es/features" },
      ],
      prerender: {
        enabled: true,
        crawlLinks: false,
        autoStaticPathsDiscovery: false,
      },
    }),
    varlockCloudflareVitePlugin({ viteEnvironment: { name: "ssr" }, inspectorPort: 9233 }),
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
