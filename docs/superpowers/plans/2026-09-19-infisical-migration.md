# Infisical Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move every secret to Infisical with the existing zod schemas kept as validation, delivered per consumer runtime (CLI wrap, generated Worker `.env`, OIDC action in CI), with the documentation contract (inventory + README + tool doctor) the hub playbook requires.

**Architecture:** Folders by risk (`/public`, `/database`, `/auth`, `/cloudflare`, `/signing`), tags by consumer (`api-runtime`, `web-runtime`, `database-tools`, `ci-tests`, `deploy-*`, `desktop-signing`, `desktop-release`). Humans `infisical login`; CI uses OIDC via the pinned `Infisical/secrets-action`. GitHub Secrets stay until each workflow has a green run on the new path.

**Tech Stack:** Infisical cloud + CLI, zod (`packages/infra-env`), bun, GitHub Actions OIDC.

**Spec:** `docs/superpowers/specs/2026-09-19-infisical-migration-design.md`

> **SCOPE NARROWED 2026-09-21 (product-owner decision):** only the desktop app is
> real; the Hono apps have no live variables or deployments. Everything touching
> `apps/server-hono` / `apps/web-hono` / `pr-integration.yml` /
> `deploy-production.yml` / db scripts is **deferred, not deleted** — the tasks
> stay below for when a server component exists, marked DEFERRED. The active
> path is: Infisical folders `/signing` + `/cloudflare` only, `release-desktop.yml`
> on OIDC, and the R2 distribution infra (bucket `invisible-assistant-bucket`,
> created 2026-09-21). The desktop-release goal now also carries ADR-0012's
> second stage: an own-channel (R2) release of the runtime binaries with
> checksums, required before any external app release.

## Global Constraints

- English for everything committed; no secret values in the repo, this plan, or the log.
- GitHub Secrets/Environments untouched until the final gated cleanup (Task 8).
- Every task appends an entry to `docs/infisical-varlock-migration.md` (the log keeps its name; the pivot is part of the story).
- **USER steps** (Infisical UI, `infisical login`, CI runs) block: stop, ask, verify, continue.
- The Infisical CLI overwrites same-name inherited env vars — never rely on shell-supplied overrides surviving an `infisical run` wrapper without the documented bypass.

---

### Task 1: Pivot commit — remove varlock, revert deprecation, rewrite docs

Already-done state to verify: varlock packages out of root `package.json` catalog/devDependencies and `bun.lock`; `packages/infra-env` deprecation comment and description reverted (description now names it the validation layer for Infisical-delivered values); spec/plan/ADR renamed to `2026-09-19-infisical-migration-design.md` / `2026-09-19-infisical-migration.md` / `0014-infisical-secrets.md` and rewritten.

