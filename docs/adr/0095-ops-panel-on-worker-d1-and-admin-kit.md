# ADR 0095 — The ops panel runs on its own Worker, D1 and admin kit

- **Status:** accepted (2026-12-30). Core Worker, migrations, shared contracts and the `features`
  add-on are implemented on `feat/ops-panel-core`; the `People` section and `/api/ops/*` routes,
  deploy pipeline and Convex `/ops/v1/*` routes land in follow-up PRs. Not deployed or verified
  live.
- **Date:** 2026-12-30
- **Relates to:** [ADR 0002](0002-clean-room-policy.md) (rule 5 — per-package approval for reuse
  from Kaipu), [ADR 0005](0005-kaipu-reuse-approval.md) (the reuse mechanism this decision
  extends), [ADR 0063](0063-apps-named-by-role-workers-named-yui.md) (Worker named `yui-ops`),
  [ADR 0077](0077-three-release-units-each-verified-for-itself.md) (amended here to add the `ops`
  release unit), [ADR 0093](0093-the-account-is-optional.md) (accounts are optional for the
  desktop app, so blocking affects Yui Cloud only).

## Context

Yui Cloud moves its accounts, plans and devices to Convex, and the operator needs one panel to
manage feature flags, plans, devices and blocked accounts. Kaipu Record already built that shape
in `niway-dev/kaipu-record`'s `apps/ops`: `niway-admin-kit` 1.2.0's `AdminPanel` behind Cloudflare
Access, its own Cloudflare Worker and D1 database for operator sessions and feature state, and an
HTTPS link to Convex protected by a shared secret. Kaipu gates sign-up with invitations; Yui's
sign-up stays open, so waitlist, early-access and invitation pieces do not apply.

## Decision

1. **A separate Worker and D1 for operators.** `apps/ops` is the Hono Worker `yui-ops` on
   `https://ops.askyui.app` (`workers_dev` and `preview_urls` off, static assets in `dist/client`
   served only after the guard). Its D1 database `yui-ops` stores only Better Auth operator
   records and sessions (`0001_better_auth.sql`) and `niway-admin-kit` 1.2.0 `features` add-on
   state and grants. Yui Cloud accounts, plans, devices and blocks never live in ops D1. Configuration comes from `.env` locally and Worker secrets in
   production; there is no `vars` block in `wrangler.jsonc`.
