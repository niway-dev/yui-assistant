# Development Rules

`invisible-assistant` is a bun/Turborepo monorepo, scaffolded from monorepo-template, now home to
two unrelated products:

- **`apps/desktop`** — the active build: a clean-room desktop overlay (a memory assistant for live
  conversations), specified in `docs/execution-plan.md` and its ADRs. Electron, pinned exactly to
  `44.1.1`, Kaipu Record shape (`src/main` / `src/preload` / `src/renderer` / `src/shared`).
  Before touching this app, read the `desktop/flow/` page for the stage you change, the ADRs it
  cites and any open plan in `docs/plans/`. The old progress log was removed on 2026-10-20
  ([last version](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md));
  a PR records the checks it ran and what was "not verified live" in its own body.
- **`apps/web`** (TanStack Start) + **`apps/api`** (Hono + oRPC API) — the web
  product's home, served as one app on `askyui.app` (`docs/adr/0055-one-web-app-landing-and-dashboard-under-path.md`).
  `apps/web` serves Yui's public landing site (`/`, `/en`, `/es`, `/features`, prerendered
  — see `docs/adr/0029-web-hono-serves-the-landing.md`) and the signed-in account dashboard at
  `/dashboard/*` (client-rendered, `ssr: false`; sign-in is `/login`, and `/account` redirects to
  it), alongside the template's DDD + Hexagonal Client-Server Hono auth/todos example under `_app`.
  The landing, `/login` and `/dashboard/*` sit outside `_app`, so they carry none of its chrome or
  session fetch. No longer kept inert (that clause of
  `docs/adr/0003-overlay-stack-and-electron-pin.md` is superseded by ADR-0029); still not wired
  into the overlay's `verify`/CI gate, since the two products remain unrelated.

Plus `apps/documentation` (Astro Starlight, describes the Hono pattern, not the overlay product).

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

These apply to `apps/web` / `apps/api` and `packages/domain` / `packages/application`
(the Hono pattern's Todo example) — `apps/desktop` does not use `packages/application` and uses
`packages/domain` only through its `answering` module (see below). Its own pure domain package is `packages/overlay-core` (Phase 5, shipped).

- `domain` never imports from `application` or `infra-*`
- `application` never imports from `infra-*` (uses domain interfaces)
- `infra-*` never imports from `application`

### `apps/desktop` (the overlay product)

- **The renderer never touches Node** — `contextIsolation: true`, `nodeIntegration: false`, and
  every main-renderer call crosses a single typed `contextBridge` API built from `IPC_CHANNELS` and
  `DesktopApi` in `src/shared/types` (the source of truth on both sides of the boundary — see
  `general-knowledge/desktop/ipc-contract.md`).
- **No OS-native popups in the renderer.** No `title` attribute tooltips, native `<select>`, `<datalist>`, date/color pickers or native context menus: the OS draws them outside the window's content protection, so they appear in a screen share while Yui stays hidden (confirmed live 2026-10-21). Draw popups inside the window (in-DOM), or in a protected popover window when they must leave the window's bounds (the rail menus). See ADR-0073.
- **Capture-hidden, the cursor is not Yui's to change (ADR-0080).** While hidden from screen share the OS cursor stays the arrow over every Yui window: no hand, I-beam, grab, resize or drag ghost, because the share captures the cursor, not the window. `base.css` forces it under `html[data-capture-hidden]`; `lint` fails on any `cursor … !important` that could win over it. Plain `cursor: pointer` on a control is fine: it is the visible-mode affordance and is overridden while hidden. Say hidden-mode state with pixels (fills, `aria-pressed`, in-DOM tooltips), never with the cursor.
- `src/main/index.ts` composes one `register*(…)` subsystem function per concern, all called inside
  `app.whenReady()` (`general-knowledge/desktop/main-process-architecture.md`).
- No `packages/application` import. `packages/domain` is imported **only** through
  `@invisible-assistant/domain/answering` (types, constants and pure functions; ADR-0069); the Todo
  example these packages backed was removed in Phase 1. This product's own pure domain package is `packages/overlay-core` (Phase 5
  of `docs/execution-plan.md`, shipped): VAD, event log, profiles, reasoning selection and the
  local model catalog live there.
