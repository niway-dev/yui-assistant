# ADR 0014 — Infisical + varlock for secrets and environment configuration

- **Status:** proposed
- **Date:** 2026-09-17
- **Applies to:** the whole monorepo — `apps/server-hono`, `apps/web-hono`,
  `apps/desktop`'s release pipeline, and every GitHub Actions workflow that
  reads a secret.

## Context

Secret values were scattered across four uncoordinated places with no single
view: `apps/server-hono/.env` (local, dotenvx-loaded), `apps/desktop/.env.signing`
(local, macOS code-signing/notarization), GitHub repository/environment
secrets (`production`, `testing` environments, plus repo-level secrets used by
`release-desktop.yml`), and ad hoc copies wherever a teammate needed to
reproduce a build. There was no audit trail, no single place to rotate a
value, and no way to see "every secret this project has" without reading four
different systems.

This is also a deliberate learning exercise: adopting Infisical + varlock for
this repo is meant to produce a reusable playbook for other Niway projects
(see `docs/superpowers/specs/2026-09-16-infisical-varlock-migration-design.md`
for the full design and `docs/infisical-varlock-migration.md` for the running
log of what was actually discovered while doing it).

## Decision

Adopt Infisical (cloud, project `invisible-assistant`) as the single value
store for every secret in this repo, and varlock as the schema/validation/
injection layer:

- One committed `.env.schema` per app (plus a shared root schema) declares
  every environment variable — type, sensitivity, and resolution source. The
  schema is the only place secrets are _named_; it never holds a value.
- Infisical environments map to `APP_ENV`: `development → dev`,
  `preview → staging`, `production → prod`.
- Secrets are grouped by Infisical secret path (`/server`, `/deploy`,
  `/desktop-release`, `/ci`) mirroring which consumer needs them, not by app
  name — several apps share the same values.
- Authentication: a Universal Auth machine identity (`local-dev`, read-only on
  `dev`) for laptops, with its client_id/client_secret as the only value that
  ever leaves Infisical (stored in Bitwarden, injected via a gitignored
  `.env.local`). GitHub Actions authenticates via OIDC (`github-actions`
  identity, read-only on `staging` + `prod`) — no long-lived credential is
  stored in GitHub at all.
- `packages/infra-env` (the existing zod schemas) is marked deprecated in
  place rather than deleted immediately, so the migration can be reverted
  without reconstructing it.

## Alternatives rejected

- **dotenvx** (encrypted `.env` files committed to the repo). Rejected:
  still file-based per-project, no central view across projects, and key
  rotation means re-encrypting and redistributing a `.env.keys` file instead
  of changing one value in one place.
- **GitHub Secrets as the source of truth**, with no external secret manager.
  Rejected: no local-development story beyond copy-pasting into `.env` by
  hand, no audit log of who changed what, and no read access outside of CI.
- **Infisical Secret Sync bridge** (letting Infisical push values into GitHub
  Environments so existing workflows keep reading `${{ secrets.X }}`
  unchanged). Rejected as the end state: it keeps two sources of truth alive
  indefinitely. It remains available as a fallback transition step if OIDC
  setup stalls, but the target is workflows that resolve directly via
  varlock/OIDC.

## Consequences

- Every environment resolution now depends on network access to Infisical at
  the moment `varlock load`/`varlock run` executes, softened by the plugin's
  `cacheTtl`. A local laptop with no network and an expired cache cannot
  resolve secrets.
- `varlock-wrangler deploy` replaces **all** vars and secrets on the target
  Cloudflare Worker with whatever the schema declares — any secret set by hand
  with `wrangler secret put` outside of this flow will be silently removed on
  the next deploy. KV/D1/R2 bindings are untouched.
- Losing a laptop now only costs rotating one Universal Auth client secret in
  Infisical, not re-issuing every individual credential the laptop held.
- `packages/infra-env` stays in the tree, unused, until the migration is
  proven — a small amount of dead code in exchange for a cheap revert.

## Non-goals

- Self-hosting Infisical.
- Changing how `apps/desktop` handles the user's own Gemini API key (it stays
  in Electron's `safeStorage`; that is a per-user runtime credential, not a
  build/deploy secret, and is out of scope for this migration).
- Building staging deployment infrastructure — the `staging` Infisical
  environment holds only CI test secrets (`/ci`) for now.
- Additional secret paths, tags, or per-app Infisical projects beyond the four
  paths listed above.

## What would reopen this

- varlock or the Infisical plugin being abandoned upstream or hitting a
  blocking bug with no workaround.
- Infisical's free tier ceasing to cover machine identities, OIDC auth, or
  audit logs at this project's scale.
- The CI verification gates in the implementation plan (green runs of
  `deploy-production`, `release-desktop`, `pr-integration` on the new path)
  failing repeatedly with no clear fix — in that case the migration reverts
  via git and GitHub Secrets (kept intact until the final cleanup step) take
  over again immediately.
