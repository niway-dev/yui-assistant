# Development Rules

`invisible-assistant` is a bun/Turborepo monorepo, scaffolded from monorepo-template, now home to
two unrelated products:

- **`apps/desktop`** — the active build: a clean-room desktop overlay (a memory assistant for live
  conversations), specified in `docs/execution-plan.md` and the living feature docs under
  `docs/features/`. Electron, pinned exactly to `44.1.1`, Kaipu Record shape (`src/main` /
  `src/preload` / `src/renderer` / `src/shared`). Before touching this app, read the `desktop/flow/`
  page for the stage you change, its `docs/features/<slug>.md` page and any open plan in
  `docs/plans/`. The old progress log was removed on 2026-10-20
  ([last version](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md));
  a PR records the checks it ran and what was "not verified live" in its own body.
- **`apps/web`** (TanStack Start) + **`apps/api`** (Hono + oRPC API) — the web
  product's home, served as one app on `askyui.app` (`docs/features/accounts-billing-and-web.md`).
  `apps/web` serves Yui's public landing site (`/`, `/en`, `/es`, `/features`, prerendered) and the
  signed-in account dashboard at `/dashboard/*` (client-rendered, `ssr: false`; sign-in is `/login`,
  and `/account` redirects to it). The landing, `/login` and `/dashboard/*` carry no shared template
  chrome or session fetch. Still not wired into the overlay's `verify`/CI gate, since the two
  products remain unrelated.

Plus `apps/documentation` (Astro Starlight, describes the Hono pattern, not the overlay product),
and `apps/video` (Remotion, renders the overlay's product videos from its own components; renders are
never committed, see `docs/features/demo-videos.md`).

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

These apply to `apps/web` / `apps/api` and `packages/domain` / `packages/application` —
`apps/desktop` does not use `packages/application` and uses `packages/domain` only through its
`answering` module (see below). Its own pure domain package is `packages/overlay-core` (Phase 5, shipped).

- `domain` never imports from `application` or `infra-*`
- `application` never imports from `infra-*` (uses domain interfaces)
- `infra-*` never imports from `application`

### `apps/desktop` (the overlay product)

- **The renderer never touches Node** — `contextIsolation: true`, `nodeIntegration: false`, and
  every main-renderer call crosses a single typed `contextBridge` API built from `IPC_CHANNELS` and
  `DesktopApi` in `src/shared/types` (the source of truth on both sides of the boundary — see
  `general-knowledge/desktop/ipc-contract.md`).
- **No OS-native popups in the renderer.** No `title` attribute tooltips, native `<select>`, `<datalist>`, date/color pickers or native context menus: the OS draws them outside the window's content protection, so they appear in a screen share while Yui stays hidden (confirmed live 2026-10-21). Draw popups inside the window (in-DOM), or in a protected popover window when they must leave the window's bounds (the rail menus). See `docs/features/desktop-overlay-and-windowing.md`.
- **Capture-hidden, the cursor is not Yui's to change.** While hidden from screen share the OS cursor stays the arrow over every Yui window: no hand, I-beam, grab, resize or drag ghost, because the share captures the cursor, not the window. `base.css` forces it under `html[data-capture-hidden]`; `lint` fails on any `cursor … !important` that could win over it. Plain `cursor: pointer` on a control is fine: it is the visible-mode affordance and is overridden while hidden. Say hidden-mode state with pixels (fills, `aria-pressed`, in-DOM tooltips), never with the cursor.
- `src/main/index.ts` composes one `register*(…)` subsystem function per concern, all called inside
  `app.whenReady()` (`general-knowledge/desktop/main-process-architecture.md`).
- No `packages/application` import. `packages/domain` is imported **only** through
  `@invisible-assistant/domain/answering` (types, constants and pure functions). This product's own
  pure domain package is `packages/overlay-core` (Phase 5 of `docs/execution-plan.md`, shipped): VAD, event log, profiles,
  reasoning selection and the local model catalog live there.
- Reusing code from `kaipu-record` (named `kaipu-record-monorepo` in older records) requires an
  explicit per-package approval recorded in `docs/architecture.md` (`## Invariants`) and
  `docs/provenance-ledger.md` — only the permission subsystem, global-shortcut subsystem and
  auto-updater are approved. Do not copy from `cheating-daddy-cris` or `kaipu-record` without
  checking the clean-room invariant in `docs/architecture.md` first.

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
| A repo-level feature's paths, configuration, flow, decision or gotcha    | Its living page in `docs/features/<slug>.md` (refresh `paths:` and `lastVerified`)                    |
| A decision spanning three or more features                               | `docs/architecture.md` under `## Invariants`, rewritten in place                                      |
| Ships, abandons or supersedes part of a spec                             | A status banner at the top of the spec in `docs/specs/`; delete a plan in `docs/plans/` once it ships |

