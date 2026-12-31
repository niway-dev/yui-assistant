---
title: Release and deploy
description: Verification gates, four release units, the release-please workflow, desktop signing and auto-update, environment config and advisory PR review.
lastVerified: 2026-12-31
paths:
  - .github/workflows
  - .github/wachiman.md
  - release-please-config.json
  - package.json
  - env.config.json
  - scripts/dependency-release.ts
  - scripts/env-check.ts
  - scripts/env-pull.ts
  - apps/desktop/electron-builder.yml
  - apps/desktop/e2e/app.spec.ts
  - apps/desktop/scripts
  - apps/desktop/src/main/updater
---

## What it does

Changes are verified locally, then shipped through four independently versioned release units:
`desktop` (signed macOS arm64 DMG plus auto-update feed), `web` (`yui-web` on `askyui.app`), `cloud`
(the Convex backend) and `ops` (`yui-ops`). Merging a release-please PR is the only way to release;
each unit's workflow verifies the exact tagged SHA before signing, uploading or deploying. The
legacy `apps/api` Worker is not a release unit: nothing in CI deploys it. Configuration comes from
Infisical locally and GitHub's `production` environment for deploys, never from `wrangler.jsonc`
`vars`.

## How it works

- **Verification scripts.** They run on Bun's own tools (1.5 or later): `bun lint`, `bun fmt`,
  `bun check` for types, `bun test` and `bun build`. `verify:shared` runs lint (plus the
  native-title/important-cursor scripts), format check, `bun run env:check`, `bun test ./scripts/`
  and the generated answering-doc check.
  `verify:web`, `verify:cloud`, `verify:ops` and `verify:desktop` build that app's workspace
  dependencies then type-check/test it and them. `verify` runs everything including tests; pre-push runs
  `verify:changed` (`verify:shared`, package builds, then type-check/test for changed workspaces
  and dependents). `pr-validation.yml` (full `verify`) runs on every `pull_request` and on
  `workflow_dispatch`, with no dependency or Turbo cache; `ci-desktop.yml` (desktop tests + E2E smoke) is `workflow_dispatch` only.
  Hardware E2E specs are manual; release workflows always run a Linux `verify` job on the shipped
  SHA.
- **Fork security gate.** For a fork pull request, the base commit's `scripts/security-gate.ts`
  checks the tree before anything is installed (hidden or lookalike characters, symlinks,
  submodules, privileged triggers); those runs use no secrets and save no caches.
- **Four release units.** `release-please-config.json` gives `apps/desktop`, `apps/web`, `apps/cloud`
  and `apps/ops` separate components, release PRs, versions and tags (`<unit>-v*`), no
  `linked-versions`. `release-please.yml` calls `release-desktop.yml`, `deploy-web.yml`,
  `release-cloud.yml` or `deploy-ops.yml` itself, so the order is explicit: web and ops deploy after
  cloud when they release together. The action uses `RELEASE_PLEASE_TOKEN` from the `production`
  environment.
- **Shared-package releases.** Before release-please, `scripts/dependency-release.ts` asks Turbo
  which apps a push affects and which packages they bundle. For each affected app without its own
  releasable commit it makes one `github-actions[bot]` commit per package commit
  (`<type>(<app>): <subject> (<packages>, <short sha>)`), with a `Dependency-Release` trailer and a
  line in `apps/<app>/.dependency-release`; release-please runs in the same job. Merged release PRs
  are skipped: their `bun.lock` change is only the app's version. The script is non-fatal; a separate
  `dependency-release-failed` job turns failure red.
- **Release PRs stay mergeable.** `always-update` rebuilds every open release PR on each run. They all
  edit `.release-please-manifest.json`, so without it merging one leaves the others in conflict.
- **Desktop release.** `release-desktop.yml` verifies, builds engines (`setup-local-llama.sh`,
  `setup-local-sherpa.sh --runtime-only`, `stage-engines.sh`), builds, runs `e2e/app.spec.ts`, then
  signs/notarises with `production` secrets, packages arm64 DMG/zip/blockmap/`latest-mac.yml`,
  attaches the DMG to the GitHub Release and uploads to R2 (`download/<version>/yui-arm64.dmg`,
  `download/latest/yui-arm64.dmg`, `updates/` feed). No `skip_e2e` input exists; a red E2E stops
  before signing. Windows/Linux package locally but are not released.
