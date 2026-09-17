# Infisical + varlock migration — design

Date: 2026-09-16
Status: approved in conversation, pending spec review
Branch: `feat/infisical-varlock-migration`

## Goal

One source of truth for secrets (Infisical cloud project `invisible-assistant`), one
committed schema per app (`.env.schema` via varlock), and the same flow on a laptop, a
fresh laptop, GitHub Actions, and Cloudflare Workers. The repo never contains secret
values — only the schema and the "secret zero" (a machine-identity credential in
`.env.local`, or nothing in CI thanks to OIDC).

This is an explicit experiment: every repo change must be revertible with git, and
GitHub Secrets are kept intact until each workflow has a verified green run on the new
path. We also document every step as reusable learning (see "Documentation of
learning" below).

## Current state (what exists today)

- `apps/server-hono`: local `.env` (`DATABASE_URL`, `CORS_ORIGIN`, `BETTER_AUTH_SECRET`)
  validated by zod schemas in `packages/infra-env`; `deploy-production.yml` reads
  GitHub Secrets and deploys with wrangler.
- `apps/web-hono`: only `VITE_SERVER_URL` (non-sensitive), validated via `infra-env`.
- `apps/desktop`: no runtime env of its own (the Gemini API key is user-entered and
  stored via safeStorage — out of scope, unchanged). Local `.env.signing` +
  `release-desktop.yml` hold signing/notarization (CSC, Apple API) and publishing
  (R2, Cloudflare) secrets.
- `pr-integration.yml`: `TEST_DATABASE_URL` from GitHub Secrets.
- `packages/infra-env`: zod env schemas, consumed by exactly three one-line
  `schema.parse(...)` call sites.

## Decisions

1. **Scope: the whole monorepo** — Hono apps, desktop release pipeline, and all CI
   workflows. Rationale: the desktop release pipeline (OIDC + signing secrets) is the
   hard case worth learning; rollback is cheap.
2. **varlock replaces `packages/infra-env`** as the env declaration/validation layer.
   `infra-env` is NOT deleted yet: it is marked deprecated (comment in its index +
   package description) and kept until the migration is proven.
3. **varlock at full capacity**: typed schemas (`@type=...`), `@sensitive` redaction,
   `@generateTsTypes`, `varlock scan` pre-commit, `varlock-wrangler` for Workers,
   root schema + per-app `@import`.
4. **OIDC for CI, Universal Auth for laptops.** No Secret Sync bridge (5c in the
   adoption guide) — workflows are changed directly; revert is a `git revert`.
5. **`CLOUDFLARE_API_TOKEN` also moves to Infisical** (path `/deploy`), so GitHub
   Secrets end up empty. Where a job needs values before/without varlock, the
   Infisical Secrets Action (OIDC) fetches them.
6. **Non-sensitive config stays in the repo** (`CORS_ORIGIN`, `VITE_SERVER_URL`) in
   committed schema / `.env.production` files, not in Infisical.

## Infisical layout

Project: `invisible-assistant` (cloud, already created). Environments: `dev`,
`staging`, `prod`.

| Secret path        | Secrets                                                                                                                                                              | dev             | staging | prod                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ------- | ----------------------------------------- |
| `/server`          | `DATABASE_URL`, `BETTER_AUTH_SECRET`                                                                                                                                 | ✅ local values | —       | ✅ values from current GitHub Environment |
| `/deploy`          | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `DATABASE_URL_DIRECT`                                                                                               | —               | —       | ✅                                        |
| `/desktop-release` | `CSC_LINK` (base64 of .p12), `CSC_KEY_PASSWORD`, `APPLE_API_KEY` (base64 of .p8), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | —               | —       | ✅                                        |
| `/ci`              | `TEST_DATABASE_URL`                                                                                                                                                  | —               | ✅      | —                                         |

Machine identities:

- `local-dev` — Universal Auth, read-only on `dev`. client_id/client_secret stored in
  Bitwarden; on each machine they live only in the gitignored `.env.local`.
- `github-actions` — OIDC (already created by the user). Issuer/discovery
  `https://token.actions.githubusercontent.com`, audience
  `https://github.com/csdev19`, subject restricted to
  `repo:csdev19/invisible-assistant:*` (tighten further per-workflow if practical).
  Read-only on `staging` + `prod`.

Inputs needed from the user during execution: the project's **Project ID** and the
OIDC identity's **Identity ID**.

## Environment map

| APP_ENV (varlock) | Infisical env | Used by                                        |
| ----------------- | ------------- | ---------------------------------------------- |
| `development`     | `dev`         | laptops                                        |
| `preview`         | `staging`     | `pr-integration.yml` (`TEST_DATABASE_URL`)     |
| `production`      | `prod`        | `deploy-production.yml`, `release-desktop.yml` |

## varlock schema structure

```
.env.schema                      # root, committed
apps/server-hono/.env.schema     # @import root; secretPath=/server (+/deploy for CI deploy vars)
apps/web-hono/.env.schema        # @import root; VITE_SERVER_URL only, no Infisical
apps/desktop/.env.schema         # @import root; /desktop-release, all @sensitive; replaces .env.signing
```

Root schema responsibilities: declare the plugin, two `@initInfisical` instances
(guide's multi-environment option A) — `id=dev` via Universal Auth
(`$INFISICAL_CLIENT_ID` / `$INFISICAL_CLIENT_SECRET`, the client secret `@internal`)
and `id=prod` via OIDC (`identityId=...`) — plus `APP_ENV`,
`@currentEnv=$APP_ENV`, `@defaultSensitive=false`, `cacheTtl`. Secrets resolve with
`forEnv(production, infisical(prod), infisical(dev))` (and the staging case for
`/ci`). App schemas declare their own variables, `@generateTsTypes` into a local
`env.d.ts` added to that app's tsconfig include.

Supporting choices:

- `varlock` and `@varlock/*` pinned in the root bun catalog, following the repo
  convention for pinned deps.
- `varlock scan` wired as a pre-commit hook (use whichever hook runner the repo has;
  add lefthook if none).
- `.vscode/extensions.json` recommends the `@env-spec` extension.
- Global varlock binary documented as a setup step (brew tap), not assumed.

## Per-app code changes

### apps/server-hono

- `src/env.ts` re-exports `ENV` from `varlock/env`; the `CORS_ORIGIN` comma-split
  (today a zod transform) becomes a one-line split at that call site.
- Add `@varlock/cloudflare-integration`. Scripts: `"dev": "varlock run -- wrangler dev"`,
  `"deploy": "varlock-wrangler deploy"`. Confirm `nodejs_compat` in `wrangler.jsonc`.
- Delete `.dev.vars*` if present; delete `.env` once its values are in Infisical
  (`.env.example` replaced by the schema itself).
- Known sharp edge (from the guide): `varlock-wrangler deploy` replaces ALL worker
  vars and secrets with the schema's; KV/D1/R2 bindings untouched.

### apps/web-hono

- `vite.config.ts`: `varlockCloudflareVitePlugin()` wraps the Cloudflare plugin
  (same options passed through). Scripts per the guide's §7.
- Only `VITE_SERVER_URL`; non-sensitive, resolved from committed files, no Infisical.

### apps/desktop

- Runtime untouched (Gemini key stays in safeStorage).
- The signed-build script becomes `varlock run -- electron-builder ...`;
  `.env.signing` and `.env.signing.example` retire, replaced by
  `apps/desktop/.env.schema` (all `@sensitive`) resolving from `/desktop-release`.
  The `.p12`/`.p8` travel as base64 (what CI already expects); local builds decode
  them to temp files the same way CI does today.

### packages/infra-env

- Deprecation comment in `src/index.ts` and in `package.json` description:
  "DEPRECATED: replaced by varlock .env.schema files; kept until the migration is
  proven." No consumers remain after the migration.

## CI workflows

- **deploy-production.yml**: add `permissions: id-token: write`; first step
  `bunx varlock load` (fail fast); deploy via `varlock-wrangler deploy` with
  `APP_ENV=production`. All `${{ secrets.* }}` references removed.
- **release-desktop.yml**: `id-token: write`; steps exporting CSC/Apple/R2 from
  GitHub Secrets switch to `varlock run -- <command>`; base64→file decode steps stay
  but read from the resolved env.
- **pr-integration.yml**: `TEST_DATABASE_URL` from `staging`. If the job does not
  naturally run varlock, use the Infisical Secrets Action with `method: oidc`.
- **Cleanup (last, gated)**: empty the GitHub Environments/Secrets only after one
  verified green run of each migrated workflow.

## Rollback

Every repo change reverts with git. GitHub Secrets remain in place until the final
cleanup step, so at any intermediate point both the old and new paths work. If the
experiment fails outright: revert the branch, secrets in Infisical are harmless
duplicates.

## Documentation of learning

- New running log `docs/infisical-varlock-migration.md`: each phase ends with an
  entry (what was done, exact commands, surprises, dead ends).
- New ADR in `docs/adr/`: the Infisical + varlock decision — context, alternatives
  rejected (dotenvx, GitHub Secrets as source of truth, Secret Sync bridge),
  consequences, and the condition that would reopen it.
- At the end: a distilled, product-agnostic write-up drafted for the
  `general-knowledge` hub (delivered as a proposal; the user moves it to the hub).

## Non-goals

- No self-hosted Infisical.
- No change to the desktop app's user-facing credential flow (safeStorage).
- No staging deployment infrastructure — `staging` holds only `/ci` secrets for now.
- No secret paths/tags beyond the four listed; no per-app Infisical projects.
- No immediate deletion of `packages/infra-env` or GitHub Secrets (both are gated
  cleanup steps).

## Success criteria

1. `varlock load` green on a laptop with only `.env.local` (secret zero) present.
2. `varlock run -- <dev command>` works for server-hono and web-hono locally.
3. One green run each of deploy-production, release-desktop, and pr-integration on
   the new path, with no `${{ secrets.* }}` reads (except during the gated
   transition).
4. Fresh-machine procedure documented and reduced to: clone, install varlock, create
   `.env.local` from Bitwarden, `varlock load`.
5. Migration log + ADR + hub draft written.
