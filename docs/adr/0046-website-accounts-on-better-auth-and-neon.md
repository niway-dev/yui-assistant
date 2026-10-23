# ADR 0046 — Website accounts on better-auth and Neon

- **Status:** accepted; implemented (`feat/account-backend`).
  Billing is **not** implemented — see Non-goals. Superseded in part (proposed, not built) by
  [ADR-0052](0052-polar-billing-behind-a-port.md) (Polar, not Paddle),
  [ADR-0053](0053-launch-pricing-and-question-allowance.md) (plan prices and trial) and
  [ADR-0054](0054-an-account-for-every-mode.md) (sign-in methods). Amended by
  [ADR-0056](0056-sign-in-email-through-resend-on-the-shared-niway-sender.md): a real email
  sender (Resend) replaces the console-only magic link. Superseded in part by
  [ADR-0058](0058-email-and-password-sign-in-is-off.md): email+password is off. Amended
  2026-10-19 (`feature/google-sign-in-hardening`): GitHub joins the env-gated providers, OAuth
  tokens are encrypted, and the base URL is passed explicitly — see the last Amendment.
- **Date:** 2026-10-16
- **Builds on:** ADR-0029 (`apps/web-hono` is the web product's home, `apps/server-hono` its
  API). **Business context:** `apps/documentation/src/content/docs/business/monetization-and-peru-payments.mdx`
  (BYOK/License first, managed "Yui Cloud" after login; credits remain a hypothesis).

## Context

Yui's website needs accounts before it can sell anything. The account screens designed in
Claude Design ask for:

- Sign up / sign in with **Continue with Apple**, **Continue with Google**, or an **email magic
  link** ("No password", valid 15 minutes). Site sessions last 30 days.
- A plan per user: **License** ($8/mo, your own models or keys) or **Yui Cloud** ($24/mo,
  models included), billed yearly, with a 14-day trial that starts on the **first Mac
  activation** and no card until it ends.
- A dashboard listing the user's **Macs**: two included seats, each Mac's last check, and an
  offline grace of 14 days between checks.

The repository already had the pieces: `apps/server-hono` (Hono + oRPC on Workers),
`packages/infra-auth` (better-auth with email+password), `packages/infra-db` (Drizzle on Neon's
HTTP driver), and the template's DDD/hexagonal layering (`domain <- application <- infra-*`).

## Decision

| Decision                                                                                                                                                                         | Why                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Accounts stay on **better-auth** in `apps/server-hono`; add the `magicLink` plugin (15-minute expiry) and Google/Apple `socialProviders`                                         | Already wired to the DB and the web proxy; both features are first-party better-auth plugins/providers                    |
| Social providers are enabled **only when their env vars exist** (`GOOGLE_CLIENT_ID/SECRET`, `APPLE_CLIENT_ID/SECRET`, optional `APPLE_APP_BUNDLE_IDENTIFIER`)                    | The Worker must boot in dev and CI without OAuth credentials; no invented placeholder values                              |
| Magic-link delivery is a **port** (`SendMagicLink` in `packages/infra-auth`); the only adapter today is `devConsoleMagicLinkSender`, which prints the link to the server console | No email provider is chosen yet; a real sender (e.g. Resend) replaces one line in `apps/server-hono/src/lib/auth.ts`      |
| Sessions expire after **30 days** (`expiresIn`), refreshed at most daily (`updateAge`)                                                                                           | Matches the design's "sessions on the site expire after 30 days"                                                          |
| Email+password stays enabled                                                                                                                                                     | The template's existing auth/todos routes and integration tests use it; removing it is not needed for the account screens |
| Two new tables, prefixed like the rest (`monorepo_template_account_plan`, `monorepo_template_device`)                                                                            | One plan row per user (`kind`, `status`, nullable `trialEndsAt`); one row per Mac with `revokedAt` for sign-out           |
| `trialEndsAt` is **null until the first Mac activation**                                                                                                                         | The trial "starts on first activation", not at sign-up                                                                    |
| Plan and device rules live in `packages/domain` (`/accounts`, `/constants`); use cases in `packages/application`; Drizzle repositories in `packages/infra-db`                    | Follows the repo's dependency rule; rules are unit-testable without a database                                            |
| The oRPC contract returns payloads **without** the todo `{ data, error }` envelope; failures are oRPC errors (401, 404)                                                          | The UI is coded against the exact shapes below; the envelope adds nothing over typed errors                               |
| Runtime uses the pooled `DATABASE_URL`; `drizzle-kit` uses `DATABASE_URL_DIRECT` (falls back to `DATABASE_URL`)                                                                  | Neon's pooler is for short app queries; schema changes need a direct session                                              |

