# Infisical + varlock Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move every secret in the monorepo to Infisical, declare all env in committed varlock `.env.schema` files, and switch local dev + all GitHub workflows to resolve through varlock (OIDC in CI, Universal Auth on laptops).

**Architecture:** A root `.env.schema` declares the Infisical plugin twice (Universal Auth for dev, OIDC for prod) and shared vars; each app schema `@import`s the root and declares its own vars with `infisical()` resolvers scoped by secret path. `packages/infra-env` (zod) is deprecated in place, not deleted. GitHub Secrets stay untouched until each workflow has a green run on the new path.

**Tech Stack:** varlock + `@varlock/infisical-plugin` + `@varlock/cloudflare-integration`, Infisical cloud (project `invisible-assistant`), bun catalog, husky + lint-staged, GitHub Actions OIDC.

**Spec:** `docs/superpowers/specs/2026-09-16-infisical-varlock-migration-design.md`

## Global Constraints

- Everything committed is English; no secret values ever enter the repo or this plan's commits.
- Rollback safety: do NOT delete GitHub Secrets/Environments or `packages/infra-env` until the final gated cleanup task; each intermediate commit must leave the old path working.
- Pin `varlock` and all `@varlock/*` packages with exact versions in the root bun `catalog` (look up latest published versions at install time; no `^`).
- Environment map: `APP_ENV=development→dev`, `preview→staging`, `production→prod`.
- Secret paths: `/server`, `/deploy`, `/desktop-release`, `/ci` (see spec table for contents).
- Every task ends with an entry appended to `docs/infisical-varlock-migration.md` (what was done, exact commands, surprises) — this is a spec requirement, not optional.
- Several tasks contain **USER steps** (Infisical UI/CLI actions, Bitwarden). The executor must stop and ask the user to perform them, then verify before continuing.
- Verification here is mostly command gates (`varlock load`, builds, CI runs), not unit tests — there is no new application logic.

---

### Task 1: Foundations — migration log, ADR, deps, deprecation

**Files:**

- Create: `docs/infisical-varlock-migration.md`
- Create: `docs/adr/0006-infisical-varlock-secrets.md`
- Modify: root `package.json` (catalog + devDependencies)
- Modify: `packages/infra-env/src/index.ts`, `packages/infra-env/package.json`

**Interfaces:**

- Produces: the migration log file every later task appends to; varlock packages installed for all later tasks.

- [ ] **Step 1: Create the migration log**

`docs/infisical-varlock-migration.md`:

```markdown
# Infisical + varlock migration log

Running log of the migration described in
`docs/superpowers/specs/2026-09-16-infisical-varlock-migration-design.md`.
Each phase appends: what was done, exact commands, surprises/dead ends.

## Phase 1 — Foundations (2026-09-17)
```

- [ ] **Step 2: Write ADR 0006**

`docs/adr/0006-infisical-varlock-secrets.md` — follow the structure of the existing ADRs in `docs/adr/` (read `0003-overlay-stack-and-electron-pin.md` for format). Content: context (secrets scattered across `.env`, `.env.signing`, GitHub Secrets; no single view), decision (Infisical as value store, varlock schemas as declaration/validation, OIDC in CI), alternatives rejected (dotenvx — file-based, no central view; GitHub Secrets as source of truth — no local story, no audit; Infisical Secret Sync bridge — keeps two sources alive), consequences (secret zero in Bitwarden, network dependency at env-resolve time softened by `cacheTtl`, `varlock-wrangler deploy` owns ALL worker vars/secrets), non-goals (self-hosted, desktop safeStorage flow), reopen condition (varlock abandoned upstream, or Infisical free tier stops covering machine identities/audit).

- [ ] **Step 3: Install varlock pinned in the catalog**

Look up the latest versions (`npm view varlock version` etc.), then in root `package.json` add to `workspaces.catalog`: `"varlock": "<exact>"`, `"@varlock/infisical-plugin": "<exact>"`, `"@varlock/cloudflare-integration": "<exact>"`. Add `"varlock": "catalog:"` and `"@varlock/infisical-plugin": "catalog:"` to root `devDependencies`. Run `bun install`.

- [ ] **Step 4: Verify the CLI runs**

Run: `bunx varlock --version` → prints the pinned version.

- [ ] **Step 5: Deprecate infra-env in place**

Top of `packages/infra-env/src/index.ts`:

```ts
// DEPRECATED: replaced by varlock .env.schema files (see
// docs/adr/0006-infisical-varlock-secrets.md). Kept until the migration
// is proven; do not add new consumers.
```