- **Auto-update.** `electron-updater` reads the public R2 feed (`dev-app-update.yml`:
  `https://updates.askyui.app/updates/`). Kaipu's updater factory is adapted with four triggers:
  launch, window focus after 30 minutes, every 6 hours and the Settings button. Downloads happen in
  the background; installation happens on quit or "Restart to update", refused while a session is
  active. Settings has no off switch.
- **Env and secrets.** `env.config.json` maps Infisical tags/folders to local `.env` files
  (`apps/web/.env` and `apps/cloud/.env`); `bun run env:pull` writes owner-only files, checks
  required keys and never prints values. `apps/api` and `apps/web` use Varlock (`.env.schema` →
  committed `src/env.generated.ts`, checked by `bun run env:check`); CI deploys only
  `apps/web` that way, with `varlock-wrangler deploy` and GitHub `production` secrets/vars.
  `apps/ops` writes a temporary JSON with `write-secrets-file.mjs` and runs `wrangler deploy --secrets-file`. `wrangler.jsonc`
  has no `vars`, `[env.*]` or `.dev.vars`.
- **Advisory PR review.** `.github/workflows/wachiman-review.yml` calls
  `niway-dev/wachiman/.github/workflows/wachiman-platform.yml@v2.0.0-beta.6` (pinned to that tag's
  commit SHA) once when a PR opens ready or leaves draft,
  and on `/wachiman review` comments. It only posts comments — never a required check, approval or
  change request. Its focus file is `.github/wachiman.md`; per-push review is omitted for cost.
  It is paid from the owner's Claude subscription (repository secret `CLAUDE_CODE_OAUTH_TOKEN`)
  and reports each run's cost, tokens and finding counts to the spend ledger shown in app.wachiman.dev.

## Decisions

- **Four release units with separate PRs, tags and per-unit release gates.** _Why:_ a web change
  should not rebuild/test desktop; each unit deploys on its own cadence. _Rejected:_ the earlier
  two-unit `web-api` linked release or one cross-app verify per release. _Reopen when:_ apps need a
  shared cadence or per-unit PRs cost more triage than they save.
- **The legacy API Worker has no release unit.** _Why:_ Convex replaces it, and a rollback
  redeploys web against the `yui-api` Worker already deployed, so its release PRs were noise. _Rejected:_
  keeping the unit until the soak ends. _Reopen when:_ a rollback needs a changed API;
  then restore `deploy-api.yml` from Git (steps in `docs/features/cloud-backend.md`).
- **Release-please runs in the same job as its deploy/release call; shared-package changes produce
  bot commits for affected apps before it.** _Why:_ one run keeps the deploy order explicit and
  package-only changes otherwise miss app releases. _Rejected:_ push-tag triggers, hand-kept
  package-to-app maps, per-package releases. _Reopen when:_ release-please natively attributes
  dependency changes or bot commits on `main` are rejected. It runs with a maintainer's
  `RELEASE_PLEASE_TOKEN`, as in Wachiman and Kaipu Record: niway-dev does not let `GITHUB_TOKEN`
  create pull requests, and that failure skips deploys (see Gotchas). _Rejected:_ allowing that
  organization-wide. _Reopen when:_ a GitHub App can replace a token that expires.
- **Local-first verification with cloud gates on pull requests and at the release boundary.**
  _Why:_ local hooks are free/fast and each shipped SHA gets a clean-environment gate; fork pull
  requests run no local hooks, so they get the gate and `verify` in CI. _Rejected:_ trusting
  bypassable hooks alone, or running pull request code before the fork gate passes. _Reopen when:_
  outside pull requests stop being accepted, or `verify` becomes too slow.
- **Bun's built-in tools run the checks; Vite and Vitest stay only where Bun cannot replace them.**
  _Why:_ `verify` took about six minutes of a pull request run, mostly Vitest and `tsc` start-up on
  a two-core runner. _Kept:_ the ops suite (Vitest inside the Workers runtime), the cloud suite (loads
  Convex modules with Vite's `import.meta.glob`), the API integration suite (aliases
  `cloudflare:workers`), and the Vite builds of web, ops, web-ui and desktop; the
  `vitest` package also types the test files. _Trade-off:_ desktop main-process unit tests run on
  Bun, not Node, so Electron's own runtime is covered only by the E2E specs. _Rejected:_ sharding
  the old suite across jobs, or skipping suites on pull requests. _Reopen when:_ a bug reaches the
  app because Bun and Electron's Node behave differently.
