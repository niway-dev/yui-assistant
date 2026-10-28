# ADR 0003 — Stack and Electron pin for the desktop overlay product

- **Status:** accepted. Superseded in part by ADR-0029 (the "`apps/web-hono` stays inert"
  clause only — `apps/web-hono` now serves Yui's public landing site). Two other
  statements are stale; see the 2026-10-16 amendment. Amended 2026-10-27 by ADR-0087 (TanStack AI 1.0 pins).
- **Superseded in part by:** ADR-0029 (web-hono clause); ADR-0020 / ADR-0021 (CI shape)
- **Date:** 2026-09-03
- **Applies to:** the desktop overlay product (Phases 0–12 of `docs/execution-plan.md`)

## Context

`cheating-daddy-cris/documentation/09-reimplementation-reference.md` (§Target
stack) specifies the shape to build on: `kaipu-record`
(`kaipu-record-monorepo/apps/kaipu-record`) for the Electron application
structure, and `niway-dev/monorepo-template` (reviewed at commit `ce0ff92`) for
workspace/tooling conventions. They are complementary: Kaipu is the mature
Electron reference in this workspace (packaging, signing, notarisation, IPC
shape already solved); the template is the source of the bun/Turborepo/catalog
conventions this repository already uses.

The spec explicitly warns against running `monorepo-template`'s `bun run
customize` for this product — at the commit it reviewed, none of that script's
patterns targeted Electron. This repository's `apps/desktop` now _does_ have a
working desktop pattern (added the same day, `niway-dev/monorepo-template#22`),
but the product itself is still built directly on Kaipu's shape inside
`apps/desktop`, not regenerated through the customizer — see "What to take from
`monorepo-template`" below.

## Decision

| Layer         | Choice                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| Shell         | Electron, pinned **exactly** to `44.1.1` (not a caret range)                                          |
| Structure     | Kaipu Record shape: `src/main` / `src/preload` / `src/renderer` / `src/shared`, inside `apps/desktop` |
| Language      | TypeScript, ESM, strict                                                                               |
| UI            | React 19, feature folders, CSS modules, shared tokens (`@invisible-assistant/tokens`)                 |
| Build         | `electron-vite` (dev/build/preview), `electron-builder` for distribution                              |
| Model runtime | TanStack AI behind a provider port, exact pinned version (Phase 8, not now)                           |
| Repo          | bun workspaces + catalog, turbo, release-please                                                       |
| Quality       | oxlint + oxfmt, vitest, Playwright for the overlay                                                    |

### Electron: exact pin, not a range

`44.1.1` was already the pin this repository's `apps/desktop` carried before this
product existed (`^44.1.1` in `apps/desktop/package.json`, from the template's own
desktop pattern) — this ADR tightens that to an **exact** pin and states why it
must stay exact. `setContentProtection` (the capture-exclusion call — Phase 2) is
the single most valuable behaviour this product depends on, and the source spec
re-verified it specifically on Electron 44 with a separate-process
`desktopCapturer` test. A caret silently moves the runtime that verification ran
against; an exact pin means every contributor and every CI run tests the same
engine the acceptance test was written for. Re-run the Phase 2 acceptance test on
every Electron bump and treat a failure as release-blocking, not a follow-up.

### Where the previously-shipped `apps/desktop` content goes

`apps/desktop` currently holds the template's Todo CRUD example (SQLite via
`ITodoRepository`, `docs/adr/0001-desktop-app.md`). That example is replaced by
this product in Phase 1, not kept alongside it — one Electron app in this
monorepo, not two. `ITodoRepository`'s SQLite adapter loses its only consumer;
`docs/adr/0001-desktop-app.md` is not retracted (it correctly records why the
example existed), but its "what would reopen this" no longer needs a second
local-first consumer to justify extracting `packages/infra-sqlite` — there will
be zero consumers after Phase 1, and that package was never created.

### What to take from `monorepo-template`, and what not to

| Keep or adapt                                                        | Already true in this repo?                                                                                                                                                                                  |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bun workspaces, version catalog, Turborepo                           | Yes                                                                                                                                                                                                         |
| TypeScript strict, `packages/domain` / `packages/application` shape  | Partial — those packages exist for the Hono pattern; the overlay's own pure package is new (Phase 5), not a reuse of the existing ones, since its domain (sessions, VAD, profiles) is unrelated to `ITodo*` |
| React 19, Vite, `@invisible-assistant/tokens`, Vitest, oxlint, oxfmt | Yes                                                                                                                                                                                                         |
| `infra-env`-style validation of non-secret config at process start   | To adopt in Phase 1/8; secrets themselves go in `safeStorage`, never `.env`                                                                                                                                 |
| `release-please`                                                     | Not yet wired — Phase 0 adds it                                                                                                                                                                             |

