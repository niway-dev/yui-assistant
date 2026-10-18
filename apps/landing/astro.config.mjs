// @ts-check
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// Static output only: every page is rendered to HTML at build time and
// shipped as Cloudflare Workers static assets (see wrangler.jsonc). React
// components render with no `client:*` directive unless they need
// interaction; see README.md for the list of islands.
export default defineConfig({
  site: "https://askyui.app",
  output: "static",
  // `/en` and `/es` are folders (en/index.html), served without a trailing
  // slash by Workers static assets, which is what the canonical URLs use.
  trailingSlash: "never",
  build: { format: "directory" },
  server: { port: 3002 },
  integrations: [react()],
  vite: {
    // Astro 5 bundles Vite 6; the repo catalog pins Vite 7 for @tailwindcss/vite.
    // The plugin works on both, only the two Plugin types differ.
    plugins: [/** @type {any} */ (tailwindcss())],
  },
});