- **Desktop ships arm64 only, engines inside the signed app, core E2E before signing.** _Why:_
  bundled arm64 engines cannot be downloaded, and a red E2E must fail before signing. _Rejected:_
  x64 DMG, R2 engine downloads, or a skip-E2E escape hatch. _Reopen when:_ Windows/Linux or x64 is
  a real release target; extend and run platform suites first.
- **Auto-update comes from the public R2 feed and never installs during a session.** _Why:_ a
  restart ends a live call; background download and install-on-quit stay out of the session's way,
  and an off switch would strand fixes. _Rejected:_ a user-disableable update switch or immediate
  install. _Reopen when:_ staged rollout/channels are needed or the feed changes.
- **Config is `.env`/Infisical locally and GitHub `production` → temp secrets file for deploys;
  never `wrangler.jsonc` `vars` or `.dev.vars`.** _Why:_ one source per environment; Wrangler/Vite
  auto-load `.env`, so duplicated `vars` drift. _Rejected:_ `infisical run --`, committed encrypted
  dotenv files, or Worker `vars`. _Reopen when:_ Infisical is replaced or supports recursive
  tag-filtered export.
- **Wachiman PR review is advisory, runs once per PR and reads a repository focus file.** _Why:_
  owner-only merging needs no blocking check, once per PR bounds cost, and a focus file keeps the
  reusable workflow generic. _Rejected:_ a required review, inline `claude -p` scripts, or
  per-push review. _Reopen when:_ per-push review is wanted/budgeted or another engine is adopted.
- **The review runs on the owner's subscription token and records to the hosted spend ledger.**
  _Why:_ the API key stopped working unnoticed behind a green check, and the ledger shows cost,
  tokens and finding counts per run without receiving code, finding text or credentials. _Rejected:_ a new Console API key
  billed per token, or `review.yml`, which cannot get the OIDC token the ledger needs. _Reopen
  when:_ reviews exhaust the plan's limits for interactive work.

## Gotchas

- Do not add `on: push: tags`: `release-please.yml` already calls the release workflows, and tags
  made with `RELEASE_PLEASE_TOKEN` would deploy twice. Merging the release PR is what ships.
- If the release-please job fails after creating a tag, the desktop and cloud deploys are skipped, and
  web and ops too when cloud was released with them. A re-run does not recover them: run each skipped
  unit's release workflow by hand with the tag as the ref, cloud first.
- Calling `bun lint`, `bun fmt` or `bun check` needs `--no-script`: without it, a `package.json`
  script of the same name runs instead. On Bun older than 1.5 `bun lint` always runs the script, so
  root scripts and lefthook run `scripts/require-bun.ts` first.
- `bun test` paths need `./`: a bare word such as `scripts` matches any path containing it.
- Desktop modules that import `electron` need `vi.mock("electron", …)` in their test, with every
  name the module imports.
- Release desktop fails without `production` secrets (`CSC_*`, `APPLE_API_*`, `R2_*`) and the
  `MAIN_VITE_WEB_URL` variable; it publishes only when `RELEASE_TAG` is set.
- A release gate verifies only `verify:shared` plus its own app scope; it does not run other apps'
  suites. `verify` remains the all-workspace check on demand.
- Artifact stems are pinned (`desktop-<version>-arm64-mac.zip`, DMG `desktop-…-arm64.dmg`) because
  the bundle display name has spaces; changing `productName` or artifact names without updating the
  R2 feed breaks updates.
- `wachiman-review.yml` pins Wachiman v2.0.0-beta.6 to a full commit SHA: a newer release, security
  fixes included, runs only after the SHA and its version comment are edited together. The floating
  `@v2` tag does not exist until 2.0.0 is stable.
- With `ledger_url` set, a repository not linked in the spend ledger stops the review before any
  model call (`not_linked`, exit 3, red check); `ledger_unavailable: run` does not cover it.
- `env:pull` writes only ignored `dev` `.env` files; never commit them or copy values into docs.
  After editing an app's `.env.schema`, run `bun run env:generate` in that app and commit
  `src/env.generated.ts` or `bun run env:check` fails.
