# Architecture

Yui is a Bun/Turborepo monorepo with two products sharing packages: the desktop overlay
(`apps/desktop`, the active product) and the web product (`apps/web` + `apps/api`). Decisions that
shape one feature live in `docs/features/<slug>.md`; decisions that span three or more features are
the invariants below. Numbered ADRs were retired on 2026-12-30; Git holds their history.

## Repository shape

- `apps/desktop` — Electron 44.1.1 overlay, React renderer, local-first. Its pure domain package is
  `packages/overlay-core`; it imports `packages/domain` only through
  `@invisible-assistant/domain/answering`.
- `apps/web` — TanStack Start app on `askyui.app`: prerendered landing and client-rendered
  `/dashboard/*`, proxying `/api/*` to the API through the `API_SERVICE` binding.
- `apps/api` — Hono + oRPC API Worker (`yui-api`) with Better Auth and Neon/Drizzle.
- `apps/documentation` — Astro Starlight documentation site (unrelated to the overlay build).
- `packages/*` — `overlay-core`, `domain`, `application`, `infra-*`, `i18n`, `tokens`, `web-ui`,
  `config`. Web/API packages follow `domain <- application <- infra-*`.

## Invariants

### Clean-room policy and Kaipu reuse approval

The desktop product is an independent rewrite of the prior app. Nobody copies, translates or reads
code, tests, assets, binaries, prompts or comments from `cheating-daddy-cris` or `sohzm/cheating-daddy`;
implement from behaviour specifications and vendor documentation. `docs/provenance-ledger.md` records
every initial package's source, licence and reviewer. Reusing code from `kaipu-record` requires an
explicit per-package approval: the permission subsystem, global-shortcut subsystem and auto-updater
are approved; nothing else is. _Why:_ the prior codebase mixes the author's work with GPL-3.0
upstream code, and an explicit ledger keeps provenance reviewable. _Rejected:_ relying on copyright
ownership of author-written files, or copying Kaipu wholesale because it was MIT at the time.
_Reopen when:_ a new Kaipu subsystem is needed (approve separately), or an IP review before a
release finds the rewrite is not clean.

### Source-available PolyForm Noncommercial license

The repository is source-available under PolyForm Noncommercial License 1.0.0, not open source.
Every `package.json` carries the SPDX id, `LICENSE` is the unmodified official text, commercial use
needs `COMMERCIAL.md`, and the Yui name, logo, mascot and `askyui.app` are not licensed
(`TRADEMARKS.md`). Outside pull requests are not accepted (`CONTRIBUTING.md`). _Why:_ keep the
commercial right for signed builds, licenses and the hosted cloud while publishing the source.
_Rejected:_ MIT/Apache-2.0, AGPL-3.0 dual licensing, FSL-1.1, and a custom license. _Reopen when:_
accepting outside code (a CLA or another license is needed), a legal review finds PolyForm
unsuitable for the distributed app, or commercial licensing demand changes the intent.

### Local-first verification and per-unit release gates

Iteration is verified locally: lefthook pre-push runs `bun run verify:changed`, and `bun run verify`
is the single definition of "verified" (lint, format check, scripts tests, generated-doc checks,
package builds, type checks, tests). Cloud verification runs on pull requests
(`pr-validation.yml`) and at the release boundary: each release workflow runs
`verify:shared && verify:<unit>` on the exact SHA it ships, and a red gate stops signing/deploying.
A pull request from a fork passes the security gate (`scripts/security-gate.ts`, the base commit's
copy) before anything is installed or run. One `verify` script per scope exists; shared-package
changes are tested by every app that depends on them. _Why:_ the shipped SHA has an independent
gate, and fork contributors run no local hooks. _Rejected:_ trusting a bypassable local hook alone,
or running pull request code before the fork gate. _Reopen when:_ outside pull requests stop being
accepted, or `verify` grows slow enough that agents bypass it.

### Apps named by role, Workers named `yui-*`

Directories and packages state their role (`apps/web`, `apps/api`, `apps/desktop`,
`apps/documentation`). Cloudflare Workers carry the product name (`yui-web` serves `askyui.app`,
`yui-api` is reached through the service binding). Release-please components keep their historical
names (`web`, `api`, `desktop`). _Why:_ the repository already belongs to one product, while
Workers sit next to other projects in the Cloudflare dashboard. _Rejected:_ a `yui-` prefix on every
directory, renaming only Workers, or renaming release components and breaking tag history.
_Reopen when:_ the repository hosts a second product's web or API app.

### Yui display name vs data identity

User-visible copy and branding say "Yui" (the installed bundle is "Yui Invisible Assistant"), but
`appId` stays `com.invisibleassistant.desktop`, the deep-link scheme stays `yui://`, and `userData`
is pinned to the `desktop` directory in `src/main/infrastructure/pinned-user-data.ts` unless a
`--user-data-dir` override is passed. _Why:_ a display rename must not orphan existing sessions,
profiles, credentials or models, and macOS keys permissions on the bundle id. _Rejected:_ letting
`productName` drive `userData`, or migrating/renaming the data directory. _Reopen when:_ a new
bundle id or explicit data migration is deliberately designed (e.g. a new signed distribution
identity).

### Locale and i18n from the start

Every user-facing string goes through the message catalog from the start, including renderer UI,
main-process errors/status text and macOS `NS*UsageDescription` metadata. `@invisible-assistant/i18n`
is the one mechanism; English is the default/fallback and Spanish ships alongside it. Model-facing
content (instructions, profile markdown, transcript, prompt text) is product content, not UI chrome,
and is not localized by this invariant. _Why:_ retrofitting i18n is expensive and the primary user is
bilingual. _Rejected:_ hardcoded English with later extraction, or a second localization package.
_Reopen when:_ the supported locale set expands beyond EN/ES or `packages/i18n` stops fitting a
non-DOM main-process consumer.

### `.env`-only configuration without `wrangler.jsonc` `vars`

Local values live in `.env` files generated from Infisical by `scripts/env-pull.ts` and
`env.config.json`; `.env.example` files document names only. Production values come from the GitHub
`production` environment and are written as a temporary `--secrets-file` for `wrangler deploy`.
`wrangler.jsonc` carries no `vars`, `[vars]` or `[env.*]` blocks, and `.dev.vars` is never created:
Wrangler and the Cloudflare Vite plugin auto-load `.env`, so a second source drifts. _Why:_ one
source of truth per environment, and the web build's prerender Worker reads `.env` only. _Rejected:_
`infisical run --`, dotenvx-committed files, stage-named tags, or per-Worker `vars` blocks.
_Reopen when:_ Infisical is replaced, or its CLI supports recursive tag-filtered export (then
`folders` can go).

## Doc map

- `docs/features/` — flat living feature docs (`desktop-overlay-and-windowing`, `audio-and-transcription`,
  `answering-and-reasoning`, `sessions-threads-and-notes`, `accounts-billing-and-web`, `release-and-deploy`).
- `apps/documentation/src/content/docs/` — the public desktop flow pages and documentation site.
- `docs/specs/`, `docs/plans/` — ephemeral designs and working plans; `docs/evidence/` — verification
  rows read by the landing.