In `packages/infra-env/package.json` add `"description": "DEPRECATED: replaced by varlock .env.schema files; kept until the migration is proven."`.

- [ ] **Step 6: Log + commit**

Append to the migration log (commands run, versions pinned). Then:

```bash
git add -A && git commit -m "chore: add varlock deps, migration log, ADR 0006; deprecate infra-env"
```

---

### Task 2: Populate Infisical (USER-driven) and create local-dev identity

**Files:** none in repo (log entry only).

**Interfaces:**

- Produces: secrets present in Infisical per the spec table; `local-dev` Universal Auth identity; user hands over **Project ID** and OIDC **Identity ID** (non-secret identifiers, needed by Task 3's schema).

- [ ] **Step 1: USER — create secret folders and load secrets**

Ask the user to do in the Infisical UI (or `infisical secrets set ... --env=<env> --path=<path>`):

- `dev` → `/server`: `DATABASE_URL`, `BETTER_AUTH_SECRET` (values from `apps/server-hono/.env`).
- `prod` → `/server`: `DATABASE_URL`, `BETTER_AUTH_SECRET` (values from the GitHub `production` environment).
- `prod` → `/deploy`: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `DATABASE_URL_DIRECT`.
- `prod` → `/desktop-release`: `CSC_LINK` (base64 of .p12), `CSC_KEY_PASSWORD`, `APPLE_API_KEY` (base64 of .p8), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (values from GitHub Secrets / local `.env.signing`).
- `staging` → `/ci`: `TEST_DATABASE_URL` (from GitHub `testing` environment).

- [ ] **Step 2: USER — create `local-dev` machine identity**

Access Control → Machine Identities → Create: name `local-dev`, auth Universal Auth, role read-only on `dev` only. Store `client_id`/`client_secret` in Bitwarden.

- [ ] **Step 3: USER — verify/adjust the OIDC identity**

The `github-actions` OIDC identity already exists. Confirm: issuer/discovery `https://token.actions.githubusercontent.com`, audience `https://github.com/csdev19`, subject matching `repo:csdev19/invisible-assistant:*`, role read-only on `staging` + `prod`. Collect its **Identity ID** and the project's **Project ID** (Project Settings).

- [ ] **Step 4: Record + log**

Executor: record Project ID and Identity ID (they will be committed in schemas — they are identifiers, not secrets). Append a log entry listing what was loaded (names only, never values).

---

### Task 3: Root `.env.schema` + `.env.local`, first green `varlock load`

**Files:**

- Create: `.env.schema` (repo root)
- Modify: `.gitignore` (ensure `.env.local` ignored; it likely already ignores `.env*` — verify what pattern exists and that `.env.schema` is NOT ignored; add `!.env.schema` if needed)
- Create (local only, never committed): `.env.local`

**Interfaces:**

- Produces: root schema that app schemas `@import`; plugin instances named `dev` and `prod`; `APP_ENV` with values `development|preview|production|test`.

- [ ] **Step 1: Write the root schema**

`.env.schema` (replace `PROJECT_ID` / `IDENTITY_ID` with the real values from Task 2):

```bash
# @plugin(@varlock/infisical-plugin)
# @initInfisical(id=dev,  projectId=PROJECT_ID, environment=dev,  clientId=$INFISICAL_CLIENT_ID, clientSecret=$INFISICAL_CLIENT_SECRET, cacheTtl="1h")
# @initInfisical(id=prod, projectId=PROJECT_ID, environment=prod, identityId=IDENTITY_ID)
# @initInfisical(id=ci,   projectId=PROJECT_ID, environment=staging, identityId=IDENTITY_ID)
# @defaultSensitive=false @defaultRequired=infer @currentEnv=$APP_ENV
# ---

# @type=enum(development, preview, production, test)
APP_ENV=development

# --- secret zero: local-dev machine identity (only set in .env.local; CI uses OIDC) ---
# @type=string @optional
INFISICAL_CLIENT_ID=
# @type=string @sensitive @internal @optional
INFISICAL_CLIENT_SECRET=
```

Note for the executor: check the installed plugin's README for the exact decorator/type names (`@type=infisicalClientId` exists in newer versions — prefer it if valid); if `@initInfisical` rejects three instances or the `ci` instance, fall back to two instances and put the staging init in `apps/server-hono/.env.schema` only. Record whichever reality you find in the migration log.

- [ ] **Step 2: Create `.env.local` (USER provides values)**

```bash
INFISICAL_CLIENT_ID=<from Bitwarden>
INFISICAL_CLIENT_SECRET=<from Bitwarden>
```

Verify `git status` does NOT show `.env.local`.

- [ ] **Step 3: Verify resolution**

Run: `bunx varlock load`
Expected: green output, `APP_ENV=development`, no unresolved errors. (No `infisical()` vars exist yet at root — this validates plugin init + auth.)

- [ ] **Step 4: Log + commit**

Append log entry (including any decorator-syntax surprises). `git add .env.schema .gitignore docs/infisical-varlock-migration.md && git commit -m "feat: add root varlock schema with Infisical plugin (dev UA, prod/ci OIDC)"`

---

### Task 4: Migrate `apps/server-hono`

**Files:**

- Create: `apps/server-hono/.env.schema`
- Modify: `apps/server-hono/src/env.ts`, `apps/server-hono/package.json`, `apps/server-hono/tsconfig.json` (include `env.d.ts`)
- Delete: `apps/server-hono/.env`, `apps/server-hono/.env.example` (only after Step 4 passes)

**Interfaces:**

- Consumes: root schema (Task 3).
- Produces: `env` export from `src/env.ts` with the same shape consumers use today: `env.DATABASE_URL: string`, `env.BETTER_AUTH_SECRET: string`, `env.CORS_ORIGIN: string[]`.

- [ ] **Step 1: Write the app schema**

`apps/server-hono/.env.schema`:

```bash
# @import(../../.env.schema)
# @generateTsTypes(path='env.d.ts')
# ---

# @type=url @sensitive
DATABASE_URL=forEnv(production, infisical(prod, path="/server"), infisical(dev, path="/server"))
# @sensitive
BETTER_AUTH_SECRET=forEnv(production, infisical(prod, path="/server"), infisical(dev, path="/server"))
# comma-separated list; split at the use site
CORS_ORIGIN=http://localhost:3001
```

Executor note: verify the installed plugin's argument names for path/instance (`infisical("KEY", "/ruta")` positional form per docs; instance selection may be `infisical(prod)` or `infisical(instanceId=prod)`). Use whatever `varlock load` accepts; log it.

- [ ] **Step 2: Verify resolution from Infisical**

Run: `cd apps/server-hono && bunx varlock load`
Expected: `DATABASE_URL` and `BETTER_AUTH_SECRET` shown masked, resolved from Infisical dev.

- [ ] **Step 3: Replace the zod env module**

`apps/server-hono/src/env.ts`:

```ts
import { ENV } from "varlock/env";

export const env = {
  DATABASE_URL: ENV.DATABASE_URL,
  BETTER_AUTH_SECRET: ENV.BETTER_AUTH_SECRET,
  CORS_ORIGIN: ENV.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean),
};
```

Remove the `@invisible-assistant/infra-env` import. Add `env.d.ts` to the tsconfig `include`. Keep `@invisible-assistant/infra-env` in package.json deps for now (removal is cleanup, Task 9) or remove the dep line if `check-types` stays green — prefer removing the import only.

- [ ] **Step 4: Update scripts**

In `apps/server-hono/package.json`:

```json
"dev": "varlock run -- wrangler dev --port 3000 --inspector-port 9229",
"deploy": "varlock-wrangler deploy",
"test:integration": "varlock run -- vitest run --config vitest.integration.config.ts"
```

Add `"@varlock/cloudflare-integration": "catalog:"` to devDependencies; run `bun install`. The `test:integration` change drops dotenvx + `.env.test` — check what `.env.test` contained; if it held a test DB URL distinct from dev, add a `# @type=url @optional` `TEST_DATABASE_URL` line to the schema resolved via `forEnv(preview, infisical(ci, path="/ci"), ...)` with a dev fallback, and point `vitest.integration.config.ts`'s env plumbing at it. Log what you found.

- [ ] **Step 5: Verify types and dev boot**

Run: `bun run build --filter='@invisible-assistant/*' && cd apps/server-hono && bun run check-types` → PASS.
Run: `bun run dev` briefly → worker boots, then kill it.

- [ ] **Step 6: Delete `.env` / `.env.example`, log + commit**

```bash
git rm apps/server-hono/.env.example && rm apps/server-hono/.env
git add -A && git commit -m "feat(server-hono): resolve env via varlock + Infisical"
```

---

### Task 5: Migrate `apps/web-hono`

**Files:**

- Create: `apps/web-hono/.env.schema`
- Modify: `apps/web-hono/vite.config.ts`, `apps/web-hono/src/env/client.ts`, `apps/web-hono/src/env/server.ts`, `apps/web-hono/package.json`, tsconfig include
- Delete: `apps/web-hono/.env.example`

**Interfaces:**

- Consumes: root schema.
- Produces: `env.VITE_SERVER_URL: string` from both `src/env/client.ts` and `src/env/server.ts` (same export names as today).

- [ ] **Step 1: Write the app schema**

```bash
# @import(../../.env.schema)
# @generateTsTypes(path='env.d.ts')
# ---

# @type=url
VITE_SERVER_URL=forEnv(production, https://REPLACE-with-prod-server-url, http://localhost:3000)
```

Take the production URL from the GitHub repo variable `VITE_SERVER_URL` (`gh variable list` or ask the user). Non-sensitive → committed, not in Infisical.

- [ ] **Step 2: Wire the Vite plugin**

In `vite.config.ts`, replace the `@cloudflare/vite-plugin` usage: import `varlockCloudflareVitePlugin` from `@varlock/cloudflare-integration` and call it with the same options currently passed to `cloudflare()` (it wraps that plugin). Add `"@varlock/cloudflare-integration": "catalog:"` to devDependencies; `bun install`. Scripts: keep `"dev": "vite dev"`, `"build": "vite build"`; change `"deploy": "vite build && varlock-wrangler deploy"` and `"wrangler:types": "varlock-wrangler types"`.

- [ ] **Step 3: Replace env modules**

Both `src/env/client.ts` and `src/env/server.ts` become:

```ts
import { ENV } from "varlock/env";

export const env = { VITE_SERVER_URL: ENV.VITE_SERVER_URL };
```

(Client bundles only receive `VITE_`-prefixed vars via Vite; verify the built client still inlines the value.) Add `env.d.ts` to tsconfig include.

- [ ] **Step 4: Verify**

Run: `cd apps/web-hono && bunx varlock load` → green.
Run: `bun run build` (after packages build) → PASS. Boot `bun run dev` briefly; page loads.

- [ ] **Step 5: Log + commit**

`git rm apps/web-hono/.env.example`, append log, commit `feat(web-hono): resolve env via varlock`.

---

### Task 6: Migrate `apps/desktop` signing env

**Files:**

- Create: `apps/desktop/.env.schema`
- Modify: `apps/desktop/scripts/build-mac-local.sh` (read env via varlock instead of `.env.signing`)
- Delete: `apps/desktop/.env.signing.example` (keep until Step 3 passes)

**Interfaces:**

- Consumes: root schema; `/desktop-release` secrets in Infisical `prod`.
- Produces: signing env available to `electron-builder` through `varlock run`.

- [ ] **Step 1: Write the app schema**

`apps/desktop/.env.schema` — all resolved from `prod` `/desktop-release` regardless of APP_ENV (a local signed build IS a production artifact). Requires the local identity to read prod — it cannot (read-only dev). So: resolve via the `prod` OIDC instance in CI, and locally require the user to run with a one-off elevated identity OR keep using `dev`-copies. Decision (from spec's spirit — least privilege): add the same 7 secrets to Infisical **`dev`** env under `/desktop-release` as well (USER step), so local signed builds work with `local-dev`; CI reads `prod`.

```bash
# @import(../../.env.schema)
# ---

# @sensitive
CSC_LINK=forEnv(production, infisical(prod, path="/desktop-release"), infisical(dev, path="/desktop-release"))
# @sensitive
CSC_KEY_PASSWORD=forEnv(production, infisical(prod, path="/desktop-release"), infisical(dev, path="/desktop-release"))
# @sensitive
APPLE_API_KEY=forEnv(production, infisical(prod, path="/desktop-release"), infisical(dev, path="/desktop-release"))
APPLE_API_KEY_ID=forEnv(production, infisical(prod, path="/desktop-release"), infisical(dev, path="/desktop-release"))
APPLE_API_ISSUER=forEnv(production, infisical(prod, path="/desktop-release"), infisical(dev, path="/desktop-release"))
# @sensitive
R2_ACCESS_KEY_ID=forEnv(production, infisical(prod, path="/desktop-release"), infisical(dev, path="/desktop-release"))
# @sensitive
R2_SECRET_ACCESS_KEY=forEnv(production, infisical(prod, path="/desktop-release"), infisical(dev, path="/desktop-release"))
```

All values are @optional-safe for normal dev? No: `varlock load` in apps/desktop must not fail for a dev who never signs. Mark every line `@optional` OR use `fallback(infisical(...), undefined)` — pick whichever the installed varlock supports and log it. USER step: copy the 7 values into `dev` `/desktop-release`.

- [ ] **Step 2: Adapt `build-mac-local.sh`**

Read the script first. Replace its `.env.signing` sourcing with nothing (env comes from varlock) and change `package:mac` in `apps/desktop/package.json` to `"package:mac": "varlock run -- bash scripts/build-mac-local.sh"`. Keep the script's base64→temp-file decode logic for `CSC_LINK`/`APPLE_API_KEY` (mirror what `release-desktop.yml` does — the schema now holds base64, not paths).

- [ ] **Step 3: Verify**

Run: `cd apps/desktop && bunx varlock load` → green (signing vars masked or absent-but-optional).
If the user wants: run `bun run package:mac` end-to-end once. Otherwise defer to the CI verification in Task 8.

- [ ] **Step 4: Retire `.env.signing`, log + commit**

`git rm apps/desktop/.env.signing.example`; tell the user to delete local `.env.signing` after one successful signed build. Log + commit `feat(desktop): resolve signing env via varlock`.

---

### Task 7: Guardrails — `varlock scan` pre-commit + editor recommendation

**Files:**

- Modify: `.husky/pre-commit`
- Modify or Create: `.vscode/extensions.json`

- [ ] **Step 1: Add scan to pre-commit**

`.husky/pre-commit` becomes:

```bash
bunx varlock scan --staged
lint-staged
```

- [ ] **Step 2: Verify the hook**

Stage a throwaway file containing a fake key (`TEST_LEAK=sk-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`), run `git commit` → expect the scan to block. Unstage/delete the file. If `--staged` is not a supported flag in the installed version, use the closest supported invocation and log it.

- [ ] **Step 3: Recommend the extension**

Add `"dmno.env-spec"` (verify exact extension ID from marketplace) to `.vscode/extensions.json` `recommendations`.

- [ ] **Step 4: Log + commit**

Commit `chore: add varlock scan pre-commit and editor recommendation`.

---

### Task 8: Migrate the three GitHub workflows (OIDC)

**Files:**

- Modify: `.github/workflows/deploy-production.yml`
- Modify: `.github/workflows/pr-integration.yml`
- Modify: `.github/workflows/release-desktop.yml`

**Interfaces:**

- Consumes: OIDC identity (Task 2), app schemas (Tasks 4–6).

- [ ] **Step 1: Rewrite `deploy-production.yml`**

Keep checkout/bun/install/package-build steps. Add to the job:

```yaml
permissions:
  id-token: write
  contents: read
```

Then replace both `cloudflare/wrangler-action` steps and the env-injected app build with:

```yaml
      - name: Validate env against Infisical (fail fast)
        run: bunx varlock load
        env:
          APP_ENV: production

      - name: Build and deploy web app
        working-directory: apps/web-hono
        run: bun run deploy
        env:
          APP_ENV: production

      - name: Deploy backend worker
        working-directory: apps/server-hono
        run: bunx varlock-wrangler deploy
        env:
          APP_ENV: production
```

`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` now come from Infisical `/deploy`: declare them in a schema the deploy resolves. Add to `apps/server-hono/.env.schema` and `apps/web-hono/.env.schema`:

```bash
# @sensitive @optional
CLOUDFLARE_API_TOKEN=forEnv(production, infisical(prod, path="/deploy"), undefined)
# @optional
CLOUDFLARE_ACCOUNT_ID=forEnv(production, infisical(prod, path="/deploy"), undefined)
```

(wrangler reads both from the environment; `varlock run`/`varlock-wrangler` inject them.) `DATABASE_URL_DIRECT` likewise if the deploy needs it (check current workflow usage — it pushes it as a worker secret; add it to the server schema from `/deploy` with `@sensitive @optional`).

- [ ] **Step 2: Rewrite `pr-integration.yml`**

Add `permissions: id-token: write` to the job. Replace the `secrets.TEST_DATABASE_URL` env with the Infisical Secrets Action before the test step:

```yaml
      - name: Load CI secrets from Infisical
        uses: Infisical/secrets-action@v1
        with:
          method: oidc
          identity-id: IDENTITY_ID
          project-slug: invisible-assistant
          env-slug: staging
          secret-path: /ci
```

Then `DATABASE_URL: ${{ env.TEST_DATABASE_URL }}` (the action exports secrets as env vars; verify its output convention from the action README and adjust). Keep `environment: testing` for now (it still gates the run); the old `secrets.` line is removed.

- [ ] **Step 3: Rewrite `release-desktop.yml`**

Add `permissions: id-token: write` (merge with existing permissions). Add an early `bunx varlock load` step with `APP_ENV: production` from `apps/desktop`. Replace every `${{ secrets.CSC_LINK }}`-style env injection: the build/publish steps run under `varlock run --` from `apps/desktop` (e.g. `varlock run -- bash -c '<existing step script>'`) or export once via a step that runs `varlock run -- env` into `GITHUB_ENV` for the sensitive-safe subset — prefer wrapping each consuming step with `varlock run --` to keep redaction. The APPLE_API_KEY base64→file decode step stays, reading the resolved env. `CLOUDFLARE_ACCOUNT_ID` for R2 endpoints comes from `/deploy` — add it to `apps/desktop/.env.schema` (`@optional`, prod-only) too. `vars.R2_UPDATES_BUCKET` is non-sensitive: move it into the desktop schema as a plain committed value.

- [ ] **Step 4: Verify syntax locally**

Run: `bunx action-validator .github/workflows/deploy-production.yml` if available, else `python3 -c "import yaml,sys; yaml.safe_load(open(sys.argv[1]))" <file>` for each. Expected: parse OK.

- [ ] **Step 5: Log + commit + push**

Log entry; commit `ci: resolve all workflow secrets via Infisical OIDC (varlock)`; push branch.

---

### Task 9: Verification gates, cleanup, and learning write-ups

**Files:**

- Modify: `docs/infisical-varlock-migration.md`, `CLAUDE.md` (env section), `docs/adr/0006-infisical-varlock-secrets.md` (status)
- Create: `docs/superpowers/specs/general-knowledge-draft-infisical-varlock.md` (hub draft)

- [ ] **Step 1: Gate — local success criteria**

Verify and record in the log: `bunx varlock load` green at root and in each of the three apps with only `.env.local` present; `varlock run` dev flows for server-hono and web-hono boot.

- [ ] **Step 2: Gate — CI green runs (USER-triggered)**

One green run each, on the new path: `pr-integration` (open/label a PR), `deploy-production` (push/merge to `production`), `release-desktop` (per its trigger — read the workflow; likely a tag). Do NOT proceed to Step 3 until all three are green. If any fails, fix forward on this branch; GitHub Secrets still back the old path if a revert is needed.

- [ ] **Step 3: USER — empty GitHub Secrets/Environments**

Only after Step 2: remove the migrated secrets from GitHub (`production`, `testing` environments and repo secrets: `DATABASE_URL`, `DATABASE_URL_DIRECT`, `BETTER_AUTH_SECRET`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `TEST_DATABASE_URL`, `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`). Keep `vars.RUN_INTEGRATION_TESTS`.

- [ ] **Step 4: Update repo docs**

- `CLAUDE.md`: replace the "Env / Wrangler" gotcha's `.env`/`.dev.vars` guidance with the varlock reality (schemas committed, `.env.local` = secret zero, never commit values; the "no `vars` block in wrangler.jsonc" rule still stands, now enforced by `varlock-wrangler` owning vars).
- ADR 0006 status → Accepted, with a note naming the green CI runs.
- Migration log: final entry with the fresh-machine procedure (clone → install varlock → `.env.local` from Bitwarden → `varlock load`).

- [ ] **Step 5: Draft the general-knowledge write-up**

`docs/superpowers/specs/general-knowledge-draft-infisical-varlock.md`: product-agnostic distillation — the mental model, the schema patterns that actually worked (exact decorator syntax discovered), the OIDC setup, the sharp edges hit. Mark it clearly as a draft for the user to move to the hub.

- [ ] **Step 6: Final log + commit**

Commit `docs: close out Infisical + varlock migration (ADR accepted, hub draft)`.

---

## Execution notes

- Tasks 4, 5, 6 are independent of each other after Task 3; run sequentially anyway (each touches shared docs/log and the learning is cumulative).
- The plan deliberately contains verify-against-installed-version notes (varlock decorator syntax moves fast). Discovering and logging the real syntax IS part of the deliverable.
- PR strategy (per user preference for reviewable PRs): Tasks 1–3 = PR 1 (foundations), Tasks 4–7 = PR 2 (apps + guardrails), Task 8 = PR 3 (CI), Task 9 closes out on PR 3 or a final small PR.