Rules that keep this honest:

- **Decisions live in feature docs and `docs/architecture.md`.** Rewrite a feature decision in place
  in `docs/features/<slug>.md`; cross-feature decisions go in `docs/architecture.md` under
  `## Invariants`. Never recreate the retired numbered-ADR folder or numbered decisions; Git holds
  the history.
- **Living feature docs are flat and bounded.** One file per feature at `docs/features/<slug>.md`,
  no nested folders and no hand-kept `README.md`/`index.md`; keep each under 120 lines with the
  exact frontmatter (`title`, `description`, `lastVerified`, `paths:`) and four headings
  (`What it does`, `How it works`, `Decisions`, `Gotchas`). Every `paths:` entry must exist; add
  `Modes & flags` or `Contracts` only when needed. No code dumps or changelog.
- **Spec bodies stay as designed**; only their status banner moves.
- **Shipped vs planned:** a flow page describes only code on `main`. Designed-but-unbuilt work
  appears only in a "Planned, not built" note linking its spec.
- **No claim beyond the evidence:** never mark something implemented without the code, and keep
  "not verified live" where nobody checked it in the running app.
- One place per doc type: specs in `docs/specs/`, decisions in `docs/features/` and
  `docs/architecture.md`, plans in `docs/plans/`, machine-readable verification rows in
  `docs/evidence/` (the landing reads them). The old `docs/superpowers/` folder was retired into
  `docs/specs/` and `docs/plans/`; do not recreate it.
- Every PR body answers the template's **Docs** section; "N/A" needs a reason.
- Read the owning feature doc before changing its paths, then only the paths its `paths:`
  frontmatter names. A living doc describes current `main` and is rewritten, never appended to; it
  keeps decisions with their Why/Rejected/Reopen rationale.
- A full audit (every living feature doc, spec and documentation page against the code) is on
  demand only — before a release or a native port — not scheduled.

## Project-specific rules

- **Skill Configuration:** Skills in `.claude/skills/` may have a **Configuration** table with paths
  (e.g. `DOCS_BASE`). If a skill's configured path no longer matches the actual project path, update
  the skill's Configuration table directly so future sessions don't re-discover it.
- **Env / Wrangler (sharp gotcha):** local values live only in `.env` files generated from Infisical
  by `bun run env:pull` (`env.config.json`, `scripts/env-pull.ts`). `apps/api` and `apps/web`
  declare their schemas in `.env.schema` (Varlock) and commit `src/env.generated.ts` (checked by
  `bun run env:check`); `apps/ops`, `apps/cloud`, and `apps/desktop` still list names in
  `.env.example`. NEVER add a `vars` / `[vars]` / `[env.*]` block to `wrangler.jsonc` and NEVER
  create `.dev.vars` — Varlock refuses `.dev.vars` and Wrangler auto-loads `.env`, so a second
  source drifts. `deploy-api.yml` and `deploy-web.yml` deploy via `bun run deploy`
  (`varlock-wrangler deploy`, which uploads `__VARLOCK_ENV` from the GitHub `production`
  environment); `deploy-ops.yml` uses a temporary `--secrets-file`. Wrangler is pinned in the root
  catalog; keep `compatibility_date` current and identical across all `wrangler.jsonc`, and run
  `wrangler types` (or `varlock-wrangler types`) after editing one. Full rules in the hub link
  above and `docs/architecture.md`.
- **Desktop workspace deps are devDependencies, on purpose:** `externalizeDepsPlugin` externalizes
  exactly what `dependencies` lists, and electron-builder packages exactly that. The
  `@invisible-assistant/*` packages export raw TypeScript with no `dist`, so externalizing them would
  make Node `require` a `.ts` file at runtime. Keeping them in `devDependencies` bundles them into
  `out/` and keeps the source out of the shipped asar. Full reasoning in
  `docs/features/desktop-overlay-and-windowing.md`.
- **web-ui needs `dist/`:** `@invisible-assistant/web-ui` exports its components from built files, and
  `dist/` is NOT committed. `apps/web` imports only its `styles.css` (from `src/`), so type checks and
  tests need no build today; an app that imports a component must build it first
  (`bun run build --filter='@invisible-assistant/*'`), or it fails with "Cannot find module".
- **Checks run on Bun 1.5's built-in tools** (`bun lint`, `bun fmt`, `bun check`, `bun test`), not
  oxlint, oxfmt, tsc or Vitest. What stays on Vitest, and the traps (`--no-script`, `./` in test
  paths, mocking `electron`), are in `docs/features/release-and-deploy.md`.

## Common Commands

- `bun run db:push` — Push Drizzle schema to DB (run from monorepo root, NOT from `packages/infra-db/`)
- `bun run db:studio` — Open Drizzle Studio to inspect DB
