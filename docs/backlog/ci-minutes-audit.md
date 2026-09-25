# CI minutes audit

**Status:** implemented. PR #68 merged on 2026-09-24 (`522b17d`), and the decision is recorded in
ADR-0020. The first runs after the merge were measured; see "Measured after the change" below.

**Measured:** 2026-09-24, over the 30 days from 2026-08-25 (174 workflow runs, 233 jobs), via the
REST API. Reading the API does not consume Actions minutes.

The rules this audit applies live in the general-knowledge hub and are not restated here:

- [monorepos/ci-runner-cost.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/ci-runner-cost.md):
  the cost model (`runs × minutes × multiplier`), the escalation ladder, and the platform-gate trap.
- [conventions/ci-cd-pipeline-strategy.md](https://github.com/csdev19/general-knowledge/blob/main/conventions/ci-cd-pipeline-strategy.md):
  one `verify` gate, tiered checks, pre-push as the free tier.
- [desktop/native-dependencies.md](https://github.com/csdev19/general-knowledge/blob/main/desktop/native-dependencies.md):
  no `postinstall` that compiles or downloads.

This document records only this repository's numbers and the decisions they lead to.

## How the numbers were computed

- **Billed minutes** = each job's `completed_at − started_at`, rounded up to the whole minute
  (GitHub bills per job, rounded up). The `/runs/{id}/timing` endpoint returns `0` billable on this
  account for every run, so it could not be used.
- **Quota units** = billed minutes × the hub's multipliers: Linux 1×, Windows 1.67×, macOS 10.3×.
  The account quota is 2,000 units a month.
- **Per-run figures** use only the green runs since the 2026-09-19 Desktop CI split, which is the
  current shape of the pipeline (n = 15–20 per job).

The commands to reproduce this are at the end of the document.

## Workflow inventory

| Workflow                | Trigger                                       | `paths`                                                | `concurrency`      | Runner(s)                         | Wall time, last 5 green         | Runs in 30 days | Billed min | Quota units |
| ----------------------- | --------------------------------------------- | ------------------------------------------------------ | ------------------ | --------------------------------- | ------------------------------- | --------------- | ---------- | ----------- |
| `ci-desktop.yml`        | `pull_request` → `main`                       | `apps/desktop/**`, **`packages/**`**, `bun.lock`, self | cancel-in-progress | ubuntu (verify) + **macos** (E2E) | 3.2 / 3.4 / 3.8 / 3.4 / 3.3 min | 63              | 187        | **1,209**   |
| `pr-validation.yml`     | `pull_request` → `main`                       | none (universal)                                       | cancel-in-progress | ubuntu                            | 4.1 / 4.1 / 3.3 / 3.6 / 3.9 min | 69              | 249        | 249         |
| `release-please.yml`    | `workflow_dispatch` (`push: main` paused)     | —                                                      | none               | ubuntu                            | — (35 of 36 runs failed)        | 36              | 53         | 53          |
| Customizer Test         | removed on 2026-09-21 (`0f9408f`)             | —                                                      | —                  | ubuntu                            | — (5 of 5 runs failed)          | 5               | 35         | 35          |
| `pr-integration.yml`    | `pull_request`, opt-in by repository variable | server-hono + domain/application/infra-db/infra-auth   | cancel-in-progress | ubuntu                            | — (skipped, inert)              | 1               | 0          | 0           |
| `deploy-production.yml` | `push: production`                            | —                                                      | none               | ubuntu                            | —                               | 0               | 0          | 0           |
| `release-desktop.yml`   | `desktop-v*.*.*` tag, `workflow_dispatch`     | —                                                      | cancel-in-progress | **macos** (signing, notarisation) | —                               | 0               | 0          | 0           |
| **Total**               |                                               |                                                        |                    |                                   |                                 | **174**         |            | **1,546**   |

Desktop CI's 1,209 units break down as 961 before the 2026-09-19 split (45 macOS jobs, which ran
test + build + E2E together) and 249 after it (5 days). release-please and the Customizer are
already fixed; together they wasted 88 units in this window and cost nothing going forward.

### Per job, current shape

| Job                                       | Runner        | Median wall | Mean billed | Units per run |
| ----------------------------------------- | ------------- | ----------- | ----------- | ------------- |
| PR Validation, `Validate PR`              | ubuntu-latest | 3.76 min    | 4.05 min    | 4.05          |
| Desktop CI, `Type-check, test & build`    | ubuntu-latest | 2.43 min    | 3.00 min    | 3.00          |
| Desktop CI, `E2E (Playwright, built app)` | macos-latest  | 0.82 min    | 1.27 min    | **13.1**      |

A PR push that touches desktop paths costs **≈ 20.2 units**. The E2E smoke is 65% of that, although
it runs for under a minute. A push that touches no desktop path costs ≈ 4.05 units.

Where the time goes (seconds, typical green run):

- **PR Validation:** install 15–22, lint ≤ 1, format check 6–8, build packages 28–37, type check
  34–48, **test 80–107**, build web-hono 14–17, build server-hono ≤ 1.
- **Desktop CI verify:** install 8–25, **test 78–102**, build 17–23.
- **Desktop CI E2E (macOS):** install 5–12, build 7–10, E2E 11–16, bun cache save 1–18.

### Frequency

- 40 PR branches in the window. **1.5–2.0 runs per PR**: 1.85 before the split and 1.5 after it for
  PR Validation, and 1.96 and 1.64 for Desktop CI.
- 53 first-parent commits landed on `main`. **47 of them** touched a path Desktop CI watches, and all
  47 touched a path desktop actually consumes.

## Findings

### F1. The macOS job runs a platform-independent spec

`ci-desktop.yml` justifies `macos-latest` for E2E like this: "several specs gate on the platform and
would silently skip rather than fail elsewhere (`capture`, `transcription-replay`,
`credentials-safe-storage`)". **CI never runs those specs.** `test:e2e` is
`bun run build && playwright test e2e/app.spec.ts`, and `app.spec.ts` contains no
`process.platform`, `test.skip`, `skipIf` or `darwin` gate. It asserts four things: the main window
opens, `require` is undefined, `process` is undefined, and one typed IPC call returns a version.
All four hold on any OS.

The gated specs are only reachable through `test:e2e:capture`, `test:e2e:transcription`,
`test:e2e:credentials`, `test:e2e:local` and `test:e2e:overlay`, and no workflow calls any of them.

Evidence that the smoke runs on Linux: before 2026-09-04 the matrix had an `ubuntu-latest` leg that
ran this same spec under `xvfb-run`. It passed 3 of 3 times. The `xvfb` and
`playwright install-deps` steps are still in the workflow, gated on the matrix value.

Moving the spec to Linux therefore loses one signal and no assertion: "the built app launches on
macOS". That signal belongs to the release path (F7), not to every PR push.

### F2. The desktop test suite runs twice per PR push

`pr-validation.yml` runs `bun run test` (`turbo run test` across all packages, desktop included).
`ci-desktop.yml` runs `bun run test` in `apps/desktop` again. The desktop suite is the slowest step
in both workflows (78–107 s), so every desktop PR push pays for it twice. This is the hub's
"same suite owned by two workflows" smell.

### F3. `verify` does not match the hub's contract, and pre-push is half-inverted

| Gate                  | lint | format check | build shared packages | check-types | tests        | build apps |
| --------------------- | ---- | ------------ | --------------------- | ----------- | ------------ | ---------- |
| root `verify` today   | ✓    | ✓            | —                     | ✓           | **all**      | —          |
| husky `pre-push`      | ✓    | ✓            | —                     | ✓           | all          | —          |
| PR Validation         | ✓    | ✓            | ✓                     | ✓           | all          | ✓          |
| hub contract `verify` | ✓    | ✓            | ✓                     | ✓           | **none**     | —          |
| hub `pre-push`        | ✓    | ✓            | ✓                     | ✓           | **affected** | —          |

- `verify` has no package build. `check-types` passes locally only because `packages/web-ui/dist`
  is already on disk. On a fresh clone the hook fails with "Cannot find module", which is the
  CLAUDE.md gotcha. A bundling break surfaces only in the paid tier.
- Pre-push runs the whole test suite on every push, not the affected packages. That is slower than
  it needs to be, which is what makes a hook get bypassed.
- The PR workflow calls the steps one by one instead of `bun run verify`, so "green" is defined in
  two places.
- The hooks are husky + lint-staged (`.husky/pre-commit` runs `lint-staged` and `.husky/pre-push`
  runs `bun run verify`), not lefthook.

### F4. `packages/**` fans unrelated package changes out to the macOS job

Desktop consumes exactly `@invisible-assistant/i18n`, `@invisible-assistant/overlay-core` and
`@invisible-assistant/tokens`, all as devDependencies. None of the three depends on another
workspace package, and desktop's tsconfigs extend `@electron-toolkit/tsconfig`, not
`packages/config`. The `packages/**` glob also fires Desktop CI for `domain`, `application`,
`infra-*`, `web-ui` and `config`.

The measured impact is small: 1 of 53 commits on `main` touched `packages/` without also touching a
desktop-consumed path. This is the same conclusion the workflow header reached for September, and it
is still true.

### F5. Moving Desktop CI to `push: main` saves little

The header of `ci-desktop.yml` already rejects this move (2026-09-19), and today's data agrees:
1.64 runs per PR against 47 of 53 commits on `main` matching the filter. The switch cuts about 25% of
Desktop CI runs and gives up the pre-merge signal. After F1's fix it is worth ≈ 80 units a month
(C5 below). **This conflicts with the playbook step "per-app test/E2E workflows move down the
ladder"**, so it is listed as an open decision, not a default.

### F6. `postinstall` downloads, but compiles nothing

- Root: `"postinstall": "turbo run postinstall -F desktop"`.
- `apps/desktop`: `"postinstall": "install-electron && electron-builder install-app-deps"`.

`install-electron` downloads the Electron 44.1.1 binary. `install-app-deps` runs `@electron/rebuild`
over desktop's `dependencies`, and none of them is a native module: ADR-0001 chose `node:sqlite`
precisely to avoid one. In the latest PR Validation run the whole postinstall took about 1 s, so
**this costs no measurable minutes**. It is still a lifecycle script that downloads on every
`bun install`, including in `deploy-production.yml` and in the web and API jobs, which never launch
Electron. The native-dependencies doc says to remove it. That is hygiene and supply-chain posture,
not cost.

`electron-builder.yml` already sets `npmRebuild: false`.

### F7. Other observations

- **The quota block is confirmed, not a branch bug.** On 2026-09-19 at 05:48, PR Validation and
  Desktop CI each failed in 2–3 s with zero steps. Their check-run annotation reads: "The job was not
  started because recent account payments have failed or your spending limit needs to be
  increased." The same annotation warns that `ubuntu-latest` migrates to **Ubuntu 26 on
  2026-10-19**. The `xvfb` and `playwright install-deps` steps are the ones most likely to notice.
- **Duplicate build in the E2E job.** The workflow runs `bun run build` and then `test:e2e`, which
  runs `bun run build` again (7–10 s on macOS at 10.3×).
- **No macOS launch smoke on the release path.** `release-desktop.yml` builds, signs and notarises,
  but never launches the app. If F1 moves the smoke to Linux, this is where a macOS launch check
  belongs (hub ladder, rung 5).
- **Spending limit and usage notifications.** The API cannot show these; the account owner has to
  check them in Billing (hub checklist).
- **No turbo cache in CI.** The hub lists it as a lever. It should be measured after the cuts below
  land, not before.

## Cuts, ordered by units saved per unit of risk

Projections assume the 30-day volume: about 69 PR pushes, 63 of them desktop-touching, and 47
desktop-touching commits on `main`. Linux E2E time is an **estimate** (about 2 billed minutes,
including `apt-get install xvfb` and `playwright install-deps`). The first run after the change
should confirm it.

| #      | Cut                                                                                                                                                                                                                                                                                                                                     | Units saved / month  | Risk                                                                                                                                                                                                                                           | Depends on |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **C1** | Move the E2E smoke from `macos-latest` to `ubuntu-latest` (steps already exist). Correct the header's platform-gate claim. Drop the duplicate Build step.                                                                                                                                                                               | **≈ 700**            | Low. The spec has no platform gate, and the Linux leg passed 3/3. Lost: the per-PR macOS launch signal (C6 restores it at release).                                                                                                            | —          |
| **C2** | Reshape `verify` to the hub contract (lint + format check + `turbo run build --filter='@invisible-assistant/*'` + `turbo run check-types`, no tests). Pre-push runs `verify` + `turbo run test --filter='...[origin/main]'`. **Reversed by ADR 0021 decision 2:** `verify` ends with `turbo run test` and pre-push runs `verify` alone. | 0 directly (enabler) | Low. A local hook can be bypassed; the PR `verify` backstop covers that.                                                                                                                                                                       | —          |
| **C3** | PR Validation runs `bun run verify` only: drop `Test`, `Build app` and `Build backend` from the PR path. One owner per suite: desktop tests live in Desktop CI.                                                                                                                                                                         | ≈ 140                | Low–medium. Tests for `domain`, `application`, `web-ui`, `i18n`, `tokens` and `overlay-core` leave CI entirely and rely on the pre-push affected tests. The web-hono and server-hono builds leave the PR path; both apps are inert (ADR-0003). | C2         |
| **C4** | Narrow Desktop CI `paths` from `packages/**` to `packages/{i18n,overlay-core,tokens}/**`, with a header note to extend it when desktop gains a workspace dependency.                                                                                                                                                                    | ≈ 5–15               | Low today. Drift risk if a new consumer is added and the filter is not updated.                                                                                                                                                                | —          |
| **C5** | Move Desktop CI (test + build + E2E) from `pull_request` to `push: main` and `desktop-v*` tags (ladder rung 3).                                                                                                                                                                                                                         | ≈ 80 (after C1)      | Medium. Loses the pre-merge desktop signal, and a red `main` needs a named owner and a notification (hub). Reverses a recorded decision.                                                                                                       | C1, C2     |
| **C6** | Add a macOS launch smoke to `release-desktop.yml` (the built app opens), so the signal C1 removes from PRs is kept at release.                                                                                                                                                                                                          | −1 to −2 per release | Low. Adds cost only on release.                                                                                                                                                                                                                | C1         |
| **C7** | Replace `postinstall` with an explicit `setup:electron` script plus a doctor check that the Electron binary is present. Drop the no-op `install-app-deps`.                                                                                                                                                                              | ≈ 0                  | Low–medium. Every dev, E2E and packaging path must call the script, and the unit suite must be checked for a runtime `require('electron')`.                                                                                                    | —          |

**Before and after, per desktop-touching PR push** (units):

| Shape       | PR Validation | Desktop CI verify       | Desktop CI E2E          | Total                                |
| ----------- | ------------- | ----------------------- | ----------------------- | ------------------------------------ |
| Today       | 4.05          | 3.0                     | 13.1 (macOS)            | **≈ 20.2**                           |
| After C1–C4 | ≈ 2 (verify)  | 3.0                     | ≈ 2 (Linux)             | **≈ 7**                              |
| After C1–C5 | ≈ 2 (verify)  | 0 on PR (≈ 3 per merge) | 0 on PR (≈ 2 per merge) | **≈ 2** per push, plus ≈ 5 per merge |

**Projected monthly:** about 1,290 units today (65% of the quota) against about 450 after C1–C4, or
about 375 with C5 as well.

## Measured after the change

Measured on the first green runs, 2026-09-24:

| Run                                    | Wall  | Billed | Units | Before                  |
| -------------------------------------- | ----- | ------ | ----- | ----------------------- |
| PR Validation (`verify` only), PR push | 97 s  | 2 min  | 2     | 4.05                    |
| Desktop CI on `push: main`, Linux E2E  | 191 s | 4 min  | 4     | 16.1 (on every PR push) |

Of Desktop CI's 191 s, 106 s are `Test`, 27 s `playwright install-deps`, and 27 s build + E2E.

**A desktop PR push now costs 2 units, down from about 20.2, plus 4 per desktop-touching merge.**
At the 30-day volume (about 69 PR pushes and 47 desktop merges) that is about 330 units a month,
against about 1,290 before. Re-measure after one to two weeks of normal work, with the commands
under "Reproduce", to confirm it.

## Decisions (resolved 2026-09-24)

The owner decided to apply everything the playbook says:

- C1–C5 and C7 are implemented in #68.
- **C5 is accepted:** Desktop CI moves to `push: main` and tags, with the owner as the named owner
  of a red run.
- The repository moves to **lefthook**.
- **C6 is not done.** The playbook does not ask for it, so CI no longer launches the app on macOS.
- The E2E job stays on **`ubuntu-latest`**, not pinned. The Ubuntu 26 migration is a watch item.

The questions as they were first raised:

1. **C5, `push: main` for Desktop CI.** The playbook asks for it. The data says it is worth about
   80 units a month once C1 lands, and it reverses the 2026-09-19 decision recorded in
   `ci-desktop.yml`. Recommendation: apply C1–C4 first and reconsider C5 only if the month after
   still runs above about 30% of the quota. If C5 goes in anyway, it needs a named owner for a red
   `main`.
2. **Hook tool.** The playbook says lefthook, and the repository uses husky + lint-staged. The hub
   accepts either. Recommendation: migrate to lefthook in the implementation PR, since it removes
   `prepare: husky` and keeps one config file. Keeping husky is also fine.
3. **C6, a macOS smoke at release.** Is a launch check on the release path wanted? Otherwise the
   macOS launch signal disappears from CI entirely until someone packages by hand.
4. **Ubuntu 26 (2026-10-19).** Pin the Linux E2E job to `ubuntu-24.04`, or stay on `ubuntu-latest`
   and fix the job if the migration breaks it?

## Non-goals

- Restoring the Windows or Linux matrix legs. That is a product decision, recorded in the
  `ci-desktop.yml` header.
- Running the platform-gated E2E specs in CI. They need real hardware, and capture exclusion is a
  manual checklist.
- Self-hosted runners and turbo remote cache. Reopen if the account still runs above about 50% of
  the quota after C1–C4.
- `release-please` and the Customizer workflow, which are already handled.

## Reproduce

```bash
R=csdev19/invisible-assistant
gh run list --repo $R --workflow=<file> --status=success --limit 5 --json startedAt,updatedAt
gh run list --repo $R --workflow=<file> --limit 100 --json createdAt
gh api --paginate "/repos/$R/actions/runs?per_page=100&created=>=2026-08-25"
gh api "/repos/$R/actions/runs/<run-id>/jobs?filter=all"          # per-job runner + duration
gh api "repos/$R/check-runs/<job-id>/annotations" --jq '.[].message'
grep -n "process.platform\|test.skip\|skipIf\|darwin" apps/desktop/e2e/app.spec.ts   # F1: empty
```
