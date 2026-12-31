// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import mermaid from "astro-mermaid";

// https://astro.build/config
export default defineConfig({
  integrations: [
    mermaid(),
    starlight({
      title: "invisible-assistant",
      lastUpdated: true,
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/withastro/starlight" }],
      sidebar: [
        {
          label: "Getting Started",
          items: [{ slug: "index" }],
        },
        {
          // One page per feature, the current state end to end. On trial since
          // 2026-10-19 (features/index.mdx); the list is generated, never hand-kept.
          label: "Features",
          autogenerate: { directory: "features" },
        },
        {
          // The overlay product. Everything below this entry is the Hono
          // pattern this repository was scaffolded from. It is unrelated to the
          // overlay and outside its verify gate; it is no longer kept inert —
          // ADR-0029 (apps/web serves the landing site) superseded that
          // clause of docs/adr/0003-overlay-stack-and-electron-pin.md.
          label: "Desktop overlay",
          items: [
            { slug: "desktop" },
            {
              label: "App flow",
              items: [
                { slug: "desktop/flow" },
                { slug: "desktop/flow/onboarding" },
                { slug: "desktop/flow/home" },
                { slug: "desktop/flow/profiles" },
                { slug: "desktop/flow/scripts" },
                { slug: "desktop/flow/live-session" },
                { slug: "desktop/flow/panel" },
                { slug: "desktop/flow/ending-a-session" },
                { slug: "desktop/flow/settings" },
              ],
            },
            { slug: "desktop/setting-up-a-machine" },
            { slug: "desktop/transcription-pipeline" },
            { slug: "desktop/invented-text" },
            { slug: "desktop/transcription-engines" },
            { slug: "desktop/measuring-transcription" },
            { slug: "desktop/settings-and-memory" },
          ],
        },
        {
          label: "Product & Business",
          items: [
            { slug: "business/live-session-workspace" },
            { slug: "business/monetization-and-peru-payments" },
            { slug: "business/local-cloud-byoc-and-free-trial" },
            { slug: "business/onboarding-first-answer" },
            { slug: "business/desktop-sign-in-and-entitlements" },
            { slug: "business/billing-polar-and-question-balance" },
          ],
        },
        {
          label: "Architecture",
          autogenerate: { directory: "architecture" },
        },
        {
          label: "Authentication",
          items: [
            { slug: "authentication" },
            { slug: "authentication/overview" },
            { slug: "authentication/implementation" },
            { slug: "authentication/quick-reference" },
          ],
        },
        {
          label: "Backend",
          autogenerate: { directory: "backend" },
        },
        {
          label: "Frontend",
          autogenerate: { directory: "frontend" },
        },
        {
          label: "Guides",
          items: [
            { slug: "application-layer" },
            { slug: "constants-pattern" },
            { slug: "domain-architecture-patterns" },
            { slug: "environment-variables" },
            { slug: "fullstack-tanstack-hono" },
            { slug: "infrastructure-naming" },
            { slug: "schemas-implementation" },
            { slug: "web-ui-package" },
          ],
        },
        {
          label: "Backlog",
          autogenerate: { directory: "backlog" },
        },
        {
          label: "Changelog",
          autogenerate: { directory: "changelog" },
        },
      ],
    }),
  ],
});