2. **Double guard.** Every request, including static assets, passes `verifyAccessJwt` (Cloudflare
   Access RS256 JWT: issuer, audience, required `exp`, non-blank `email`). The only exceptions are
   `GET /healthz` and the exact `GET /internal/flag-decisions` path with a valid bearer secret.
   `/api/auth/features/*` admin routes additionally require a Better Auth operator session whose
   email is in `OPERATOR_EMAILS` and equals the verified Access JWT email (`mode: "all"` in the
   kit's access policy). Operator sessions are created only by
   `POST /api/auth/cf-access/session` (8-hour cookie, race-safe `findOrCreateUser`, password,
   social, anonymous and sign-up routes disabled). `ACCESS_JWKS_JSON` is honoured only when
   `BETTER_AUTH_URL` is a loopback `http` origin, for local development.
3. **One flag registry, no waitlist or early access.** The only kit add-on is `features` with
   `cloud-sync` (`default: false`). The panel's `People` section is a host section rendered inside
   `<AdminPanel>` and talks to `/api/ops/*`; those routes appear in the follow-up PR. Sign-up is
   open: there is no `waitlist`, `early-access` or invitation route or table.
4. **Explicit approval to adapt Kaipu's `apps/ops` pattern (ADR 0002 rule 5, ADR 0005).** The
   owner approves adapting the `apps/ops` pattern from `niway-dev/kaipu-record`
   (`kaipu-record-monorepo`), which is the owner's own copyright, into Yui's `apps/ops`: Cloudflare
   Access verification, Better Auth `cf-access` session plugin, `features` add-on wiring, D1
   migrations, flag-decision endpoint, HTTP user-directory client and the Cloudflare Worker
   structure. Invitations, waitlist, early access and Kaipu product naming are excluded. The
   provenance ledger records the row; because the source is the owner's own code, no third-party
   notice obligation applies (ADR 0086).
5. **HTTPS link to Yui Cloud with `OPS_API_SECRET`.** Ops calls Convex with
   `Authorization: Bearer <OPS_API_SECRET>` (32+ characters, constant-time SHA-256 comparison) to
   the bare `https` origin in `YUI_CLOUD_URL` (loopback `http` allowed for local development),
   with a 5-second timeout, `redirect: "manual"`, strict Zod response validation from
   `@invisible-assistant/domain/schemas`, and no secret or PII in logs. Convex calls ops at
   `GET {OPS_URL}/internal/flag-decisions` with the same bearer secret. Either side without a
   32-character secret treats the link as unconfigured: ops hides user search and offers no
   picker, and `/ops/v1/*` does not exist.
6. **Shared contracts live in `@invisible-assistant/domain/schemas`.** `ops.ts` exports the flag
   decision shapes, directory user, plan/device/person summaries and detail, list/detail
   envelopes, block/revoke results and `opsPlanSetInputSchema`; both ops and Yui Cloud validate
   against them.

### `/ops/v1/*` contract (Convex, `POST`, JSON)

All routes require the bearer secret; wrong or missing secret is `401`, unset/short secret is
`404`, and malformed input is `400`. Responses carry `Cache-Control: no-store`.

| Route                       | Request                                                         | Response                                  |
| --------------------------- | --------------------------------------------------------------- | ----------------------------------------- |
| `/ops/v1/users.findByEmail` | `{ email }`                                                     | `{ user: { id, email, name } \| null }`   |
| `/ops/v1/users.findByIds`   | `{ ids }` (batched at 100)                                      | `{ users: [{ id, email, name }] }`        |
| `/ops/v1/users.search`      | `{ query }` (2+ characters, at most 10 matches, 3.5 s deadline) | `{ users: [{ id, email, name }] }`        |
| `/ops/v1/people.list`       | `{ cursor?, query? }`                                           | `{ people: PersonSummary[], nextCursor }` |
| `/ops/v1/people.get`        | `{ id }`                                                        | `{ person: PersonDetail \| null }`        |
| `/ops/v1/people.block`      | `{ id, actorEmail }`                                            | `{ found }`                               |
| `/ops/v1/people.unblock`    | `{ id, actorEmail }`                                            | `{ found }`                               |
| `/ops/v1/plans.set`         | `{ userId, kind, status, trialEndsAt, actorEmail }`             | `{ found, plan: PlanSummary \| null }`    |
| `/ops/v1/plans.clear`       | `{ userId, actorEmail }`                                        | `{ found, plan: null }`                   |
| `/ops/v1/devices.revoke`    | `{ userId, deviceId, actorEmail }`                              | `{ found, alreadyRevoked }`               |

`PersonSummary` is `{ id, email, name, createdAt, blocked, plan, activeDeviceCount }`,
`PersonDetail` adds `devices` (`deviceId`, `name`, `osVersion`, `appVersion`, `lastCheckAt`,
`revokedAt`, `createdAt`), and `PlanSummary` is `{ kind, status, trialEndsAt, updatedAt }` with
`kind` from `license | cloud` and `status` from `trial | active | canceled`.

### `/internal/flag-decisions` contract (ops, `GET` only)

- `GET /internal/flag-decisions?userId=<id>` with `Authorization: Bearer <OPS_API_SECRET>` returns
  `200` and a JSON object mapping registry keys to `"on"` or `"off"`. A global `on`/`off` state
  wins over a targeted `granted` row; undecided keys and keys no longer in the registry are
  omitted. `userId` may be absent for a signed-out caller (global decisions only).
- `401` `{ error: "unauthorized" }` with `WWW-Authenticate: Bearer` for a missing or wrong secret,
  including a signed-in operator without the secret. `503` `{ error: "unavailable" }` if D1 fails;
  the user id is never logged. Every answer sets `Cache-Control: no-store`.
- Only the raw `GET` method and exact pathname skip the Access guard; any other method or path
  (including `HEAD`, trailing slash, encoded path or different case) falls through to it. When
  `OPS_API_SECRET` is unset or shorter than 32 characters the route also falls through to the
  Access guard.

## Alternatives rejected

- **Put ops state in the main API or Convex.** It couples the operator panel to the product API,
  spreads personal data, and makes a panel outage a product outage. Ops keeps its own Worker and
  D1 for auth and flags; Convex owns product accounts, plans and devices.
- **Copy Kaipu's invitations, waitlist and early access.** Yui's sign-up is open and those add-ons
  add tables and guards the product does not need.
- **A service binding or Access service token for the Convex link.** A shared 32+ character
  secret over HTTPS works in both directions, needs no extra credential to rotate and keeps ops
  able to be reached while Convex is down.
- **A `vars` block in `wrangler.jsonc`.** It drifts from the single source of truth; Yui keeps
  configuration in `.env` locally and Worker secrets in production (per the root `CLAUDE.md`
  rule).

## Consequences

- `apps/ops` is a fourth release unit (`ops`, tag `ops-v*`) verified by its own `verify:ops` scope,
  amending ADR 0077 without rewriting it; release-please and deploy wiring follow in the release
  PR.
- The `featureGrant.userId` column deliberately has no foreign key to ops' `user` table because
  it stores Yui Cloud account ids; migration `0002_features.sql` encodes this and a test guards it.
- Operators must be in `OPERATOR_EMAILS`; a valid Access JWT for anyone else gets `403` from the
  panel and no session is created.
- The panel works while the Convex link is unconfigured: flags still work, user search is hidden,
  and account actions report "not linked".

## Non-goals

- Waitlist, early-access or invitation flows.
- Storing Yui Cloud accounts, plans, devices or blocks in ops D1.
- Replacing the desktop app's optional account model (ADR 0093).

## What would reopen this

- The ops panel moves off Cloudflare Workers, or its state must share transactions with Convex.
- A second operator surface needs the same proofs or the link no longer fits one shared secret
  (for example scoped service credentials or mTLS).
- Sign-up closes or an operator needs a waitlist/early-access flow that the kit's add-ons would
  provide.
