# ADR 0014 — Infisical for secrets, existing zod schemas for validation

- **Status:** proposed (accepted when the three CI verification gates in the
  implementation plan run green)
- **Date:** 2026-09-19 (supersedes the 2026-09-17 draft of this ADR, which
  paired Infisical with varlock; this file's git history holds that version)
- **Applies to:** the whole monorepo — `apps/server-hono`, `apps/web-hono`,
  `apps/desktop`'s release pipeline, and every GitHub Actions workflow that
  reads a secret.

## Context

Secret values were scattered across four uncoordinated places with no single
view: `apps/server-hono/.env` (local, dotenvx-loaded, also consumed by the
root `db:*` scripts), `apps/desktop/.env.signing` (macOS signing/notarization),
GitHub repository/environment secrets, and ad hoc copies. No audit trail, no
single place to rotate a value, no way to see every secret the project has.

The first draft of this migration adopted varlock as a schema/declaration
layer on top of Infisical. That direction was evaluated against a real phase
of implementation and set aside, org-wide, in the general-knowledge hub
([varlock evaluation](https://github.com/csdev19/general-knowledge/blob/main/infra/varlock-evaluation.md)).
The three reasons, as they apply here: this repo already has a committed,
typed declaration of its env — the zod schemas in `packages/infra-env`, with
real consumers — so varlock's schema duplicated a working layer; the monorepo
has both Cloudflare Worker shapes (plain `wrangler` in server-hono, Vite
plugin in web-hono), which need two different varlock integrations with
named-pipe dev injection as the fragile joint; and varlock's decorator DSL
moves faster than its docs (two spellings from its own playbook did not parse
against the pinned 1.19.0).

## Decision

Adopt Infisical (cloud, project `invisible-assistant`) as the single
authoritative store for secret values, following the hub's
[Infisical playbook](https://github.com/csdev19/general-knowledge/blob/main/infra/infisical-secrets.md):

- **`packages/infra-env` stays** as the runtime validation layer. Infisical
  stores and delivers values; zod types and validates them at the consumer.
- **Folders by risk** (`/public`, `/database`, `/auth`, `/cloudflare`,
  `/signing`), **tags by consumer** (`api-runtime`, `database-tools`,
  `desktop-signing`, …). One home per value, many consumers by tag. Selection
  is not authorization: identity policies restrict env/path server-side.
- **Delivery per consumer runtime:** `infisical run` with explicit filters
  for process-env consumers (db scripts, integration tests, local signing);
  a generated, gitignored `.env` (adapter script with temp-file staging and
  atomic rename) for `wrangler dev`, which auto-loads it; the pinned
  `Infisical/secrets-action` with OIDC for CI.
- **Humans `infisical login`** for dev; **CI uses OIDC** (machine identity
  `github-actions`, read-only `staging` + `prod`, subject bound to this
  repo). No long-lived credential lives in GitHub; no Universal Auth identity
  for laptops in this design.
- **Documentation contract:** `docs/environment-inventory.md` (every key,
  source by environment, honest about the migration boundary), a README
  environment section, and a `bun run setup` tool doctor that checks and
  reports, never installs.

## Alternatives rejected

- **Infisical + varlock** (the first draft). Rejected for the three reasons
  above; details and the salvaged knowledge live in the hub evaluation doc.
- **dotenvx** (encrypted `.env` committed). Rejected: file-based per-project,
  no central view, rotation redistributes a keys file.
- **GitHub Secrets as source of truth.** Rejected: no local story, no audit
  log, no read access outside CI.
- **Infisical Secret Sync bridge into GitHub.** Rejected as end state (two
  live sources of truth); available as fallback if OIDC stalls.

## Consequences

- Local secret resolution depends on network access to Infisical at
  `infisical run` time. The generated Worker `.env` softens this for the most
  frequent flow (server-hono dev).
- The Infisical CLI **overwrites** same-name inherited env vars (unlike
  dotenvx). Operator commands that must honor a shell-supplied
  `DATABASE_URL` need the documented bypass convention; never assume an
  ambient override survives the wrapper.
- GitHub Secrets remain the documented production source until each migrated
  workflow has a verified green run; only then are they emptied. Rollback at
  any earlier point is a git revert.
- Rotating after a lost laptop means rotating the provider credentials that
  laptop could have exported, not just revoking its Infisical session.
- release-please's GitHub token stays in GitHub — routing a GitHub-to-GitHub
  token through Infisical adds a bootstrap dependency for no ownership gain.

## Non-goals

- varlock (evaluated and set aside; the hub doc is the reference).
- Self-hosted Infisical; per-app Infisical projects.
- Changing `apps/desktop`'s user credential flow (Gemini key in safeStorage).
- Staging deployment infrastructure (`staging` holds only CI test secrets).

## What would reopen this

- Infisical's tier ceasing to cover machine identities, OIDC, or audit logs
  at this scale.
- A project state matching the hub evaluation's "reach for varlock anyway"
  list — e.g. this repo losing its zod layer, or a genuine need for
  per-variable committed declarations with leak scanning.
- The CI verification gates failing repeatedly with no fix — revert via git;
  GitHub Secrets take over again immediately.
