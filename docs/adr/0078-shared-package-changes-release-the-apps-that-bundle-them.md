# ADR 0078 — Shared-package changes release the apps that bundle them

- **Status:** accepted (2026-10-22). Implemented on `ci/dependency-release-trigger` (PR #272); not
  yet run on Actions.
- **Date:** 2026-10-22
- **Amends:** [ADR 0077](0077-three-release-units-each-verified-for-itself.md) and
  [ADR 0057](0057-release-units-desktop-and-web-api.md) — their decision text stays; this ADR
  decides how a change that lives only in `packages/*` reaches an app's release.

## Context

release-please assigns a commit to an app only by the directory it touches. A push that changes only
a shared package therefore never reaches the apps that bundle it. PR #269 showed it: `refactor(db)`
changed `packages/infra-db`, which `api` bundles, and no `api` release was ever proposed. The
workflow's `paths:` filter did not even start a run for it, so the live Worker kept the old code.

## Decision

A step in front of release-please makes the apps' release PRs include every change that reaches
their bundle. `scripts/dependency-release.ts` does this on each push to `main`:

1. **Turbo decides the graph.** `turbo run build --filter='...[<before>]' --dry=json` lists the
   affected apps (`web`, `api`, `desktop`). `turbo run build --filter='<app>^...' --dry=json` gives
   the packages one app bundles. There is no hand-kept package-to-app map.
2. **"Already counted" means a releasable commit.** An affected app is left alone only when the
   pushed range holds a non-merge commit that touches `apps/<app>/` with type `feat`, `fix`, `perf`,
   `revert`, or any `!` / `BREAKING CHANGE`. A `chore(api)` next to a `feat(infra-db)` does not hide
   the package change.
3. **One bot commit per app and per original commit.** For each other affected app, every non-merge
   commit that touched a package in that app's closure gets its own `github-actions[bot]` commit:
   `<type>(<app>)<!>: <original subject> (<packages>, <short sha>)`. The type is `feat` when the
   original is `feat`, otherwise `fix`; a `!` or `BREAKING CHANGE` footer is carried over. The
   original subject therefore appears in the app's changelog. The body ends with a
   `Dependency-Release: <sha>` trailer, and `apps/<app>/.dependency-release` gets one event line
   (the last 20 are kept), because release-please needs a file under the app's directory.
4. **Same job, before release-please.** A push made with `GITHUB_TOKEN` starts no other workflow, so
   release-please runs in the same job and reads the new commits through the GitHub API.
5. **Non-fatal.** The script step has `continue-on-error`; a separate job turns its failure into a
   red run without skipping the deploy jobs that need `release-please`.
6. **Serialised, recoverable.** A `release-please` concurrency group (no cancelling) avoids two runs
   racing. `workflow_dispatch` takes a `base` input to plan an older range again; the trailer makes
   a repeat skip commits already covered.
7. **No install.** The step calls `bunx turbo@<version>`, the version read from the root
   `package.json`, so the job needs only checkout and Bun.
8. **Loop guard.** The script does nothing for a push by `github-actions[bot]`, when HEAD carries the
   trailer, or when there is no base commit.

## Alternatives rejected

- **release-please `node-workspace` plugin.** It gives every package its own version, tag,
  changelog and release PR. The owner wants releases only for the three apps.
- **A hand-kept package-to-app map.** It drifts from the real dependency graph; turbo already knows it.
- **Skipping by the package commit's type.** The owner wants every change that reaches a bundle to
  surface in that app's release PR and decides when to merge it. Filtering by type would hide
  changes the owner has not judged.

## Consequences

- A test-only or README-only change inside a package opens a release PR for the apps that use it.
  Accepted: the owner decides when to merge.
- Changes to the root `package.json`, `bun.lock` or `turbo.json` mark every app affected. They
  are attributed like a package, labelled `root` in the subject and the marker line. A direct
  non-releasable commit alone (`chore(api)`) never produces a bot commit.
- The bot commits appear in `main` history, and the release version bump follows the original
  commit's type.
- When an app has a releasable commit of its own in the same push, its changelog lists that commit,
  not the package commits.
- A run replaced while pending, or a failed script step, leaves a gap until a dispatch with `base`.

## Non-goals

- Per-package versions, tags or changelogs.
- Judging whether a package change really alters an app's behaviour.
- Releasing an app automatically: merging the release PR stays the only way to ship.

## What would reopen this

Bot commits in `main` history prove unacceptable, release PRs opened for changes that do not affect
behaviour become noise the owner no longer wants to triage, or release-please gains a native way to
attribute a commit to an app by its dependencies without per-package releases.

Not verified live: the bot push into `main` and release-please counting it in the same run.
