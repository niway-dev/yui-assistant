---
title: Ops panel
description: The operator-only Yui Ops Worker, its D1 state, Access-guarded admin panel, people management and HTTPS link to Yui Cloud.
lastVerified: 2026-12-30
paths:
  - apps/ops/src
  - apps/ops/src/ops-api.ts
  - apps/ops/web
  - apps/ops/web/people-section.tsx
  - apps/ops/web/person-drawer.tsx
  - apps/ops/migrations
  - apps/ops/wrangler.jsonc
  - packages/domain/src/schemas/ops.ts
  - docs/provenance-ledger.md
---

## What it does

Yui Ops is the operator-only panel at `https://ops.askyui.app` for feature flags, plans, devices
and blocked Yui Cloud accounts. Operators enter through Cloudflare Access, hold a Better Auth
session in ops' own D1 database, and use the `niway-admin-kit` `AdminPanel` with its `features`
add-on and host-rendered People section; Yui Cloud records live in Convex, never in ops D1.

## How it works

1. Every request, including static assets, passes the Cloudflare Access JWT guard. Only
   `GET /healthz` and the exact `GET /internal/flag-decisions` path with a valid bearer secret skip
   it.
2. On load the SPA calls `POST /api/auth/cf-access/session`. The plugin verifies the Access JWT,
   requires the email in `OPERATOR_EMAILS`, and creates or reuses the operator plus an 8-hour
   session cookie through race-safe `findOrCreateUser`; password, social, anonymous and sign-up
   routes are disabled.
3. `/api/auth/features/*` and `/api/ops/*` require a Better Auth operator session whose email is in
   `OPERATOR_EMAILS` and equals the verified Access JWT email (`mode: "all"`); `/api/ops/*` writes
   also require an `Origin` matching the request origin or `BETTER_AUTH_URL`.
4. The only kit add-on is `features` with one registry key, `cloud-sync` (default `false`). Grants
   target Yui Cloud account ids looked up over the HTTPS link.
5. Convex calls `GET /internal/flag-decisions?userId=…` with `OPS_API_SECRET`; ops answers
   `on`/`off` per registry key. A global `on`/`off` wins over a targeted `granted` row; undecided or
   unregistered keys are omitted, and `userId` may be absent for a signed-out caller.
6. Ops calls Convex `/ops/v1/*` with the same secret: user lookups (`users.findByEmail`,
   `users.findByIds`, `users.search`) and people actions (`people.list`, `people.get`,
   `people.block`, `people.unblock`, `plans.set`, `plans.clear`, `devices.revoke`), forwarding the
   normalized `actorEmail` on every write. When either side lacks a 32+ character secret the link
   is unconfigured: search is hidden, lookups return nothing, `/api/ops/*` answers `503`
   `api_not_linked`, and the internal route falls through to the Access guard.
7. The People section at `/people` lists and searches accounts, opens a drawer for plan, block and
   device actions, and confirms destructive actions in a `ConfirmDialog`.

## Contracts

- Shared shapes live in `@invisible-assistant/domain/schemas` (`packages/domain/src/schemas/ops.ts`);
  ops and Yui Cloud validate against them. A plan is `{ kind, status, trialEndsAt, updatedAt }`
  with `kind` `license` or `cloud` and `status` `trial`, `active` or `canceled`.
- `GET /internal/flag-decisions` skips Access only for the raw `GET` method and exact pathname; any
  other method or path (including `HEAD`, trailing slash, encoded path or different case) falls
  through to Access. Missing or wrong bearer secret is `401` (`WWW-Authenticate: Bearer`); D1
  failure is `503`; every answer sets `Cache-Control: no-store`; `userId` is never logged.
- Panel routes: `GET /api/ops/people?query&cursor`, `GET /api/ops/people/:id`,
  `POST /api/ops/people/{block,unblock,plan,plan/clear,devices/revoke}`. Validation failures are
  `400 invalid_request`, missing people `404 not_found`, Yui Cloud failures `502 api_failed` with
  route and status only, and an unconfigured link `503 api_not_linked`.
- Yui Cloud `/ops/v1/*` routes are `POST` JSON, require the bearer secret, and are reached at the
  bare `https` origin in `YUI_CLOUD_URL` (loopback `http` allowed locally) with a 5-second timeout
  and `redirect: "manual"`. `users.findByIds` is batched at 100; `users.search` needs 2+ characters,
  returns at most 10 matches and has a 3.5 s deadline.

