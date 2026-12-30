---
title: Accounts, billing and web
description: askyui.app landing and dashboard, Better Auth accounts, desktop browser sign-in, free sessions, API hardening, early-access status and privacy boundaries.
lastVerified: 2026-12-30
paths:
  - apps/web
  - apps/web/src/routes
  - apps/web/src/components/landing
  - apps/web/src/components/dashboard
  - apps/web/src/components/account
  - apps/web/src/components/legal
  - apps/api
  - apps/api/src/security
  - apps/api/src/modules/account
  - apps/api/src/lib/auth.ts
  - apps/api/wrangler.jsonc
  - apps/web/wrangler.jsonc
  - packages/infra-auth
  - packages/infra-db
  - packages/infra-email
  - packages/domain/src/accounts
  - packages/domain/src/constants
  - apps/desktop/src/main/account
  - apps/desktop/src/renderer/src/features/account
  - packages/overlay-core/src/free-sessions.ts
  - apps/desktop/src/main/free-sessions
  - apps/desktop/src/renderer/src/features/free-sessions
---

## What it does

One web app at `askyui.app` serves Yui's public landing and signed-in account dashboard; a separate
API Worker provides accounts behind that origin. The desktop account is optional: signing in in the
browser unlocks account/plan views and 5 more useful sessions after the 3 local ones; every screen
and mode works without one. Billing, checkout, credits and the server trial endpoint are not built.

## How it works

- **One web origin.** `apps/web` (TanStack Start, Worker `yui-web`) serves prerendered pages
  (`/`, `/en`, `/es`, `/features`, `/en/features`, `/es/features`), `/login`, `/auth/desktop`, legal
  `/terms` and `/privacy`, and client-rendered `/dashboard/*` (`plan`, `macs`, `billing`, `how`,
  `settings`; `/account` redirects to `/login`). `/api/*` proxies via `API_SERVICE`; `/dashboard`
  is `ssr: false` and requires a session.
- **API.** `apps/api` (Hono + oRPC, Worker `yui-api`) runs Better Auth 1.7.11 on Neon/Postgres via
  Drizzle (`packages/infra-db`, `yui_` tables). Google/GitHub/Apple providers are enabled only when
  env vars exist; magic links use `SendMagicLink` and `@invisible-assistant/infra-email` (Resend
  on the shared Niway sender): a local host without a key prints the link, a deployed host refuses.
- **Sessions and sign-in.** Web sessions last 30 days; email + password is off except
  `EMAIL_PASSWORD_AUTH=enabled` on a local address for integration tests. OAuth tokens are
  encrypted; `baseURL` comes from `BETTER_AUTH_URL`. The desktop uses `@better-auth/electron`:
  `yui://auth/callback` carries a single-use code bound to PKCE S256/state, with a paste-code
  fallback; the token stays in the macOS Keychain via `safeStorage` and goes as
  `Authorization: Bearer` through the web proxy. Sign-out revokes that Mac only.
- **Optional desktop account.** No screen, window or mode requires an account to launch; setup/home
  is first, signing in lives in Settings › Account, and `/auth/desktop` is the browser half.
  Offline never signs a Mac out; only a server 401 or empty session does.
- **Free sessions.** `packages/overlay-core/src/free-sessions.ts` allows 3 useful sessions per Mac
  then 5 per account, spent locally first (8 total); sessions before `introducedAt` never count.
  A delivered answer, explanation or live recap charges one; History summaries are checked but
  never spend, and automatic digests/recaps never check or charge. `FreeSessionsService` in
  desktop main gates Ask, Explain, live Recap and manual History actions with a content-free
  ledger at `<userData>/free-sessions.json`. Screens show Settings counts, a Home line and sign-in
  card, the `sign-in-required` gate, refused rows and a soft-exhaustion notice. Claims queue
  locally (server `trial`/claim endpoint not built); past 8 is `soft`, `hard` is off.
- **API hardening.** Workers Rate Limiting guards auth email paths (5/60 s per IP, 1/60 s per
  target). `/api/v1/*` writes need a bearer header or trusted `Origin` (`CORS_ORIGIN` plus `yui:/`);
  cross-site `Sec-Fetch-Site` without `Origin` is 403, cookies use `SameSite=None`, and `yui-api`
  has `workers_dev: false` and `preview_urls: false`.
