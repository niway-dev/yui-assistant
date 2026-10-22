# ADR 0021 — Local-first verification, with the cloud gate at the release boundary

- **Status:** accepted (2026-09-24, owner instruction: "Apply the CI cost playbook from
  kaipu-record-monorepo to invisible-assistant", then "que verify haga lo mismo que kaipu, ese es
  el patrón"). PRs #70-#73 are merged to `main`; see "Implementation" for the per-PR mapping.
- **Amended by:** [ADR 0057](0057-release-units-desktop-and-web-api.md) — decisions 5 and 6
  (the candidate tier and its required check) are superseded; decision 1 stays.
  [ADR 0077](0077-three-release-units-each-verified-for-itself.md) — decision 2 (one `verify` for everything) and
  the pre-push half of decision 3 are superseded: verification is scoped per app and per change.
- **Date:** 2026-09-24
- **Extends:** [ADR 0020](./0020-ci-tiers-verify-on-pr-desktop-suite-on-main.md), which tiered the
  checks. This one moves the _enforcement point_.
- **Prior art:** kaipu-record-monorepo ADR 0004, "Local-first verification with cloud release
  gates" (`apps/documentation/src/content/docs/architecture/decisions/0004-local-first-release-verification.mdx`
  in that repository). That decision is not copied here; this ADR records what it means for _this_
  repository, whose shape differs in two ways that matter — see "Where this repository differs".

## Context

ADR 0020 cut the per-push cost of this repository from about 20.2 quota units to 2. It did not
change _where_ verification is enforced: a cloud job still ran on every `pull_request`.

The account-level picture is what reopens the question. Actions minutes are billed **per account,
not per repository**, and in September 2026 the account hit its spending limit and every job in
every repository refused to start. The September usage export archived in kaipu-record-monorepo
(`apps/documentation/public/audits/ci-usage/2026-09-baseline/github-detailed-usage.csv`) puts this
repository at **47 % of the account's gross Actions cost**:

| Workflow        | Runner | Minutes | Share of account |
| --------------- | ------ | ------- | ---------------- |
| ci-desktop      | macOS  | 109     | 35 %             |
| pr-validation   | Linux  | 244     | 8 %              |
| ci-desktop      | Linux  | 61      | 2 %              |
| release-please  | Linux  | 53      | 2 %              |
| customizer-test | Linux  | 35      | 1 %              |

September run counts: PR Validation 46 (`pull_request`), Desktop CI 35 (`pull_request`),
release-please 14 (`push`). The macOS line is from before ADR 0020 moved Desktop CI to
`ubuntu-latest` and off the PR path; `customizer-test.yml` has since been deleted. What remains on
the `pull_request` path is `pr-validation.yml`, at 46 runs and 244 minutes.

Two facts decide the shape of the answer:

1. **Cloud PR checks were never the publication gate.** This repository has **no branch protection
   and no rulesets** (verified 2026-09-24 via `repos/{owner}/{repo}/rulesets` and
   `branches/main/protection`). Nothing has ever been enforced before merge.
2. **Nothing verified the SHA that ships, either.** `release-desktop.yml` went straight to
   `runs-on: macos-latest` and signed, notarized and published without a lint, type or test job
   first. `deploy-production.yml` deployed to Cloudflare the same way. So the coverage on the PR
   path was not protecting a release — it was the only check anywhere, and it was voluntary.

Removing the PR trigger therefore **relocates** coverage rather than removing an enforced gate —
**provided the release gate is added first**. That ordering is a decision, not a detail.

The rules applied are the hub's and are not restated here:

- [monorepos/ci-runner-cost.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/ci-runner-cost.md) — the cost model, the trigger ladder, and measuring at step level.
- [monorepos/pr-checks.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/pr-checks.md) — required checks, the gate-job pattern, and the label-as-trigger pattern.
- [monorepos/release-gated-verification.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/release-gated-verification.md) — the release boundary as the enforcement point.
- [monorepos/actions-cache-lifecycle.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/actions-cache-lifecycle.md) — the 10 GB ceiling and the merge-ref trap.

## Decision

1. **The release boundary is the enforced gate.** Every workflow that publishes or deploys gains a
   Linux `verify` job, and its publishing job `needs:` it. It runs on the exact SHA being shipped.
   Nothing is signed, notarized, attached to a Release or pushed to Cloudflare until it passes.