**Explicitly out of scope for this product:** the Hono/Elysia Worker apps,
Cloudflare deployment, Neon/Drizzle, Better Auth, Convex, mobile apps, and the
server-function runtime. `apps/web-hono` and `apps/server-hono` stay in this
repository (kept by explicit decision, 2026-09-03) but are not wired into this
product's `verify`/CI gate and this product does not depend on them.

## Alternatives rejected

- **Regenerate via `bun run customize`.** Rejected per the spec: the customizer's
  patterns model web/backend/fullstack/Convex products, none of which fit an
  Electron-only, no-server product; running it would remove packages on
  assumptions that do not hold here.
- **A caret range on Electron (`^44.1.1`).** Rejected: silently invalidates the
  Phase 2 acceptance test's engine guarantee on every patch release.
- **A second Electron app** (keep the Todo example, add the overlay as
  `apps/overlay` or similar). Rejected: no product reason for two desktop apps in
  one repo, and it would leave `apps/desktop`'s name misleading.
- **Fork `kaipu-record` wholesale into this repo.** Rejected for the same reason
  ADR-0001 rejected it for the Todo example: most of that app is Kaipu's own
  product; only its shape (structure, IPC pattern, packaging config) is the
  reusable part, and ADR-0005 gates exactly which pieces are reused and how.

## Consequences

- `apps/desktop/package.json`'s `electron` dependency moves from `^44.1.1` to
  `44.1.1` (no caret) as part of this ADR's landing.
- Phase 1 deletes the Todo-example application code (`src/main/infrastructure/
sqlite-todo.repository.*`, `src/main/ipc/todos.ipc.ts`, the renderer's `todos`
  feature) and replaces it with the overlay's own `register*` subsystems. Kept
  as-is: `electron-vite.config.ts`'s shape, `electron-builder.yml`'s packaging
  conventions, the `@electron-toolkit/tsconfig` extension, workspace deps as
  `devDependencies` (all established by ADR-0001 and still correct here).
- The pure domain package built in Phase 5 is new (e.g. `packages/overlay-core`),
  not an extension of `packages/domain`/`packages/application` — the Todo
  domain and the overlay's session/profile/VAD domain do not share a bounded
  context.
- CI gains a per-OS matrix (Phase 0's own deliverable) scoped to what this
  product needs verified — see ADR-0003's sibling, the CI workflow, for exact
  runners.

## Non-goals

- Removing `apps/web-hono` / `apps/server-hono` from the repository. That is a
  separate, later decision if they are never used for anything.
- Extracting a `packages/infra-sqlite` or otherwise generalising the Todo
  example's storage adapter. It has zero consumers after Phase 1; there is
  nothing to generalise.
- Deciding TanStack AI's exact version or provider adapters now — that is
  Phase 8, §6 of the spec.

## What would reopen this

- Electron 44.1.1 reaching end of support before this product ships, or a
  security advisory forcing an earlier bump — re-run the Phase 2 acceptance test
  before accepting any new pin, exact or not.
- A real product need for `apps/web-hono`/`apps/server-hono` (e.g. a licensing
  or telemetry backend) — revisit whether they should be wired into this
  product's CI, or stay fully separate.
- A second local-first Electron/desktop product appearing in this workspace —
  re-open the "extract a shared package" question this ADR declines to answer now.

## Amendment (2026-10-16): TanStack AI and the CI matrix

- **TanStack AI is no longer "not now".** `apps/desktop/package.json` pins
  `@tanstack/ai` `0.64.1`, `@tanstack/ai-anthropic` `0.19.4` and
  `@tanstack/ai-openai` `0.26.0`; the providers live in `apps/desktop/src/main/ai/`
  (see ADR-0030 and ADR-0031). The non-goal about deciding the exact version and
  adapters was resolved in Phase 8.
- **There is no per-OS CI matrix.** `.github/workflows/ci-desktop.yml` runs one
  `ubuntu-latest` job (`bun run test`, then the Playwright smoke), only on push to
  `main` and `desktop-v*` tags. The decision and its reversal condition are in
  ADR-0020 and ADR-0021: Windows/Linux product legs return only when that platform
  work starts. macOS is used only for signing in `release-desktop.yml`.
- The `apps/web-hono` inert clause is superseded by ADR-0029, as the status says.

## Amendment (2026-10-27): TanStack AI 1.0

`apps/desktop/package.json` now pins `@tanstack/ai`, `@tanstack/ai-anthropic` and
`@tanstack/ai-openai` at exactly `1.0.0` (ADR-0087). The exact-pin rule above is unchanged.
