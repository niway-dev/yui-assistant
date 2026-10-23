# ADR 0077 — Three release units, desktop, web and api, each verified only for itself

- **Status:** accepted (2026-10-22, owner decisions: "no hay razon para verificar todo si estamos
  seccionando las apps … quiero que api y web tengan cosas separadas … me dio una pereza horrible
  tener que correr todo todo el tiempo si no hay cambios", then "quiero un release please de
  desktop, web y api, los quiero separados"). Implemented on `ci/split-verify-per-app`; no release
  has run through the new workflows yet.
- **Date:** 2026-10-22
- **Amends:** [ADR 0057](0057-release-units-desktop-and-web-api.md) — the linked `web-api` unit is
  split into `web` and `api`. Its other decisions (shipping from release-please through
  `workflow_call`, Desktop CI manual) stay.
  [ADR 0021](0021-local-first-verification-with-cloud-release-gates.md) — decision 2 ("`bun run
verify` is the only definition of verified") and the pre-push half of decision 3 are superseded.
  Decision 1 (a gate on the shipped SHA in every publishing workflow) stays.

## Context

ADR 0057 shipped two units: `desktop`, and `web-api` (web and API with linked versions, deployed
together). Every release gate and the pre-push hook ran one `bun run verify` over all workspaces.

On 2026-10-22 the `web-api-v0.4.0` deploy (run 39826037912) was stopped after 5 minutes by a
timing-dependent desktop test (`transcription-service.test.ts`, fixed in #261). Nothing in that
test could affect askyui.app, yet the landing's download button and copy stayed unpublished. A
copy change to the landing also redeployed the API, and every local push paid for the whole
desktop suite even when the branch only changed web copy or docs.

The repository is private, so every Actions minute is billed. kaipu-record-monorepo already ships
`desktop`, `web` and `api` as three release-please units; it is public, so its minutes are free
and it went back to full checks on every pull request (its ADR 0010). Those per-PR checks are not
adopted here.

## Decision

1. **Three release units.** `release-please-config.json` gives `apps/desktop`, `apps/web` and
   `apps/api` their own component, release PR, version and tag (`desktop-v*`, `web-v*`,
   `api-v*`); the `linked-versions` plugin is removed. `release-please.yml` calls
   `release-desktop.yml`, `deploy-api.yml` or `deploy-web.yml` for whichever unit released. When
   `api` and `web` release in the same run, the web deploy waits for the API one, because the web
   Worker binds to `yui-api`.
2. **One verify script per scope**, in the root `package.json`:
   - `verify:shared` — lint, format check, `bun test ./scripts/`, the answering-registry doc check.
     Repo-wide, deterministic, seconds.
   - `verify:web`, `verify:api`, `verify:desktop` — build the app's workspace dependencies
     (`turbo --filter='<app>^...'`), then type-check and test the app and those dependencies
     (`--filter='<app>...'`). A shared package such as `i18n` or `domain` is tested by every
     scope whose app depends on it.
   - `verify` — everything. Used by `PR Validation` and on demand.
3. **Each release gate is one Linux job for its own unit:** `verify:shared && verify:<app>`. One
   job, not a matrix, so dependencies are installed once per release.
4. **Pre-push runs `verify:changed`:** `verify:shared`, the package builds, then type checks and
   tests for the workspaces changed since `origin/main` and their dependents
   (`--filter='...[origin/main]'`). A docs-only branch runs no workspace tests; a change to the
   root `package.json` runs all of them.

## Alternatives rejected

- **Keep `web-api` linked and only scope its gate.** It still redeploys the API for a copy change
  and couples their versions, which is what the owner asked to undo.
- **A matrix job per scope in each gate.** Each job pays its own checkout and install, and GitHub
  rounds each up to a whole minute; one sequential job costs less.
- **kaipu's per-PR checks.** Free there because the repository is public; billed here, and
  ADR 0021's reason for dropping them (no branch protection, one person merging) still holds.
- **Scope lint and format per app.** They take seconds, cannot be flaky and run at commit time.

## Consequences

- A web copy change ships only the web Worker; a desktop test cannot block it, and the reverse.
- A web change that needs a new API endpoint must be released after that api release. Merging the
  two release PRs together is safe: the web deploy waits for the API deploy in the same run.
- A shared package change that breaks another app is caught by pre-push (that app is a dependent)
  or at that app's next release gate. Dispatch `PR Validation` for a risky shared change.
- `verify:changed` depends on how fresh the local `origin/main` is; a stale ref runs more, never
  less. `test:affected` is removed; `verify:changed` replaces it.
- The first `web` release has no earlier `web-v*` release to diff from. A `web-v0.4.0` release on
  the `web-api-v0.4.0` commit (c1ad08bd) gives release-please that starting point.

## Non-goals

- Running anything on `pull_request` again (ADR 0021 decision 4 stands).
- Scoping `PR Validation`; it stays the one full check.

## Reopen condition

A regression ships because only another unit's scope ran — for example a shared package change
that `...[origin/main]` did not mark as affected — or the repository becomes public, which makes
kaipu's per-PR checks free here too.

## Amendment (2026-10-22): shared-package changes reach their apps' releases

release-please assigns a commit to an app only by the directory it touches, so a push that changes
only a shared package (PR #269 changed `packages/infra-db`) never produced an `api` release, and
the workflow's `paths:` filter did not even start a run for it. The live Worker kept the old code.

The fix keeps the three units and adds one step in front of release-please, in the same job:

- `scripts/dependency-release.ts` asks turbo which apps the push affects
  (`turbo run build --filter='...[<before>]' --dry=json`, ignoring everything but `web`, `api` and
  `desktop`). An app that the push also touched directly is skipped; release-please already counts it.
- For an app affected only through a dependency, the script appends one line (short SHA, date,
  changed `packages/<name>` directories) to `apps/<app>/.dependency-release` and commits it as
  `fix(<app>): release the <packages> changes from <sha>` with the `github-actions[bot]` identity,
  then pushes to `main`. release-please counts that commit for the app.
- The workflow now also runs on `packages/**` and `bun.lock`. release-please runs in the same job
  after the script, because a push made with `GITHUB_TOKEN` starts no other workflow run.
- The script does nothing when `before` is empty (manual dispatch, new branch), when the actor is
  `github-actions[bot]`, or when HEAD is one of its own commits, so it cannot loop.

Rejected: release-please's `node-workspace` plugin. It would give every package its own version,
tag, changelog and release PR; the owner wants releases only for the three apps. Turbo already
knows the dependency graph, so it decides instead of a hand-kept package-to-app map.

Not verified live: the bot push into `main` and release-please counting that commit in the same
run. The first package-only merge after this change is the first real test.
