/// <reference types="electron-vite/node" />

/**
 * `MAIN_VITE_`-prefixed variables from `.env` that electron-vite statically
 * replaces into the main bundle as `import.meta.env.MAIN_VITE_*` (spec
 * 2026-09-12 §6, plan `2026-09-12-observability-block-b.md` decision 1).
 * Both are optional: their absence is how a build with no telemetry key
 * behaves exactly as it does today — see `index.ts`, the only module that
 * reads either.
 */
interface ImportMetaEnv {
  readonly MAIN_VITE_POSTHOG_KEY?: string;
  readonly MAIN_VITE_POSTHOG_HOST?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