- [ ] **Step 1:** `grep -ri varlock package.json bun.lock packages/infra-env` → no hits.
- [ ] **Step 2:** Append a "Phase 2 — Pivot to Infisical-only (2026-09-19)" log entry: why (hub decision: existing zod layer, dual Worker integrations, DSL doc lag — link the hub's varlock-evaluation doc), what was reverted, branch renamed `feat/infisical-migration`.
- [ ] **Step 3:** Commit: `git add -A && git commit -m "refactor: pivot secrets migration to Infisical-only per hub playbook"`.

### Task 2: Infisical project layout (USER) + `.infisical.json`

- [ ] **Step 1 (USER):** In the `invisical-assistant` project, create folders `/public`, `/database`, `/auth`, `/cloudflare`, `/signing` and load secrets per the spec's table (dev + staging + prod columns). Create consumer tags `api-runtime`, `web-runtime`, `database-tools`, `ci-tests`, `deploy-api`, `deploy-web`, `desktop-signing`, `desktop-release` and tag each key per the spec's delivery table. Never tag `/signing` keys for ordinary desktop development.
- [ ] **Step 2 (USER):** Verify the `github-actions` OIDC identity: read-only on `staging` + `prod`, subject bound to `repo:csdev19/invisible-assistant:*` (Environment jobs present `:environment:<name>`). Hand over the **Identity ID** and confirm the **project slug**.
- [ ] **Step 3 (USER):** `infisical login`, then `infisical init` at the repo root → commits `.infisical.json` (project link only — verify no credential inside before staging).
- [ ] **Step 4:** Executor: probe access with a narrow read (`infisical secrets --env=dev --path=/database --silent`) — expect key names, never print values. Log + commit `.infisical.json`.

### Task 3: Tool doctor (`bun run setup`)

**Files:** Create `scripts/setup-doctor.sh`; Modify root `package.json` (add `"setup": "bash scripts/setup-doctor.sh"`).

- [ ] **Step 1:** Script checks, in order, reporting (never installing): `bun` presence + version ≥ the pinned `packageManager`; `infisical` CLI presence + version (record the tested version in the script header); access probe — `infisical secrets --env=dev --path=/database --silent >/dev/null 2>&1` → ok "can read the dev database scope" / fail "run `infisical login` and confirm project access". Exit non-zero on any fail; print the install hint (`brew install infisical/get-cli/infisical`) without running it.
- [ ] **Step 2:** Run `bun run setup` logged-out and logged-in; both behaviors match. Log + commit.

### Task 4: Local consumers — db scripts, server-hono dev, integration tests

**Files:** Modify root `package.json` (db scripts), `apps/server-hono/package.json`, create `scripts/env-pull.sh`; Delete (gated) `apps/server-hono/.env`, `.env.example`, `.env.test`.

- [ ] **Step 1:** Root db scripts: replace `dotenvx run -f apps/server-hono/.env --` with `infisical run --env=dev --path=/database --tags database-tools --`. Run `bun run db:studio` (or `db:push` against dev) as the meaningful-operation check.
- [ ] **Step 2:** `scripts/env-pull.sh` (adapter, per playbook contract): for folders `/public /database /auth`, `infisical export --env=dev --tags api-runtime --path=<folder> --format=dotenv --silent` into one temp file in `apps/server-hono/` (owner-only, unique name); validate expected keys present (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `CORS_ORIGIN`) and no duplicate names; atomic `mv` to `apps/server-hono/.env`; cleanup on failure. Add `"env:pull": "bash ../../scripts/env-pull.sh"` to server-hono and document that `dev` = run `env:pull` when values change (Wrangler auto-loads `.env`).
- [ ] **Step 3:** `test:integration`: replace dotenvx/`.env.test` with `infisical run --env=dev --tags ci-tests --` (add `TEST_DATABASE_URL`→`DATABASE_URL` mapping inside the vitest config if that's what `.env.test` did — read it first). Run the suite.
- [ ] **Step 4:** Gate: all three consumers green → delete `.env.example`, `.env.test`; keep the generated `.env` gitignored. Log (including the `.env.test` findings) + commit.

### Task 5: Desktop signing (local)

**Files:** Modify `apps/desktop/package.json` (`package:mac`), `scripts/build-mac-local.sh`; Delete (gated) `.env.signing`, `.env.signing.example`.

- [ ] **Step 1:** Read `build-mac-local.sh`. Replace its `.env.signing` sourcing: `package:mac` becomes `infisical run --env=prod --path=/signing --tags desktop-signing -- bash scripts/build-mac-local.sh`. Keep/extend the base64→temp-file decode for `CSC_LINK`/`APPLE_API_KEY` (values in Infisical are the base64 of the files, mirroring CI).
- [ ] **Step 2 (USER, optional now):** one local signed build end-to-end; otherwise defer to Task 7's release run. Gate deletion of `.env.signing.example` on whichever runs first. Log + commit.

### Task 6: Documentation contract — inventory + README

**Files:** Create `docs/environment-inventory.md`; Modify `README.md` (Environment setup section), `CLAUDE.md` (env gotcha section).

- [ ] **Step 1:** Inventory per the hub template: every key from the spec table with exact spelling, classification, folder, tags, requirement, format, missing behavior, source by environment (**explicitly: production = GitHub Secrets until Task 8 lands**), read stage, propagation, evidence. Include optional/test/signing keys. Review date + revision.
- [ ] **Step 2:** README section per the template: runtime + CLI install pointer, `bun run setup`, `infisical login`, links to inventory + hub playbook; state the migration boundary honestly.
- [ ] **Step 3:** CLAUDE.md: update the Env/Wrangler gotcha — `.env` for server-hono is now _generated_ by `env:pull` (never hand-edited), `.dev.vars` still forbidden, `vars` blocks still forbidden. Log + commit.

### Task 7: CI workflows (OIDC) + runner-cost annotations

**Files:** Modify `.github/workflows/pr-integration.yml`, `deploy-production.yml`, `release-desktop.yml`.

- [ ] **Step 1 (DEFERRED — no server product):** `pr-integration.yml` OIDC migration.
- [ ] **Step 2 (DEFERRED — no server product):** `deploy-production.yml` OIDC migration.
- [ ] **Step 3:** `release-desktop.yml`: pin `Infisical/secrets-action` at its current reviewed revision (record SHA); `permissions: id-token: write`; action step (method oidc, identity-id, project-slug, env-slug `prod`, paths `/signing` + `/cloudflare`) replacing the `secrets.*` env blocks; base64 decode steps unchanged. Set `vars.R2_UPDATES_BUCKET=invisible-assistant-bucket` + `vars.PUBLISH_UPDATES=true` (USER or `gh variable set`). Add the cost-ladder header note: macOS at release-only trigger = rung 5, deliberate, revisit if releases become frequent.
- [ ] **Step 4:** YAML-validate. Log + commit + push. **(USER)** `workflow_dispatch` tuning run, then a `desktop-v*` tag; fix forward until green. First green run = the app DMGs downloadable from the GitHub Release and `download/latest/` in R2.

### Task 7b: Runtime binaries own-channel (ADR-0012 second stage)

**Files:** Create `.github/workflows/release-runtimes.yml` (or a job in release-desktop); Modify `apps/desktop/src/main/transcription/runtime-locator.ts` (+ tests) later — the download-and-verify half is app work, planned separately.

- [ ] **Step 1:** Workflow (macOS, rung 5 — manual dispatch with the upstream tag as input): run `scripts/setup-local-runtimes.sh`'s build steps for the pinned upstream tags, produce `runtimes/<upstream-tag>/<arch>/` artifacts + a `checksums.json` (sha256 + bytes per file, same shape as the model catalogs).
- [ ] **Step 2:** Upload to `s3://invisible-assistant-bucket/runtimes/...` with the same aws-cli pattern as the installer publish steps. Model weights stay on Hugging Face pinned revisions (ADR-0012 blesses this); only runtime executables need the own channel.
- [ ] **Step 3:** Record in ADR-0012 that the second stage's hosting half exists; the locator's download-and-verify half gets its own spec before any external release.

### Task 8: Gated cleanup + close-out

- [ ] **Step 1:** Gate: three green CI runs on the OIDC path confirmed in the log.
- [ ] **Step 2 (USER):** Empty the migrated GitHub Secrets (`production`, `testing` environments + repo secrets list from the old plan). Keep `vars.RUN_INTEGRATION_TESTS`. Release-please's GitHub token stays in GitHub (playbook: GitHub-to-GitHub tokens don't route through Infisical).
- [ ] **Step 3 (USER, account level):** set a non-zero Actions spending limit + enable 90%/100% usage notifications; land PR #49 (`ci-desktop` Linux gate) after checking its platform-gated tests per the playbook's skip-trap grep.
- [ ] **Step 4:** ADR 0014 → accepted (name the green runs). Inventory: flip production source rows to Infisical. Final log entry: fresh-machine procedure. Propose hub playbook updates from anything newly learned. Commit.

---

## Execution notes

- Tasks 3–6 are independent after Task 2; run in order anyway — each feeds the log.
- PR strategy: Task 1 = PR 1 (pivot); Tasks 2–6 = PR 2 (local flow + docs); Task 7–8 = PR 3 (CI + cleanup).
