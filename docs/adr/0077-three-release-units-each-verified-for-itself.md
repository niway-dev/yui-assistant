# ADR 0077 — Three release units, desktop, web and api, each verified only for itself

- **Status:** accepted (2026-10-22, owner decisions: "no hay razon para verificar todo si estamos
  seccionando las apps … quiero que api y web tengan cosas separadas … me dio una pereza horrible
  tener que correr todo todo el tiempo si no hay cambios", then "quiero un release please de
  desktop, web y api, los quiero separados"). Implemented on `ci/split-verify-per-app`; no release
  has run through the new workflows yet.
- **Amended by:** [ADR 0078](0078-shared-package-changes-release-the-apps-that-bundle-them.md)
  (shared-package changes reach the releases of the apps that bundle them)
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

A push that changes only a shared package never produced an `api` release (PR #269). The mechanism
that fixes it, and the alternatives rejected, are decided in
[ADR 0078](0078-shared-package-changes-release-the-apps-that-bundle-them.md). The three release
units above are unchanged.

## Amendment (2026-12-30): `ops` is a fourth release unit

`apps/ops` (`yui-ops`, [ADR 0095](0095-ops-panel-on-worker-d1-and-admin-kit.md)) joins the
release units as `ops` with its own `ops-v*` tag. It gets the same per-unit verification split as
the other apps: `verify:ops` builds the app's workspace dependencies
(`turbo run build --filter='ops^...'`) and runs type checks and tests for the app and those
dependencies (`turbo run check-types test --filter='ops...'`). Its CI release gate (planned in
the follow-up release PR) will run `verify:shared` and `verify:ops`, like each existing unit.
The decision text above is unchanged; this amendment only adds the unit.
