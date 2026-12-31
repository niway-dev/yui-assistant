---
title: Cloud backend
description: Convex backend for Yui accounts, sessions, plans and Macs, proxied through askyui.app.
lastVerified: 2026-12-31
paths:
  - apps/cloud
  - apps/web/src/routes/api
  - apps/web/src/lib/api-fetch.ts
  - apps/web/src/lib/auth/get-auth-session.ts
  - apps/web/wrangler.jsonc
  - packages/infra-cloudflare/src/proxy-handler.ts
  - .github/workflows/release-cloud.yml
  - .github/workflows/release-please.yml
  - env.config.json
---

## What it does

`apps/cloud` is Yui's Convex backend: Better Auth (Google, GitHub, Apple, magic link, desktop
`@better-auth/electron` and signed bearer tokens) plus the `/api/v1/*` account and devices API,
including free-session claims (`POST /api/v1/account/trial/claims`, stored in `trialSessions`).
`apps/web` stays on Cloudflare Workers at `askyui.app` (ADR-0055) and proxies `/api/auth/*` and
`/api/v1/*` to the Convex HTTP site. The legacy `apps/api` Worker, `packages/infra-db` and
`packages/infra-auth` remain only as the rollback target until the post-cutover soak completes; CI does
not release or deploy them.

## How it works

1. A browser or the desktop app calls `https://askyui.app/api/auth/*` or `/api/v1/*`.
2. `apps/web`'s `createProxyHandler` adds `X-Yui-Proxy-Secret` from `PROXY_SECRET` and forwards
   Cloudflare's `cf-connecting-ip` as `X-Yui-Client-IP`, then fetches `VITE_SERVER_URL` (the Convex
   `CONVEX_SITE_URL`). It keeps `x-forwarded-host` / `x-forwarded-proto` on auth routes.
3. `apps/cloud/convex/http.ts` rejects requests without the matching proxy secret in constant time
   (`lib/proxyAuth.ts`), normalizes bearer headers (`lib/bearer.ts`), applies per-IP and per-email
   rate limits, and serves auth and the oRPC `/api/v1` handlers.
4. `getAuthSession` (SSR session lookup) uses the same proxy headers; there is no Service Binding.
5. Environment: Convex needs `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` and `PROXY_SECRET` (required),
   plus optional provider pairs, `RESEND_API_KEY` + `AUTH_EMAIL_FROM`, `CORS_ORIGIN`. The web
   Worker needs `VITE_SERVER_URL` and the same `PROXY_SECRET`. Production values live in the GitHub
   `production` environment; `release-cloud.yml` sets them on Convex before `convex deploy`.
6. `release-please.yml` releases `apps/cloud` as `cloud-v*` and deploys it through
   `release-cloud.yml`. A web release waits for `deploy-cloud` in the same run.

### Cutover and rollback

- **No row migration:** Neon production had 0 external users, so there is no data import; the
  owner re-signs in on Convex at cutover.
- **Rollback:** revert the `VITE_SERVER_URL` GitHub variable to the `yui-api` Worker URL
  (`https://yui-api.<account>.workers.dev`), restore the `API_SERVICE` service binding in
  `apps/web/wrangler.jsonc` plus `api-fetch.ts`'s binding lookup, and redeploy web. `apps/api`,
  `packages/infra-db` and `packages/infra-auth` are still present for this. It relies on the
  `yui-api` Worker already deployed: no workflow deploys it.
- **Rollback that needs a changed API:** restore `deploy-api.yml` and the `verify:api` script from
  Git (last present in `b2ff9c02`) in a PR, then run that workflow by hand: it verifies the commit
  and takes its values from the GitHub `production` environment. Do not run `bun run deploy` in
  `apps/api` from a machine: it can replace the Worker's production values with a local `.env`.

## Decisions

- **Convex as a pure backend behind the existing web proxy:** keeps `askyui.app` origin, cookies,
  security headers and desktop sign-in unchanged while replacing the Neon-backed API.
  _Rejected:_ moving the site to Convex static hosting. _Reopen when:_ Cloudflare Workers cannot
  serve a required web feature or the proxy adds unacceptable latency.
- **Authenticated proxy channel instead of a public Convex site:** `X-Yui-Proxy-Secret` stops
  direct `*.convex.site` calls, and `X-Yui-Client-IP` keeps rate limits per real caller rather than
  per Cloudflare egress address. _Rejected:_ trusting `x-forwarded-for` or exposing Convex
  publicly. _Reopen when:_ Convex supports origin-locked Worker routing without a shared secret.
- **No Neon row migration:** production had no external users, so a one-time import adds risk
  without keeping any user data. _Rejected:_ a database copy script. _Reopen when:_ an active
  external account exists before cutover.
- **Keep `apps/api` until soak finishes:** rollback stays a config change instead of a code
  resurrection. _Reopen when:_ the owner signs off after soak (then retire in the cleanup step).
- **Convex values set on every cloud release:** GitHub `production` stays the source of truth, so
  a fresh deployment is rebuilt from one place. _Rejected:_ hand-setting values only on Convex.
  _Reopen when:_ Infisical syncs directly to Convex.

## Gotchas

- **`PROXY_SECRET` must match on both ends:** the web Worker's secret and the Convex deployment
  variable. A mismatch makes every `/api/auth/*`, `/api/v1/health` and `/api/v1/*` call return 403.
- **Rotating `PROXY_SECRET`:** update the secret in the GitHub `production` environment, run
  `release-cloud.yml` to write it to Convex, then immediately run `deploy-web.yml` to rebuild and
  update the web Worker. Between the two deploys the two sides disagree, so every proxied request
  returns 403 for that brief window.
- **The web build fails without `PROXY_SECRET` in `apps/web/.env`:** the prerender reads only that
  file (plus `VITE_SERVER_URL`); `deploy-web.yml` writes both from the `production` environment.
- **Proxy headers are stripped from callers:** `createProxyHandler` deletes any incoming
  `X-Yui-Proxy-Secret` or `X-Yui-Client-IP` before setting the trusted values.
- **`VITE_SERVER_URL` must be an absolute Convex site URL:** the proxy builds a `Request` from it;
  `yui-api` no longer has a public host.
- **Not verified live:** production Apple Sign-In and the already-installed `1.7.11` desktop
  binary against the upgraded server need a live check at cutover.
