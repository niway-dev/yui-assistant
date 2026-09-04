# Development Rules

`invisible-assistant` is a **Client-Server Hono + oRPC** monorepo (DDD + Hexagonal Architecture,
TypeScript, Bun, Turborepo), scaffolded from monorepo-template: `apps/web-hono` (TanStack Start)
talks to `apps/server-hono` (Hono + oRPC API) through the same-origin proxy, plus a local-first
Electron desktop app (`apps/desktop`) and a documentation site (`apps/documentation`).

## Knowledge lives in the hub, not here

Reusable, product-agnostic knowledge is **not** duplicated in this file — it lives in the
[general-knowledge hub](https://github.com/csdev19/general-knowledge). The README has the full stack
recipe table; start from the recipe matching your chosen pattern. Key topics (don't re-document them
here):

- **Feature workflow** — [MVP first, then refactor](https://github.com/csdev19/general-knowledge/blob/main/conventions/mvp-first-then-refactor.md).
- **Architecture & the dependency rule** — [architecture/](https://github.com/csdev19/general-knowledge/blob/main/architecture/README.md)
  (`domain <- application <- infra-*`; `infra-*` naming convention; import rules).
- **Client-Server proxy (Hono pattern)** — the web app proxies `/api/auth/*` and `/api/v1/*`
  to the API Worker via Cloudflare Service Bindings (same-origin cookies on Workers). See
  [api/](https://github.com/csdev19/general-knowledge/blob/main/api/README.md) and the
  [hono](https://github.com/csdev19/general-knowledge/blob/main/stacks/fullstack-hono-orpc.md) recipe.
- **web-ui `dist/` build strategy** — [web/web-ui-package.md](https://github.com/csdev19/general-knowledge/blob/main/web/web-ui-package.md).
- **Cloudflare Wrangler & env config** — [monorepos/wrangler-env-config.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/wrangler-env-config.md).

## Package Import Rules

- `domain` never imports from `application` or `infra-*`
- `application` never imports from `infra-*` (uses domain interfaces)
- `infra-*` never imports from `application`
- The desktop app (`apps/desktop/`) is the second adapter of `ITodoRepository`: its main process
  implements the port over on-device SQLite and runs the same `application` use cases the server
  does. Its renderer never touches Node — everything crosses the preload bridge.

## Project-specific rules

- **Skill Configuration:** Skills in `.claude/skills/` may have a **Configuration** table with paths
  (e.g. `DOCS_BASE`). If a skill's configured path no longer matches the actual project path, update
  the skill's Configuration table directly so future sessions don't re-discover it.
- **Env / Wrangler (sharp gotcha):** ALWAYS use `.env` (and `.dev.vars` for local Worker secrets).
  NEVER add a `vars` / `[vars]` / `[env.*]` block to `wrangler.jsonc` — Wrangler auto-loads `.env`,
  so a `vars` block drifts from the single source of truth. Wrangler is pinned in the root catalog;
  keep `compatibility_date` current and identical across all `wrangler.jsonc`, and run
  `wrangler types` after editing one. Full rules in the hub link above.
- **Desktop workspace deps are devDependencies, on purpose:** `externalizeDepsPlugin` externalizes
  exactly what `dependencies` lists, and electron-builder packages exactly that. The
  `@invisible-assistant/*` packages export raw TypeScript with no `dist`, so externalizing them would
  make Node `require` a `.ts` file at runtime. Keeping them in `devDependencies` bundles them into
  `out/` and keeps the source out of the shipped asar. Full reasoning in
  `docs/adr/0001-desktop-app.md`.
- **web-ui needs `dist/`:** `@invisible-assistant/web-ui` exports point to built files, and `dist/` is
  NOT committed — a fresh clone has none. Run `bun run build --filter='@invisible-assistant/*'` before
  `bun run check-types`, or the apps that import web-ui fail with "Cannot find module". CI already
  builds packages first. Rebuild after editing web-ui components.

## Common Commands

- `bun run db:push` — Push Drizzle schema to DB (run from monorepo root, NOT from `packages/infra-db/`)
- `bun run db:studio` — Open Drizzle Studio to inspect DB