### Contract (`apps/server-hono/src/contract/account.contract.ts`)

```ts
account.get()               // GET  /api/v1/account
  → { user: { id; email; name: string | null },
      plan: { kind: "license" | "cloud"; status: "trial" | "active" | "canceled";
              trialEndsAt: string | null; priceMonthlyUsd: number } | null,
      seats: { used: number; included: number } }
account.selectPlan({ kind }) // PUT  /api/v1/account/plan          → plan (creates or switches)
account.cancelPlan()         // POST /api/v1/account/plan/cancel   → plan with status "canceled"; 404 if none
devices.list()               // GET  /api/v1/devices
  → Array<{ id; name; osVersion; appVersion; lastCheckAt: string;
            status: "active" | "offline" | "expired"; graceDaysLeft: number | null }>
devices.revoke({ id })       // POST /api/v1/devices/{id}/revoke   → { ok: true }; 404 if not the user's
```

### Rules

- **Device status** from the last check: `active` within 24 hours; `offline` after 24 hours and
  up to 14 days, with `graceDaysLeft = 14 − whole days since the last check`; `expired` after 14
  days. `graceDaysLeft` is null unless offline.
- **Seats used** = Macs not revoked (expired Macs still hold a seat until signed out). Included
  seats = 2, a domain constant.
- **Selecting a plan** creates it as `trial` with no end date, or switches `kind` keeping the
  trial end date. Selecting after canceling returns to `trial` if the trial has not started or
  not ended, otherwise `active`. Without billing, `active` is not backed by a payment.

## Alternatives rejected

- **A hosted identity provider (Clerk, Auth0, Cognito).** Adds a vendor, a second user store and
  per-MAU pricing for features better-auth already provides on the database we own.
- **Cloudflare D1 instead of Neon.** The template's Drizzle schema, repositories and tests already
  target Postgres on Neon; switching stores is unrelated to shipping accounts.
- **Starting the trial at sign-up.** Contradicts the design ("starts on first activation") and
  would burn trial days for people who never install the app.
- **Returning the todo `{ data, error }` envelope.** Inconsistent with how the UI consumes typed
  oRPC errors and doubles the null checks for no gain.
- **Postgres enums for `kind`/`status`.** `text` columns with a Drizzle enum type give the same
  type safety without enum migrations when a status is added.
- **Removing email+password now.** Breaks the template's routes and tests for no user-visible
  gain; can be turned off later in one line.

## Consequences

- `bun run db:push` (repo root) creates the two tables. It loads `apps/server-hono/.env` through
  `dotenvx`, now a root devDependency (the scripts already called it but it was not installed).
- Until an email sender exists, **the magic link is only printed to the Worker's console**. Anyone
  who can read those logs can sign in as the user. This must change before deployment.
- The dashboard can only show Macs created by the dev seed script
  (`bun run --cwd apps/server-hono seed:dev-account -- <email>`); nothing in the Mac app
  activates a device yet.
- Plan prices are constants in `packages/domain`; there is no checkout, so `status` changes only
  through this API.

## Non-goals

- **Billing / Paddle** as merchant of record: checkout, invoices, payment methods, the Billing
  tab, charging at trial end, and the "next charge date".
- **Cloud usage metering** (hours used on Yui Cloud).
- **The Mac activation flow**: the desktop app registering a device, periodic checks updating
  `lastCheckAt`, starting the trial, enforcing seats and the offline grace in the app.
- **Managed AI** ("Yui Cloud" models) itself.
- Buying extra seats ($4/mo) — the price is a constant; nothing sells it.
- A production email provider and production OAuth credentials.