## Decisions

- **Own Worker `yui-ops`, custom domain `ops.askyui.app`, and own D1 `yui-ops`.** D1 stores only
  Better Auth operator records and `niway-admin-kit` `features` state and grants; `workers_dev` and
  `preview_urls` are off, and static assets are served only after the guard. Why: ops state stays
  separate from product data and a panel outage is not a product outage. _Rejected:_ putting ops
  state in the main API or Convex. _Reopen when:_ the panel moves off Cloudflare Workers or its
  state must share transactions with Convex.
- **Double guard: Access on every request, then an operator session with the same email.** Why: a
  valid Access JWT only proves identity to the Access application; the session binds it to an
  operator and the same email. Sessions are created only by `POST /api/auth/cf-access/session`.
  _Rejected:_ trusting the Access JWT alone or trusting the session email without re-checking the
  JWT. _Reopen when:_ another identity provider replaces Cloudflare Access or operator roles move
  into the kit.
- **Product records and their mutations stay in Yui Cloud; ops is a guarded proxy with an audit
  actor.** Why: Convex owns accounts, plans and devices; ops only authenticates the operator and
  forwards the normalized `actorEmail` with shared-schema-validated bodies. _Rejected:_ storing or
  mutating Yui Cloud accounts, plans and devices in ops D1. _Reopen when:_ ops needs transactions
  spanning product records and ops state.
- **One flag registry, no waitlist or early access.** The `features` add-on has only `cloud-sync`
  (`default: false`); there is no waitlist, early-access or invitation route or table because Yui's
  sign-up is open. _Rejected:_ copying Kaipu's invitations, waitlist and early-access add-ons.
  _Reopen when:_ sign-up closes or an operator needs a waitlist or early-access flow.
- **Kaipu `apps/ops` pattern adapted under explicit per-package approval.** ADR 0002 rule 5 and
  ADR 0005 approve adapting the owner's own `niway-dev/kaipu-record` `apps/ops` pattern (Access
  verification, `cf-access` session plugin, `features` wiring, D1 migrations, flag-decisions
  endpoint, user-directory client, Worker layout); the provenance ledger records it and no
  third-party notice applies (ADR 0086). Invitations, waitlist, early access and Kaipu naming are
  excluded. _Rejected:_ clean-room reimplementation or copying those excluded pieces. _Reopen
  when:_ another Kaipu subsystem is reused (new approval) or the source stops being the owner's.
- **Ops-to-Convex link is HTTPS with one shared `OPS_API_SECRET`.** The 32+ character secret is
  compared in constant time (both sides SHA-256 hashed); responses are validated with Zod and no
  secret or PII reaches logs. _Rejected:_ a service binding or an Access service token. _Reopen
  when:_ a second operator surface needs the same proofs or the link no longer fits one shared
  secret (for example scoped service credentials or mTLS).
- **Configuration comes from `.env` locally and Worker secrets in production; no `vars` block in
  `wrangler.jsonc`.** Why: a `vars` block drifts from the single source of truth. _Rejected:_ a
  `vars` block. _Reopen when:_ wrangler configuration stops auto-loading `.env`.

## Gotchas

- `featureGrant.userId` has no foreign key to ops' `user` table because it holds Yui Cloud account
  ids; migration `0002_features.sql` omits it and a test guards the schema.
- `ACCESS_JWKS_JSON` is honoured only when `BETTER_AUTH_URL` is a loopback `http` origin.
- A valid Access JWT for an email outside `OPERATOR_EMAILS` gets `403` from the panel and creates no
  session; a session whose email no longer matches the JWT or operator list is refused.
- `apps/ops/web/main.tsx` runs without React StrictMode so its effect does not open two sessions on
  load; `/people` and `/` are the only panel paths.
- Sign-out ends the Better Auth session first, then leaves Access; `OPS_API_SECRET` shorter than
  32 characters counts as unset (with a one-time warning), unlinking the People section and
  falling through to Access on `/internal/flag-decisions`.
- Trial dates validate real calendar dates from 1970 on; "add days" extends from a future date or
  today, never a past expiry. The `database_id` in `wrangler.jsonc` is a placeholder until set.
