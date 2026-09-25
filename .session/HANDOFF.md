# Session handoff

## Goal

Keep improving this repository's CI/CD pipeline. The account-level cost pass shipped and is
merged; what is left is a short list of follow-ups, two owner-only settings, and one open PR
in the knowledge hub.

## Mode

discussion — the code work of this pass is merged. Everything below is settings, timed
measurements, and one doc PR awaiting review. No half-written code exists anywhere.

## Where we stopped

- **Last done:** PR #74 merged to `main` (`fea81fe`), which put the tests back inside
  `bun run verify` so local and cloud share one gate. Before it, #70-#73 merged: cache
  hygiene, the release `verify` gates, the release-candidate tier, and the retirement of
  `pr-validation.yml`'s `pull_request` trigger. The `main release` ruleset (id `23978565`)
  and the `production` / `testing` environments were applied with `gh`.
- **Next:** unblock the four open PRs the new ruleset froze — **#51, #47, #45, #38**. Each
  has a head commit older than `release-candidate.yml`, so none carries the required
  `Release candidate verified` check and GitHub holds them at _Expected — waiting for status
  to be reported_. For each: check the branch out, `git commit --allow-empty -m "chore:
trigger checks"` (or rebase onto `main`, which is better for #51, whose red checks come
  from the deleted Customizer workflow), push, confirm the gate reports. Start with #38 — it
  is one line and proves the remedy before touching the bigger ones.

## Decided

- **Local-first verification, cloud gate at the release boundary** — ADR 0021. The enforced
  gate is the release, not the PR. Settled; do not reopen.
- **`bun run verify` includes the tests** — owner: "que verify haga lo mismo que kaipu, ese es
  el patrón". Supersedes ADR 0020 decision 1. Measured 19.0 s cold / 3.6 s warm. Settled.
- **The required check is the gate job, never the expensive one** — a skippable job as a
  required check blocks every PR forever. Settled.
- **The release gate lands before the PR trigger is retired**, never the reverse. Settled.
- **`pr-integration.yml` keeps its `pull_request` trigger** — it hits a real Neon branch, which
  no local hook can do, and it is path-filtered plus variable-gated so it costs nothing today.
  Settled.
- **`release-please` stays paused** — product decision, nothing to distribute yet. Its path
  filter is already written inside the commented `push:` block. Do not resume it as part of
  pipeline work; that is the owner's call.
- **No turbo cache in `ci-desktop.yml`** — it runs `vitest` and `electron-vite` directly,
  bypassing turbo, so a cache there is dead weight against the 10 GB budget. Settled.

## Open

- **Two owner-only settings, neither done.** (a) Settings → Actions → General → Workflow
  permissions → _Allow GitHub Actions to create and approve pull requests_, currently off
  (`can_approve_pull_request_reviews: false`) — this is what made `release-please` fail 36
  times in September, and it will fail again the day it is unpaused. An attempt to set it via
  `gh api -X PUT .../actions/permissions/workflow` was **refused by the local permission
  classifier**, so it needs either the owner's click or an explicit authorisation to retry.
  (b) Settings → Billing → non-zero spending limit and the 90 % / 100 % notifications; the
  REST API cannot read these.
- **Hub PR csdev19/general-knowledge#32 is open and unreviewed.** It adds
  `monorepos/branch-rulesets.md` and corrects the stale "NO tests" checklist in
  `conventions/ci-cd-pipeline-strategy.md`. The local hub checkout is back on `main`; the
  branch `docs/branch-rulesets-and-required-checks` is on origin.
- **`cache-cleanup.yml` has never actually deleted anything.** It has run three times, all
  green, all reporting "No caches for refs/pull/<n>/merge" — those PRs' runs created no
  caches, because the only job that caches is the release-candidate `verify`, which skips on
  ordinary PRs. The delete path is still unexercised. Watch the first close of a PR that ran
  a caching job.
- **C6, not done:** a macOS launch smoke in `release-desktop.yml`. CI no longer launches the
  app on macOS at all, so the export path is unexercised in the cloud. Listed as open in
  ADR 0020 and ADR 0021; deliberately out of scope for the cost pass.
- Whether the local pre-push hook is a sufficient substitute in practice. That is the bet
  ADR 0021 makes; its first reopen condition is the release gate repeatedly catching what
  `verify` missed locally.

## State

