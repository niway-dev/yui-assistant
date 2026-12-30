---
title: Ops panel
description: The operator-only Yui Ops Worker, its D1 state, Access-guarded admin panel, people management, HTTPS link to Yui Cloud and deploy pipeline.
lastVerified: 2026-12-30
paths:
  - apps/ops
  - apps/ops/src/ops-api.ts
  - apps/ops/web/people-section.tsx
  - apps/ops/web/person-drawer.tsx
  - apps/ops/README.md
  - .github/workflows/deploy-ops.yml
  - .github/scripts/check-ops-deploy-config.mjs
  - packages/domain/src/schemas/ops.ts
  - docs/provenance-ledger.md
---

## What it does

Yui Ops is the operator-only panel at `https://ops.askyui.app` for feature flags, plans, devices
and blocked Yui Cloud accounts. Operators enter through Cloudflare Access, hold a Better Auth
session in ops' own D1, and use the `niway-admin-kit` `AdminPanel` with its `features` add-on and
host-rendered People section; Yui Cloud records live in Convex, never in ops D1.

## How it works

1. Every request, including static assets, passes the Cloudflare Access JWT guard; only
   `GET /healthz` and exact `GET /internal/flag-decisions` with a valid bearer secret skip it.
2. On load the SPA calls `POST /api/auth/cf-access/session`: verify Access JWT, require an
   `OPERATOR_EMAILS` email, create or reuse the operator plus an 8-hour cookie (`findOrCreateUser`);
   other auth routes are disabled.
3. `/api/auth/features/*` and `/api/ops/*` require an operator session whose email is in
   `OPERATOR_EMAILS` and matches the Access JWT email (`mode: "all"`); `/api/ops/*` writes also
   need an `Origin` matching the request origin or `BETTER_AUTH_URL`.
4. The only kit add-on is `features` with one registry key, `cloud-sync` (default `false`).
5. Convex calls `GET /internal/flag-decisions?userId=…` with `OPS_API_SECRET`; ops answers
   `on`/`off` per registry key, a global `on`/`off` beats a targeted `granted` row, and undecided
   or unregistered keys are omitted; `userId` may be absent for signed-out callers.
6. Ops calls Convex `/ops/v1/*` with the same secret: lookups (`users.findByEmail`, `findByIds`,
   `search`) and actions (`people.list/get/block/unblock`, `plans.set/clear`, `devices.revoke`),
   forwarding normalized `actorEmail` on writes. Without a 32+ character secret the link is off:
   `/api/ops/*` answers `503 api_not_linked`, search is hidden, and the internal route falls through
   to Access.
7. The People section at `/people` lists and searches accounts, opens a drawer for plan, block and
   device actions, and confirms destructive actions in a `ConfirmDialog`.
8. Merging an `ops` release PR or dispatching `deploy-ops.yml` runs `verify:shared` and `verify:ops`,
   runs the config guard, applies `migrations/` to remote D1, and deploys `yui-ops`.

## Contracts

- Shared shapes live in `packages/domain/src/schemas/ops.ts`; a plan is
  `{ kind, status, trialEndsAt, updatedAt }` (`kind` `license`/`cloud`, `status` `trial`/`active`/`canceled`).
- `GET /internal/flag-decisions` skips Access only for raw `GET` on the exact pathname; a wrong
  secret is `401` (`WWW-Authenticate: Bearer`), D1 failure `503`, all `Cache-Control: no-store`.
- Panel routes: `GET /api/ops/people?query&cursor`, `GET /api/ops/people/:id`,
  `POST /api/ops/people/{block,unblock,plan,plan/clear,devices/revoke}`. Errors are
  `400 invalid_request`, `404 not_found`, `502 api_failed` (route/status only), `503 api_not_linked`.
- Yui Cloud `/ops/v1/*` routes are `POST` JSON with the bearer secret at the bare `https` origin
  `YUI_CLOUD_URL` (loopback `http` locally), 5 s timeout, `redirect: "manual"`; `findByIds` batches
  at 100; `search` needs 2+ characters, at most 10 matches, 3.5 s deadline.
- Deploy inputs: GitHub `production` secrets `OPS_BETTER_AUTH_SECRET`, `OPS_ACCESS_AUD`, `OPS_OPERATOR_EMAILS`, `CLOUD_OPS_API_SECRET`; vars `OPS_BETTER_AUTH_URL`, `OPS_ACCESS_TEAM_DOMAIN`, `YUI_CLOUD_URL`.

## Decisions