- **Early access and privacy.** Landing/dashboard say free during early access with Local or own
  keys and no Cloud price; `PLAN_SELECTION_OPEN` is `false`, so plan writes return 403 and no
  price/trial/charge shows. No analytics or telemetry ships; desktop logs are local JSONL with
  allowlist redaction, and the privacy policy says so.

## Decisions

- **One web app on one origin with `/dashboard/*`, API behind its proxy.** _Why:_ one codebase,
  cookie origin and prerendered public pages outside the client dashboard. _Rejected:_ a separate
  host or exposing `yui-api`. _Reopen when:_ cadences diverge or landing JS hurts LCP/INP.
- **Accounts run on Better Auth + Neon; providers are env-gated and email uses Resend.** _Why:_
  consistent first-party auth without blocking dev/CI boot. _Rejected:_ custom auth, placeholder
  secrets or logging links on deployed hosts. _Reopen when:_ a provider or email sender changes.
- **Email + password stays off outside local integration tests.** _Why:_ open sign-up lets someone
  pre-register another's address before an OAuth sign-in. _Rejected:_ unverified accounts or a
  pre-hijack guard. _Reopen when:_ passwords return with email verification.
- **The desktop account is optional and signs in through the browser.** _Why:_ a first answer must
  not require an account; `@better-auth/electron` with PKCE/Keychain keeps credentials out of the
  app. _Rejected:_ mandatory sign-in or a device-code flow. _Reopen when:_ Cloud needs identity.
- **The API assumes a public network: rate limits, origin guard and no public URL.** _Why:_
  obscurity is not security; send limits and origin checks protect accounts. _Rejected:_ an
  unguessable Worker URL or looser CORS/cookies. _Reopen when:_ headers fail or cross-origin calls.
- **Free sessions are 3 local then 5 per account, counted locally on delivered value.** _Why:_ an
  allowance lets people try Yui before an account; local-first spending and no mid-session cut keep
  the total 8. _Rejected:_ no allowance or a 5-only pool lost on sign-in. _Reopen when:_ licenses
  go on sale (each early-access account gets its 5 back once), or the local file is reset often.
- **Plan selection is closed; billing and credits are not built and soft enforcement stays on.**
  _Why:_ without a checkout, blocking after 8 leaves no exit, so answers continue with a notice.
  _Rejected:_ plans without payment, legacy constants as prices or early `hard`. _Reopen when:_
  billing and the server claim endpoint ship with notice and `PLAN_SELECTION_OPEN` flips.
- **Operational access records are separate from optional product analytics.** _Why:_ auth/grant/
  consumption records are necessary service data; analytics needs consent, retention and a
  pseudonymous identity, with desktop diagnostics off. _Rejected:_ analytics as the authoritative
  store or fingerprinting. _Reopen when:_ web measurement or trial accounting needs a ledger.

## Gotchas

- `PLAN_PRICE_MONTHLY_USD`, `TRIAL_DAYS`, plan schemas/statuses and the desktop trial-end dialog are
  legacy remnants, not a live offer; an `account_plan` row is not a license.
- A packaged build needs `MAIN_VITE_WEB_URL` (e.g. `https://askyui.app`) or sign-in cannot work;
  `release-desktop.yml` fails without it. The renderer never sees the token, and a build with no web
  origin is never gated because it cannot sign in.
- `yui-api` is not reachable at `workers.dev`; `VITE_SERVER_URL` must still be an absolute URL for
  the proxy Request, but its host is not publicly routed.
- `deploy-api.yml` does not migrate the database: run `bun run db:push` against production before a
  schema-changing release; dev databases may keep orphan `monorepo_template_*` tables.
- The deployed Worker refuses `EMAIL_PASSWORD_AUTH=enabled` unless `BETTER_AUTH_URL` is local. Local
  `.env` files come from `bun run env:pull` (Infisical), never `wrangler.jsonc` or `.dev.vars`.
- The landing's verified-apps list comes from `docs/evidence/capture-invisibility.json`; a provider
  shows only when its newest row passed with a recording. Do not hand-edit it.
- Legal pages exist and are linked, but operator/location/contact/governing-law facts are
  placeholders until the owner confirms them.