- Branch `wip/ci-pipeline-followups`, PR https://github.com/csdev19/invisible-assistant/pull/75 (draft)
- Committed: nothing of substance. This branch is `main` (`fea81fe`) plus this handoff file.
  All the pipeline work is already merged to `main` across #70, #71, #72, #73 and #74.
- Uncommitted at park time: nothing. The tree was clean before the handoff file was written.

### Applied outside git, so `git log` will not show it

| Thing        | Value                                                                                                                                                                                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ruleset      | `main release`, id `23978565`, active on `~DEFAULT_BRANCH`, no bypass actors. Blocks `deletion` and `non_fast_forward`; requires `Release candidate verified` pinned to `integration_id: 15368`, `strict: false`. Field-for-field identical to kaipu's `23974690`. |
| Environments | `production` and `testing`, both with zero protection rules and no branch policy.                                                                                                                                                                                  |
| Label        | `verify` (`#0E8A16`) — the trigger _and_ the gate for `release-candidate.yml`.                                                                                                                                                                                     |
| Cache        | One-time backfill deleted 50 entries / 8,077 MB by hand. Now 6 entries / 1,111 MB, 11 % of the 10 GB ceiling.                                                                                                                                                      |

Reverse the ruleset with `gh api -X DELETE repos/csdev19/invisible-assistant/rulesets/23978565`.

### Dated items, none due yet (today is 2026-09-25)

| Due         | What                                                                                                                                                                                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ~2026-10-08 | Repository-level re-measure, with the "Reproduce" commands at the end of `docs/backlog/ci-minutes-audit.md`.                                                                                                                                                   |
| 2026-10-19  | `ubuntu-latest` becomes Ubuntu 26. The steps most likely to break in Desktop CI are `sudo apt-get install -y xvfb` and `bunx playwright install-deps chromium`. Fix the steps, do not pin (ADR 0020, alternatives rejected).                                   |
| ~2026-11-01 | **The headline open item:** measure October from the _account-level_ usage export, not this repo's REST API. September baseline: this repo was 47 % of the account's gross Actions cost. Archive the CSV beside kaipu's `2026-09-baseline` as a dated sibling. |

## For the agent

- **Original request, verbatim:** "tenemos cosas que ver en otra maquina nuestro pipelien
  tiene cosas por mejorar"
- **Files in play:** `docs/backlog/ci-account-cost-playbook.md` (the live tracker — read this
  first, it has the owner-actions list and the October protocol),
  `docs/adr/0021-local-first-verification-with-cloud-release-gates.md`,
  `docs/adr/0020-ci-tiers-verify-on-pr-desktop-suite-on-main.md`,
  `docs/backlog/ci-minutes-audit.md`, `.github/workflows/*.yml`, `lefthook.yml`.
- **Check command:** `bun run verify` — exit **0** at park time, 7 of 7 turbo tasks cached,
  133 ms warm. It covers lint, `oxfmt --check`, the `@invisible-assistant/*` package builds,
  all-workspace `check-types`, and every test suite. It is the same command the pre-push hook
  and both cloud release gates run.
- **Setup on the new machine:** `bun install` (its `prepare` resets a husky `core.hooksPath`
  and installs lefthook), then `bun run --cwd apps/desktop setup:electron` and
  `doctor:electron`. The longer version is `docs/handoffs/2026-09-24-ci-minutes-cut.md`, which
  is merged and still accurate for the setup steps — but its "Pending work" section is now
  superseded by this file.

### Conventions to keep, that the repo does not enforce

- **A stacked PR runs no workflow at all.** Every `pull_request` trigger filters
  `branches: [main]`, and that filter is the PR's **base**, not its head. `statusCheckRollup`
  comes back empty — not red, not pending, absent. Never cite CI as evidence on a stacked PR;
  say it is unverified and that the evidence is the hook plus review.
- **`gh` account:** the remote is `github-personal`, so the active account must be `csdev19`.
  The robust per-command form is
  `GH_TOKEN=$(gh auth token --hostname github.com --user csdev19) gh …`.
- **Pull the hub before reading it** — `../general-knowledge` goes stale fast, and two of the
  docs this work depends on landed there in the last two days.
- **Do not copy from `kaipu-record-monorepo` into this repo** without checking
  `docs/adr/0002-clean-room-policy.md`. Reading its _repository settings_ to mirror them is
  fine and is what was done for the ruleset; copying _code_ is not.
- One PR per concern, stacked if dependent. Not one large branch.
- English in every artifact, whatever language the chat is in.