- **Own Worker `yui-ops`, domain `ops.askyui.app`, and D1 `yui-ops`.** D1 stores only Better Auth
  operator records and kit `features` state and grants. _Rejected:_ putting ops state in the main
  API or Convex. _Reopen when:_ the panel moves off Workers or its state must share transactions
  with Convex.
- **Double guard: Access on every request, then an operator session with the same email.** Sessions
  come only from `POST /api/auth/cf-access/session`. _Rejected:_ trusting the Access JWT alone or
  the session email without re-checking the JWT. _Reopen when:_ another identity provider replaces
  Access.
- **Product records stay in Yui Cloud; ops is a guarded proxy with an audit actor.** Ops forwards
  normalized `actorEmail` with shared-schema bodies. _Rejected:_ storing or mutating Yui Cloud
  accounts, plans and devices in ops D1. _Reopen when:_ ops needs transactions across both sides.
- **One flag registry, no waitlist or early access.** The `features` add-on has only `cloud-sync`
  (`default: false`); no waitlist, early-access or invitation route or table exists because sign-up
  is open. _Rejected:_ copying Kaipu's invitation, waitlist and early-access add-ons. _Reopen
  when:_ sign-up closes.
- **Kaipu `apps/ops` pattern adapted under explicit per-package approval.** ADR 0002 rule 5 and
  ADR 0005 approve adapting the owner's own `niway-dev/kaipu-record` `apps/ops` pattern (Access
  guard, `cf-access` plugin, `features`, D1 migrations, flag endpoint, directory client, Worker
  layout); the provenance ledger records it and no third-party notice applies (the owner's own copyright), with
  invitations, waitlist, early access and Kaipu naming excluded. _Rejected:_ clean-room
  reimplementation or copying excluded pieces. _Reopen when:_ another Kaipu subsystem is reused or
  the source stops being the owner's.
- **Ops-to-Convex link is HTTPS with one shared `OPS_API_SECRET`.** The 32+ character secret is
  compared in constant time (SHA-256 both sides), responses are validated with Zod, and no secret
  or PII reaches logs. _Rejected:_ a service binding or an Access service token. _Reopen when:_ a
  second surface needs the same proofs or the link no longer fits one secret.
- **No `vars` block in `wrangler.jsonc`.** Config is `.env` locally and Worker secrets in
  production; a `vars` block drifts. _Rejected:_ a `vars` block. _Reopen when:_ wrangler stops
  loading `.env`.
- **`ops` is a fourth release unit with its own release PR, `ops-v*` tag and `deploy-ops.yml`.**
  `release-please.yml` watches `apps/ops/**` and calls the deploy workflow gated by `verify:shared`
  and `verify:ops` on the released SHA; a manual dispatch can redeploy a tag. _Rejected:_ folding
  ops into `api`/`web` releases or deploying from `main` without a unit gate. _Reopen when:_
  `deploy-cloud` lands or units split.
- **Pre-deploy guard refuses unsafe config and secrets.** `check-ops-deploy-config.mjs` rejects a
  placeholder D1 id, `REPLACE_ME`, a `vars` block, `ACCESS_JWKS_JSON`, `workers_dev`/`preview_urls`
  on, `run_worker_first` off, a wrong route, a non-exact `OPS_BETTER_AUTH_URL`, a non-bare team
  domain, missing operators, a one-sided cloud link, or a secret under 32 characters or equal to
  `OPS_BETTER_AUTH_SECRET`. _Rejected:_ trusting CI variables and `wrangler.jsonc` without a guard.
  _Reopen when:_ Cloudflare config or env names change.

## Gotchas

- `featureGrant.userId` has no foreign key to ops' `user` table because it holds Yui Cloud account
  ids; migration `0002_features.sql` omits it and a test guards the schema.
- `ACCESS_JWKS_JSON` is honoured only when `BETTER_AUTH_URL` is loopback `http`; production forbids
  it and the guard refuses it in `wrangler.jsonc`.
- A valid Access JWT for an email outside `OPERATOR_EMAILS` gets `403` and creates no session; a
  session whose email no longer matches the JWT or operator list is refused.
- `apps/ops/web/main.tsx` runs without React StrictMode so its effect does not open two sessions;
  `/people` and `/` are the only panel paths.
- Sign-out ends the Better Auth session first, then leaves Access; `OPS_API_SECRET` under 32
  characters counts as unset (one-time warning), unlinking People and falling through to Access.
- Trial dates validate real calendar dates from 1970 on; "add days" extends from a future date or
  today, never a past expiry. The `database_id` placeholder blocks deploy and `deploy-ops.yml` has
  not run live yet; its `deploy-ops` job has a hook to add `deploy-cloud` to `needs` once it exists.