- Reusing code from `kaipu-record-monorepo` requires an explicit per-package ADR
  (`docs/adr/0005-kaipu-reuse-approval.md` is the only one that exists so far, scoped to exactly two
  subsystems) — do not copy from it, or from `cheating-daddy-cris`, without checking
  `docs/adr/0002-clean-room-policy.md` first.

## Docs track the code

The docs are meant to be precise enough to rebuild the overlay natively (iOS, Windows) without
reading the Electron code, so they must describe `main` as it is, not as it was planned. A PR that
changes something a person can observe updates the docs **in the same PR**:

| The PR changes…                                                          | Update                                                                                                |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| A screen, a control, UI copy, a state, or a flow step                    | The matching page in `apps/documentation/src/content/docs/desktop/flow/`                              |
| A setting, a default (model, provider, threshold, timing), or a shortcut | `desktop/flow/settings.mdx` and the reference page that owns it (`desktop/*.mdx`)                     |
| The transcription or reasoning pipeline                                  | `desktop/transcription-*.mdx`, `desktop/settings-and-memory.mdx`                                      |
| A feature's paths, configuration, flow or a gotcha                       | Its page in `apps/documentation/src/content/docs/features/` and its `lastVerified` (trial)            |
| Implements, retires or contradicts an ADR                                | That ADR's **Status** line, plus a dated `## Amendment (YYYY-MM-DD)` when a fact changed              |
| Ships, abandons or supersedes part of a spec                             | A status banner at the top of the spec in `docs/specs/`; delete a plan in `docs/plans/` once it ships |

Rules that keep this honest:

- **ADR decision text is never rewritten.** Change the Status line, add "Superseded by" / "Amended
  by" links, and record the new fact in a dated Amendment section. A new decision gets a new ADR.
- **No hand-kept ADR index.** An ADR's own Status line is the only record of its state; nothing
  else lists ADRs by hand (a shared index every ADR PR edits is a merge-conflict magnet).
  `bun run adr:list [filter]` prints number, title and Status on demand.
- **Spec bodies stay as designed**; only their status banner moves.
- **Shipped vs planned:** a flow page describes only code on `main`. Designed-but-unbuilt work
  appears only in a "Planned, not built" note linking its spec.
- **No claim beyond the evidence:** never mark something implemented without the code, and keep
  "not verified live" where nobody checked it in the running app.
- One place per doc type: specs in `docs/specs/`, ADRs in `docs/adr/`, plans in `docs/plans/`,
  machine-readable verification rows in `docs/evidence/` (ADR-0074; the landing reads them). The old
  `docs/superpowers/` folder was retired into `docs/specs/` and `docs/plans/`; do not recreate it.
- Every PR body answers the template's **Docs** section; "N/A" needs a reason.
- **Feature docs are on trial since 2026-10-19** (review 2026-11-19, `features/index.mdx`). Read
  a feature's doc before changing it, then only the paths its "Where it lives" table names. A doc
  describes the current state and is rewritten, never appended to; it links ADRs and never copies
  their reasoning; it stays under 100 lines.
- A full audit (every ADR, spec and doc page against the code) is on demand only — before a
  release or a native port — not scheduled.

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
  `bun run check-types` (`bun run verify` does this for you), or the apps that import web-ui fail with "Cannot find module". CI already
  builds packages first. Rebuild after editing web-ui components.

## Common Commands

- `bun run db:push` — Push Drizzle schema to DB (run from monorepo root, NOT from `packages/infra-db/`)
- `bun run db:studio` — Open Drizzle Studio to inspect DB