## Reopen condition

Reopen when billing is added (Paddle's subscription state should become the source of truth for
`status`), when the Mac activation API is designed (device identity, check cadence and seat
enforcement may change the `device` table), or if better-auth cannot support a required sign-in
method on Cloudflare Workers.

## Amendment (2026-10-18)

Three proposed ADRs replace parts of this decision; none is implemented, so the code still does
what this ADR describes.

- **Merchant of record:** Polar, not Paddle (ADR-0052). Billing's source of truth will be Polar's
  webhooks, applied by the Yui Gateway.
- **Plans:** the License USD 8/month and Cloud USD 24/month constants, and the 14-day trial from the
  first Mac activation, are replaced by one Cloud plan at USD 15/month or USD 144/year and a
  30-question trial (ADR-0053). The constants stay in `packages/domain` until billing is built.
- **Sign-in methods for Yui:** Google, GitHub and a 6-digit email code; no magic link (ADR-0054).

## Amendment (2026-10-19)

A real email sender now exists: sign-in links go out through Resend on the shared Niway sender, and
a deployed host with no key refuses to send instead of logging the link
([ADR-0056](0056-sign-in-email-through-resend-on-the-shared-niway-sender.md)). This closes the
"console only" consequence above; `devConsoleMagicLinkSender` now runs only on local hosts. The
decision text above is unchanged. A real email has not been sent yet.

## Amendment (2026-10-19): email+password is off

The decision row "Email+password stays enabled" is superseded by
[ADR-0058](0058-email-and-password-sign-in-is-off.md). With Google sign-in, an open, unverified
sign-up endpoint lets someone pre-register another person's address and keep a password into that
account once its owner signs in with Google. Email+password is now off, can be turned on only for
local integration tests, and the template's `/auth/login` and `/auth/signup` pages are deleted. The
decision text above is unchanged.

## Amendment (2026-10-19): Google hardening, GitHub, legal pages

The provider rule above ("enabled only when their env vars exist") is unchanged and now also covers
GitHub. What changed in the code (`feature/google-sign-in-hardening`; not deployed, no real OAuth
client exists yet):

- **GitHub** is a fourth social provider (`GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`), as
  [ADR-0054](0054-an-account-for-every-mode.md) §3 names it, with a button on `/login`.
- **Google** asks for an account choice on every sign-in (`prompt: "select_account"`) and refuses
  sign-in with a client-supplied id token (`disableIdTokenSignIn`); only the redirect flow exists.
- **OAuth access and refresh tokens are encrypted** before storage (`account.encryptOAuthTokens`);
  better-auth stores the `id_token` as received.
- **`baseURL` is passed from `BETTER_AUTH_URL`** in `apps/server-hono/src/lib/auth.ts`. It already
  worked implicitly, because `nodejs_compat_populate_process_env` lets better-auth read
  `process.env.BETTER_AUTH_URL`; passing it removes the dependency on that flag.
- **Unique index on `account (provider_id, account_id)`**, so one provider identity cannot be linked
  twice by two parallel callbacks. Applied with `bun run db:push`, like every schema change here.
- **Linking keeps better-auth 1.7's defaults**; why no extra guard is needed is in
  [ADR-0058](0058-email-and-password-sign-in-is-off.md)'s "linking needs no extra guard" amendment.
- **`/terms` and `/privacy`** now exist on `apps/web-hono`, linked from `/login` and the landing
  footer. They are drafts until the owner confirms the operator, location, contact address and
  governing law.

The decision text above is unchanged.

## Amendment (2026-10-22): tables are prefixed `yui_`

Every table is now named `yui_<name>` (`yui_user`, `yui_session`, `yui_account`,
`yui_verification`, `yui_account_plan`, `yui_device`, ...), after the `yui-api` app that owns the
database. The `monorepo_template_` prefix in the decision above came from the template. The
production database had no tables yet when this changed: its first `db:push` had not run, so
Google sign-in failed on the missing `monorepo_template_verification` table. Development
databases keep their old `monorepo_template_*` tables as orphans; `drizzle.config.ts` filters
on the new prefix, so `db:push` neither reads nor drops them.
