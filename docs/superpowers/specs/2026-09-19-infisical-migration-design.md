# Infisical migration — design

Date: 2026-09-19 (supersedes the 2026-09-16 Infisical + varlock design; this
file's git history holds that version)
Status: approved in conversation
Branch: `feat/infisical-migration`

## Goal

One authoritative store for secret values (Infisical cloud project
`invisible-assistant`), the existing zod schemas (`packages/infra-env`) kept as
the runtime validation layer, and the same flow on a laptop, a fresh laptop,
GitHub Actions, and Cloudflare Workers. The repo commits names, contracts, and
non-sensitive metadata — never credential values.

This follows the general-knowledge hub's
[Infisical playbook](https://github.com/csdev19/general-knowledge/blob/main/infra/infisical-secrets.md)
and its companions (environment inventory contract, tool doctor pattern). The
earlier varlock direction was evaluated and set aside — reasons recorded in the
hub's [varlock evaluation](https://github.com/csdev19/general-knowledge/blob/main/infra/varlock-evaluation.md)
(this repo has a working zod layer, the two Cloudflare Worker shapes need two
different varlock integrations, and the DSL's docs lag its releases). Still an
explicit experiment: every repo change is revertible with git, and GitHub
Secrets stay intact until each workflow has a verified green run on the new
path.

## Current state

- `apps/server-hono`: local `.env` (`DATABASE_URL`, `CORS_ORIGIN`,
  `BETTER_AUTH_SECRET`), validated by `packages/infra-env` zod schemas;
  `deploy-production.yml` reads GitHub Secrets and deploys with
  wrangler-action. `test:integration` loads `.env.test` via dotenvx. Root
  `db:*` scripts load `apps/server-hono/.env` via dotenvx.
- `apps/web-hono`: only `VITE_SERVER_URL` (non-sensitive), zod-validated.
- `apps/desktop`: no runtime env (user's Gemini key lives in safeStorage —
  out of scope). Local `.env.signing` + `release-desktop.yml` hold
  signing/notarization (CSC, Apple API) and publishing (R2, Cloudflare)
  secrets. Release runs on `macos-latest` (10× billing multiplier), correctly
  at release-only trigger (cost ladder rung 5).
- `pr-integration.yml`: `TEST_DATABASE_URL` from the GitHub `testing`
  environment.

## Decisions

1. **Infisical only; varlock removed.** `packages/infra-env` stays the
   validation layer — its deprecation is reverted. varlock's packages are out
   of the catalog.
2. **Folders by risk, tags by consumer** (playbook's two axes). One home per
   value; consumers select with tags. Selection is not authorization —
   identity policies restrict env/path/tag server-side.
3. **Delivery per consumer runtime:** `infisical run` with explicit tag
   filters for process-env consumers; a generated, gitignored `.env` for
   `wrangler dev` (Wrangler auto-loads it — the existing CLAUDE.md rule);
   OIDC + the pinned Infisical secrets action for CI jobs.
4. **PR checks stay credential-free** except `pr-integration`, whose whole
   purpose is a real database.
5. **Do not remove GitHub Secrets until each replacement release path has a
   verified green run.** Until then GitHub is documented as the production
   source.
6. **Documentation contract:** a variable inventory doc + README environment
   section + a tool doctor script (`bun run setup`) that checks and reports,
   never installs.

## Infisical layout

Project: `invisible-assistant`. Environments: `dev`, `staging`, `prod`.

Folders (risk axis):

| Folder        | Contents                                                                                                           | dev | staging | prod |
| ------------- | ------------------------------------------------------------------------------------------------------------------ | --- | ------- | ---- |
| `/public`     | `CORS_ORIGIN`, `VITE_SERVER_URL` (non-secret, centrally managed per-env config)                                    | ✅  | —       | ✅   |
| `/database`   | `DATABASE_URL`, `DATABASE_URL_DIRECT` (prod only), `TEST_DATABASE_URL` (staging only)                              | ✅  | ✅      | ✅   |
| `/auth`       | `BETTER_AUTH_SECRET`                                                                                               | ✅  | —       | ✅   |
| `/cloudflare` | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`                        | —   | —       | ✅   |
| `/signing`    | `CSC_LINK` (base64 .p12), `CSC_KEY_PASSWORD`, `APPLE_API_KEY` (base64 .p8), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` | —   | —       | ✅   |

Tags (consumer axis): `api-runtime` (server-hono process/Worker),
`web-runtime` (web-hono), `database-tools` (drizzle scripts), `ci-tests`
(integration tests), `deploy-api` / `deploy-web` (deploy credentials),
`desktop-signing` (electron-builder + notarization), `desktop-release`
(R2 publish). Signing keys are never tagged for ordinary desktop development.

Access:

- Humans: `infisical login` (dev only). `.infisical.json` committed (project
  link; metadata, not a credential).
- CI: OIDC machine identity `github-actions`, read-only on `staging` + `prod`,
  subject bound to this repo (GitHub-Environment jobs present subject
  `repo:csdev19/invisible-assistant:environment:<name>`). Pin the reviewed
  revision of `Infisical/secrets-action`.
- No Universal Auth identity for laptops in this design — human login covers
  local dev; revisit only if a headless local consumer appears.

## Delivery per consumer

| Consumer                     | Mechanism                                                                                                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| server-hono `wrangler dev`   | Generated gitignored `.env` via an adapter script (`bun run env:pull`): explicit folders + `api-runtime` tag, staged to a temp file, validated non-empty, atomically renamed. Wrangler auto-loads it. |
| server-hono deploy           | Workflow: secrets action (OIDC, prod, `deploy-api` + runtime tags) → existing wrangler-action steps read env unchanged.                                                                               |
| web-hono dev/build           | Nothing sensitive; `VITE_SERVER_URL` from `/public` via `infisical run --tags web-runtime` where needed, default committed localhost fallback.                                                        |
| Root `db:*` scripts          | `infisical run --env=dev --path=/database --tags database-tools --` replacing dotenvx.                                                                                                                |
| Integration tests (local)    | `infisical run --env=dev --tags ci-tests --` replacing dotenvx + `.env.test`.                                                                                                                         |
| `pr-integration.yml`         | Secrets action (OIDC, staging, `/database`) supplies `TEST_DATABASE_URL`.                                                                                                                             |
| Desktop signed build (local) | `infisical run --env=prod --tags desktop-signing --` wrapping `scripts/build-mac-local.sh` — replaces `.env.signing`. Requires the human's own prod read access, not a broad identity.                |
| `release-desktop.yml`        | Secrets action (OIDC, prod, `desktop-signing` + `desktop-release`) → existing steps (base64→file decode) unchanged.                                                                                   |

Precedence gotcha (playbook): the Infisical CLI **overwrites** same-name
inherited env vars, unlike dotenvx. Operator commands that must respect a
shell-supplied `DATABASE_URL` need an explicit documented bypass; that bypass
is a project convention to define, not a CLI flag.

## Verification gates and rollback

Same as the previous design: `bun run setup` (doctor) green after
`infisical login`; each migrated local command validated by a meaningful app
operation, not just a boot; one green CI run per migrated workflow before the
gated GitHub Secrets cleanup. Rollback at any intermediate point is a git
revert — both paths work until cleanup.

## CI runner cost (companion scope, per the hub's ci-runner-cost playbook)

- `ci-desktop.yml` split (Linux gate → macOS job, narrowed paths) already
  exists as PR #49 — verify it against the playbook and land it; do not
  duplicate.
- `release-desktop.yml` stays macOS at release-only trigger (rung 5 —
  correct); annotate the rung in the workflow header while editing it.
- Account guardrails (user actions): non-zero spending limit + 90%/100%
  usage notifications.

## Documentation of learning

Unchanged in spirit: `docs/infisical-varlock-migration.md` stays as the
running log (the pivot itself is a phase entry — renaming it would erase the
lesson), ADR 0014 records the final decision, and post-migration learnings
flow back to the hub playbook.

## Non-goals

- varlock (evaluated, set aside — hub doc holds the details).
- Self-hosted Infisical; per-app Infisical projects.
- Changing the desktop app's safeStorage credential flow.
- Staging deployment infrastructure.
- Universal Auth identities for laptops.

## Success criteria

1. `bun run setup` reports tool presence, version, and dev-scope access.
2. server-hono dev, db scripts, and integration tests run with values pulled
   from Infisical; `.env`, `.env.test`, `.env.signing` deleted.
3. One green run each of `pr-integration`, `deploy-production`,
   `release-desktop` on the OIDC path; GitHub Secrets emptied only after.
4. Inventory doc + README environment section published and accurate about
   any remaining migration boundary.
5. Fresh-machine procedure: clone → `bun install` → `bun run setup` →
   `infisical login` → documented dev command.