2. **`bun run verify` includes the tests, and is the only definition of "verified".**
   `verify` is lint, the format check, the `@invisible-assistant/*` package builds, the
   all-workspace type checks and `turbo run test`. Humans, hooks and every cloud gate run that one
   command — nothing adds a test step of its own, so local and cloud cannot drift.

   **This supersedes ADR 0020's decision 1**, which deliberately excluded tests to make the per-PR
   job cheap. That trade-off died with decision 4 below: once `pr-validation.yml` stopped running
   per PR, there was nothing left to make cheap, and a single gate is worth more than a cheaper one.
   Measured on the owner's machine 2026-09-24: **~19 s cold, ~3.6 s with a warm turbo cache**
   (`turbo run test` is 7 tasks, 8.3 s cold). The `pre-push` hook drops its separate
   `affected-tests` job, which only existed as a workaround for tests being absent from `verify`.

3. **Iteration is verified locally.** The lefthook `pre-push` hook already runs `bun run verify`
   plus `bun run test:affected`. That is the iteration tier, and it is free.
4. **`pull_request` triggers are retired unless the job justifies itself.** A workflow keeps a
   `pull_request` trigger only when it covers something the local hook cannot, and then only
   path-filtered. `pr-validation.yml` keeps `workflow_dispatch` for validating a candidate on
   demand.
5. **A candidate tier on the release PR.** `release-candidate.yml` runs `verify` on the PR that
   release-please maintains, so `main` is validated as it will be tagged, before the tag exists. A
   failure there costs a push; the same failure after the tag costs a patch release. The expensive
   job is gated on a `verify` **label**, which makes "I am releasing this" an explicit act.
6. **A required check must always report.** If a check is made required in a ruleset, it is the
   cheap always-running job that reads the label-gated job's result and reports for it — never the
   skippable job itself, which would leave every other PR perpetually pending. No
   "require a pull request before merging" rule.
7. **No saving is claimed until it is measured.** The September table above is the "before". The
   "after" is the October account-level export, tracked as the open item in
   [`docs/backlog/ci-account-cost-playbook.md`](../backlog/ci-account-cost-playbook.md).

## Where this repository differs from kaipu's ADR 0004

Two differences, both of which change the implementation rather than the decision:

- **`verify` here excluded tests** (ADR 0020), where kaipu's always included them. That difference
  is now closed rather than worked around: decision 2 adopts kaipu's shape, and the explicit
  `test:desktop` steps that the first version of this stack added to the gates were removed again.
  The remaining asymmetry is only in scope — kaipu's `verify` covers four apps, this one covers the
  desktop overlay plus the inert Hono workspaces.
- **Nothing in this repository has ever released.** `release-desktop.yml` and
  `deploy-production.yml` have zero runs, the `production` branch does not exist, and
  `release-please.yml` is paused because there is no binary to distribute yet. So the release gate
  is entirely preventive here: it cannot regress a working pipeline, and it cannot be proven by a
  green run either. Kaipu's gate was retrofitted onto a pipeline that shipped.

## Alternatives rejected

- **Keep `pull_request` on `pr-validation.yml`.** 46 runs and 244 minutes in September for a check
  nothing enforced and that the pre-push hook already ran on the same commit. Retained as
  `workflow_dispatch` precisely so a risky change can still be validated in a clean environment.
- **Retire the PR trigger first, add the release gate later.** The cheaper ordering and the wrong
  one: it leaves a window in which neither the PR nor the release is checked. Rejected explicitly.
- **Make `Validate PR` a required check.** It is the thing being retired. Kaipu's ruleset requires
  only the release-candidate gate, for the same reason.
- **Make the label-gated `verify` job the required check directly.** A skippable job as a required
  check either blocks every PR forever or waves it through silently. The hub documents this trap;
  the gate-job pattern exists to avoid it.
- **Move the checks to every push to `main`.** Pays per merge instead of per release candidate, and
  the signal arrives after merge, when reverting costs more than fixing.
- **Buy more minutes.** A spending limit is still needed so exhaustion blocks nothing, but paying
  for per-push validation that nobody reads is not the fix.

## Consequences

- A problem that only reproduces in a clean environment — a stale lockfile, an uncommitted file, an
  env var present locally and absent on a runner — is found at release preparation rather than at
  PR time, and `main` can carry it until then.
- The hook is bypassable (`LEFTHOOK=0 git push`) and attests nothing about the pushed SHA. The
  release gate on the tagged SHA is the actual guarantee. Push with a clean tree.
