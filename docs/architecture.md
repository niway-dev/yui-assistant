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

### Open source under AGPL-3.0-only with a Contributor License Agreement

Yui is open source. `LICENSE` is the unmodified GNU AGPL version 3 text (`AGPL-3.0-only`, not any
later version) and every `package.json` carries that SPDX id. Code is Copyright (C) 2026 Cristian
Sotomayor, published by Niway S.A.C. (Lima, Peru), the operator named in the website terms and
privacy policy. Outside pull requests are accepted (`CONTRIBUTING.md`): an issue first for anything
beyond a typo, AI use disclosed, a person behind every pull request, and a `CLA.md` signature before
merge. Contributors keep their copyright and grant Niway S.A.C. the right to distribute their work
under any terms. The AGPL does not restrict commercial use; Niway separately sells a commercial
license for non-AGPL terms (`COMMERCIAL.md`). The Yui name, logo, mascot and `askyui.app` are not
licensed (`TRADEMARKS.md`). Versions already published under PolyForm Noncommercial 1.0.0 keep
those terms. _Why:_ trust, auditability and outside contributions are worth more than keeping the
code closed to a competitor who can already read it; the durable advantages are the hosted cloud,
cross-machine sync, signed builds, the update feed and the account relationship. _Rejected:_
PolyForm Noncommercial (it blocked paid work use and contributions without stopping
reimplementation), MIT or Apache-2.0 (a closed fork could ship without giving back), AGPL without a
CLA (no dual licensing without every past contributor), and BSL or FSL (not OSI open source).
_Reopen when:_ a legal review finds the AGPL unsuitable for the distributed app or the CLA
unenforceable, the project stops accepting outside code or dual licensing, or another license is
wanted.

### Local-first verification and per-unit release gates

Iteration is verified locally: lefthook pre-push runs `bun run verify:changed`, and `bun run verify`
is the single definition of "verified" (lint, format check, scripts tests, generated-doc checks,
package builds, type checks, tests), run on Bun's built-in tools. Cloud verification runs on pull requests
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
names (`web`, `desktop`). _Why:_ the repository already belongs to one product, while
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
`env.config.json`. `apps/api` and `apps/web` validate and type their variables with Varlock
(`.env.schema` → committed `src/env.generated.ts`, checked by `bun run env:check`). CI
deploys `apps/web` from the GitHub `production` environment via `varlock-wrangler deploy`
(`__VARLOCK_ENV`) and does not deploy `apps/api`. `apps/ops` still deploys via a temporary
`--secrets-file`, and `apps/ops`, `apps/cloud`, and `apps/desktop` document names in `.env.example`. `wrangler.jsonc` carries no `vars`, `[vars]` or `[env.*]`
blocks, and `.dev.vars` is never created: Varlock refuses `.dev.vars` and Wrangler auto-loads
`.env`, so a second source drifts. _Why:_ one source of truth per environment, schema-checked at
build and deploy time without a separate `infra-env` Zod package. _Rejected:_ `infisical run --`,
dotenvx-committed files, stage-named tags, or per-Worker `vars` blocks. _Reopen when:_ Infisical is
replaced, or its CLI supports recursive tag-filtered export (then `folders` can go).

## Doc map

- `docs/features/` — flat living feature docs (`desktop-overlay-and-windowing`, `audio-and-transcription`,
  `answering-and-reasoning`, `sessions-threads-and-notes`, `accounts-billing-and-web`, `release-and-deploy`).
- `apps/documentation/src/content/docs/` — the public desktop flow pages and documentation site.
- `docs/specs/`, `docs/plans/` — ephemeral designs and working plans; `docs/evidence/` — verification
  rows read by the landing.
