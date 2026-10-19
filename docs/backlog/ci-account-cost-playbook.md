# Applying the CI cost playbook at account level

**Status:** 🟡 in progress. The repository-level cuts shipped (ADR 0020, PRs #67/#68). This page
tracks the account-level pass: moving the enforced gate to the release boundary, retiring the
remaining `pull_request` triggers, and cache hygiene. **The open item is the October measurement** —
see "Next step" at the bottom. Nothing here claims a saving that has been observed on a bill.

**Decision of record:** [ADR 0021](../adr/0021-local-first-verification-with-cloud-release-gates.md).

> **2026-10-19:** [ADR 0057](../adr/0057-release-units-desktop-and-web-api.md) retired
> `release-candidate.yml` and `cache-cleanup.yml`, replaced `deploy-production.yml` with
> `deploy-web-api.yml` and made `ci-desktop.yml` manual. The tables below record the state when
> this page was written.
> **Prior pass:** [ADR 0020](../adr/0020-ci-tiers-verify-on-pr-desktop-suite-on-main.md) and
> [`ci-minutes-audit.md`](./ci-minutes-audit.md), which measured this repository in isolation.

The rules being applied live in the general-knowledge hub and are not restated here:
[ci-runner-cost.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/ci-runner-cost.md),
[pr-checks.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/pr-checks.md),
[release-gated-verification.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/release-gated-verification.md),
[actions-cache-lifecycle.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/actions-cache-lifecycle.md).

## Why this is an account problem, not a repository problem

Actions minutes are billed **per account**. In September 2026 the account hit its spending limit and
every job in every repository refused to start with "The job was not started because recent account
payments have failed or your spending limit needs to be increased." A quiet repository cannot be
starved by a busy one on the cache budget (that ceiling is per repository) but it absolutely can on
minutes.

## The September baseline

Source: the detailed usage export archived in kaipu-record-monorepo at
`apps/documentation/public/audits/ci-usage/2026-09-baseline/github-detailed-usage.csv`. This
repository was **47 % of the account's gross Actions cost**.

| Workflow        | Runner | Minutes | Share of account |
| --------------- | ------ | ------- | ---------------- |
| ci-desktop      | macOS  | 109     | 35 %             |
| pr-validation   | Linux  | 244     | 8 %              |
| ci-desktop      | Linux  | 61      | 2 %              |
| release-please  | Linux  | 53      | 2 %              |
| customizer-test | Linux  | 35      | 1 %              |

macOS bills at 10× Linux, which is why 109 minutes outweighs 244.

September run counts: **PR Validation 46** (`pull_request`), **Desktop CI 35** (`pull_request`),
**release-please 14** (`push`).

## Per workflow: September, and the target trigger

Read the last column first: 🟡 means the target trigger is **not yet on `main`**.

| Workflow                | Sept runs | Sept trigger       | Target trigger                                                     | State                    |
| ----------------------- | --------- | ------------------ | ------------------------------------------------------------------ | ------------------------ |
| `ci-desktop.yml`        | 35        | `pull_request`     | `push: main` + `desktop-v*` tags + dispatch, path-filtered         | ✅ on `main` (ADR 0020)  |
| `customizer-test.yml`   | —         | `pull_request`     | deleted                                                            | ✅ on `main` (`0f9408f`) |
| `pr-integration.yml`    | 0         | `pull_request`     | unchanged: `pull_request`, path-filtered **and** variable-gated    | ✅ kept, justified below |
| `cache-cleanup.yml`     | —         | new                | `pull_request: closed`                                             | 🟡 PR #70                |
| `release-desktop.yml`   | 0         | `desktop-v*` tags  | trigger unchanged; publishing job gated on a Linux `verify` job    | 🟡 this stack            |
| `deploy-production.yml` | 0         | `push: production` | trigger unchanged; deploy job gated on a Linux `verify` job        | 🟡 this stack            |
| `release-candidate.yml` | —         | new                | `pull_request` (label-gated) + dispatch                            | 🟡 this stack            |
| `pr-validation.yml`     | 46        | `pull_request`     | `workflow_dispatch` only                                           | 🟡 this stack (last)     |
| `release-please.yml`    | 14        | `push: main`       | `workflow_dispatch` (stays paused); path filter ready to uncomment | 🟡 this stack            |

`pr-integration.yml` is the one `pull_request` trigger deliberately kept. It runs API integration
tests against a **real Neon branch**, which the pre-push hook cannot do, and it is doubly gated: a
`paths` filter on `apps/server-hono` and the four packages it uses, plus
`if: vars.RUN_INTEGRATION_TESTS == 'true'`, which is not set. A job skipped by a job-level `if:`
allocates no runner, so its current cost is zero — which is also why it had 0 runs in September.

## What the measurement found that the plan did not expect

Following the hub's rule to open the job at step level rather than trust workflow totals. Run
`36086727668` (`Validate PR`, last green before the change, 106 s):

| Step                     | Time | Share    |
| ------------------------ | ---- | -------- |
| Verify                   | 81 s | **76 %** |
| Install dependencies     | 12 s | 11 %     |
| Setup (job/checkout/bun) | 5 s  | 5 %      |

Inside `Verify`: `turbo run check-types` 42.2 s (0 of 11 tasks cached), `turbo run build` 32.6 s
(0 of 10 cached), `oxfmt --check` 5.9 s, `oxlint` 0.2 s. **The two turbo invocations are 92 % of
`verify` and 71 % of the job, and no `actions/cache` step existed in that workflow.** The cheap fix
was a cache, not a trigger change — the trigger change is separate and additional.

## One `verify`, tests included

ADR 0020 had taken the tests out of `bun run verify` so the per-PR job would be cheap. Once
`pr-validation.yml` stopped running per PR there was nothing left to make cheap, and the split was
costing a second definition of "verified": the release gates had to bolt a `test:desktop` step on
themselves, which is a shape that drifts.

`verify` is now lint + format check + package builds + type checks + `turbo run test`, the same
shape as kaipu's. Measured on the owner's machine, 2026-09-24:

|                           | Cold (`.turbo/cache` removed) | Warm                         |
| ------------------------- | ----------------------------- | ---------------------------- |
| `bun run verify`          | **19.0 s**                    | **3.6 s** (`>>> FULL TURBO`) |
| of which `turbo run test` | 8.3 s, 7 tasks                | 0.13 s, 7 of 7 cached        |

So the local gate got the tests back for about 8 seconds cold and nothing warm. `pre-push` drops its
separate `affected-tests` job; it was only ever a workaround for tests being absent from `verify`.

## Cache budget

The Actions cache is free but capped at **10 GB per repository**. Measured 2026-09-24, before any
change: **56 entries, 9,189 MB — 92 % of the ceiling**, of which **50 entries / 8,077 MB belonged to
already-closed PRs**. A `pull_request` run scopes its caches to `refs/pull/<n>/merge`, which
outlives the head branch, so merging with `--delete-branch` leaves them behind.

After the one-time backfill deletion (PR #70): **6 entries, 1,111 MB — 11 %**. `cache-cleanup.yml`
keeps it there by deleting a closed PR's caches **by id, filtered on the ref** (never by key; keys
repeat across refs). No cache key in this repository contains `github.sha`, so the per-SHA leak
described in the hub was never present.

## Cost arithmetic of this pass

Per PR push, in quota units (Linux 1×, one unit per job, rounded up). This is arithmetic from the
measured per-job cost, not an observed bill:

|                                         | Before this pass | After |
| --------------------------------------- | ---------------- | ----- |
| `Validate PR`                           | 2                | 0     |
| `Release candidate verified` (gate job) | 0                | 1     |
| **Total per PR push**                   | **2**            | **1** |

Plus one unit per **PR close** for `cache-cleanup.yml`, which buys cache protection rather than
minutes. At the September rate of roughly 25 closes a month that is ~25 units against a 2,000 quota.

## Owner actions — not done by any PR

These are account- or repository-level settings. Listed for the owner to do by hand:

1. **Settings → Actions → General → Workflow permissions:** turn on _Allow GitHub Actions to create
   and approve pull requests_. Without it `release-please` completes all its work and then fails on
   `POST /pulls` — that is what produced 36 failed runs in September. Alternatively, supply a
   `RELEASE_PLEASE_TOKEN` fine-grained PAT (Contents + Pull requests, read/write) in an environment,
   which is how kaipu-record-monorepo does it.
2. **Settings → Billing:** confirm the spending limit is non-zero, and that the 90 % / 100 % usage
   notifications are on. The REST API cannot read either.
3. ~~**The ruleset on `main`.**~~ **Done 2026-09-24**, applied with `gh` once
   `release-candidate.yml` was on `main` and its check had reported. Ruleset id `23978565`,
   name `main release`, target `branch`, enforcement `active`, no bypass actors: blocks deletion,
   blocks non-fast-forward, and requires the check `Release candidate verified` pinned to the
   GitHub Actions app (`integration_id: 15368`), `strict: false`. Byte-for-byte the same shape as
   kaipu-record-monorepo's `main release` (id `23974690`).

   Deliberately absent: no "require a pull request before merging", and `Validate PR` is **not**
   required — it is the retired check, and kaipu does not require it either.

   Inspect or reverse it with:

   ```bash
   gh api repos/csdev19/invisible-assistant/rulesets/23978565
   gh api -X DELETE repos/csdev19/invisible-assistant/rulesets/23978565   # to reverse
   ```

   **Consequence on arrival:** a PR whose head commit predates `release-candidate.yml` on `main`
   has no `Release candidate verified` status, and GitHub treats a required-but-absent check as
   perpetually pending — so it cannot merge until it pushes once. That was true of #51, #47, #45
   and #38 when the ruleset was created. One commit, rebase or `--allow-empty` push each fixes it.

4. **The `production` and `testing` environments.** **Done 2026-09-24** with
   `gh api -X PUT repos/csdev19/invisible-assistant/environments/<name>`. Both exist with **no
   protection rules and no branch policy**, matching kaipu's `production`, so neither gates or
   pauses a run. `release-desktop.yml` and `deploy-production.yml` declare `environment:
production`; `pr-integration.yml` declares `testing`. A job only sees an environment's secrets
   when it declares that environment, which is where the signing and Cloudflare secrets belong.

## Next step

**Measure October from the account-level usage export**, not from this repository's REST API. Due
around 2026-11-01, once a full month has run under the new triggers.

- Export Settings → Billing → Usage → the detailed CSV, and archive it beside kaipu's
  `2026-09-baseline` directory as a dated sibling.
- Compare this repository's share of the account total against the 47 % above, per workflow.
- Note that `/actions/runs/{id}/timing` returns 0 billable on this account, so per-run figures have
  to be computed from job durations, rounded up per job, times the runner multiplier.

Two dated items from the previous pass also remain open and are tracked in
[`ci-minutes-audit.md`](./ci-minutes-audit.md): the repository-level re-measure (around
2026-10-08) and the `ubuntu-latest` → Ubuntu 26 migration on 2026-10-19.