- If the release gate fails, release-please has already created the tag and an empty GitHub
  Release. The recovery is to fix forward and cut a patch, not to delete tags.
- Cloud execution now scales with release candidates instead of with edits.
- The candidate gate costs one billed minute per PR, because GitHub rounds a five-second job up to
  a whole minute. Retiring `pr-validation.yml`'s trigger removes two. Net −1 per PR push.

## What is given up, and how each gap is closed

| Lost                                                                                                                  | Closed by                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean-environment detection per PR: stale lockfile, uncommitted file, a dependency that only fails on a fresh install | Dispatch `PR Validation` by hand before merging a PR that touches `bun.lock`, `scripts/`, `.github/workflows/`, or package build config. Minutes per use, not per push. |
| Bisection: a red release gate after many merges has many suspects                                                     | The candidate tier keeps the window to one release PR; a dispatch after a risky merge keeps it shorter.                                                                 |
| Bypass: `LEFTHOOK=0`, or a working tree that differs from the pushed commit                                           | The release gate on the tagged SHA.                                                                                                                                     |
| Timing: problems surface at release preparation, not at PR time                                                       | `release-candidate.yml` fails **before** the tag exists, so the cost is a push rather than a patch release.                                                             |

What is not given up: types were checked before and are checked now — at every push locally, on
every release candidate, and on the SHA that ships. Nothing was ever enforced on PRs, because this
repository has no branch protection.

## Non-goals

Changing product behaviour, changing what a release ships, removing or rewriting tests,
self-hosted runners, a turbo remote cache, and editing account-level settings (billing, spending
limit) — those are listed for the owner to do by hand.

## Implementation

| PR      | What it does                                                                                                           |
| ------- | ---------------------------------------------------------------------------------------------------------------------- |
| #70     | Cache hygiene: PR-close cleanup, and turbo's task cache. Independent of this ADR.                                      |
| #71     | Decision 1: the `verify` gate in `release-desktop.yml` and `deploy-production.yml`. Also decision 7, the backlog page. |
| #72     | Decision 5 and 6: `release-candidate.yml`, and the `release-please.yml` path filter.                                   |
| #73     | Decision 4: retire `pr-validation.yml`'s `pull_request` trigger.                                                       |
| this PR | Decision 2: the tests move into `bun run verify`; the gates' explicit test steps come out.                             |

#70-#73 are merged to `main` (`5bae30c`). The ruleset of decision 6 is a repository setting,
applied with `gh` rather than by a PR; the exact call is in the backlog page.

## What would reopen this

- The release gate repeatedly catches regressions that `verify` missed locally — the local tier is
  then not equivalent, and something belongs back on the PR path.
- A second person merges. At that point PRs need a server-enforced check, and this decision is
  replaced by branch protection plus a required `verify` on `pull_request`. Note that a
  `paths`-filtered check must not be the required one.
- `verify` grows past roughly a minute warm, and `LEFTHOOK=0` becomes routine.
- Releases become frequent enough that per-candidate validation costs more than per-push did.

## Amendment (2026-10-16): trigger details in the workflows today

- `.github/workflows/release-candidate.yml` has no `branches:` filter on its
  `pull_request` trigger, so it also runs on stacked PRs whose base is another PR
  branch. Its event types are `opened, reopened, synchronize, edited, labeled,
unlabeled`; `edited` covers a base change when a lower PR in a stack merges. Its
  `verify` job still runs only on release-please PRs.
- `.github/workflows/pr-integration.yml` keeps a path-filtered `pull_request`
  trigger (base `main`; `apps/server-hono` and the Hono-pattern packages).

## Amendment (2026-10-19): the candidate tier is retired

[ADR 0057](0057-release-units-desktop-and-web-api.md) supersedes decisions 5 and 6.
`release-candidate.yml` is deleted. It was the largest per-event cost: 187 runs in 30 days, each
billing at least a minute. The ruleset requirement on `Release candidate verified` is removed with
it.

Decision 1 is unchanged: `release-desktop.yml` and `deploy-web-api.yml` (which replaces
`deploy-production.yml`) each run `verify` on the SHA they ship. Both are now called from
`release-please.yml`, because a tag created with `GITHUB_TOKEN` cannot trigger a workflow.
`cache-cleanup.yml` is also retired, because no PR-triggered job creates caches any more.
