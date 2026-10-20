# ADR 0020 — CI tiers: `verify` on the PR, the desktop suite on `main`

- **Status:** accepted (2026-09-24, owner decision: "aplica todo lo que el playbook dice");
  implemented in PR #68 (merged 2026-09-24, `522b17d`). The first runs were measured at 2 units
  per PR push and 4 per desktop merge (`docs/backlog/ci-minutes-audit.md`).
- **Date:** 2026-09-24
- **Amended by:** ADR-0021 (decision 1, the per-PR gate, is superseded); [ADR-0061](0061-candidate-only-verification-with-core-e2e.md) (the desktop suite on `main` is manual only)

## Context

The account ran out of its GitHub Actions quota on 2026-09-19, and every job failed in 2–3 s with
zero steps ("The job was not started because recent account payments have failed or your spending
limit needs to be increased"). The quota is per account, so this one-app repository was starving
every other repository on it, including Kaipu Record, which has four apps.

The measurements are in [`docs/backlog/ci-minutes-audit.md`](../backlog/ci-minutes-audit.md). Over
30 days this repository used about 1,546 of the 2,000 monthly quota units. A desktop PR push cost
about 20.2 units, and 13.1 of those came from a single macOS E2E job that ran for 0.82 minutes at
the 10.3× macOS multiplier. That job ran a platform-independent spec (`e2e/app.spec.ts`). On top of
that, the desktop test suite ran twice per push, once in each workflow.

The rules applied are the hub's, and they are not restated here:

- [conventions/ci-cd-pipeline-strategy.md](https://github.com/csdev19/general-knowledge/blob/main/conventions/ci-cd-pipeline-strategy.md): one `verify` gate, and tiered checks.
- [monorepos/ci-runner-cost.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/ci-runner-cost.md): the runner multiplier, the escalation ladder, and the platform-gate trap.
- [desktop/native-dependencies.md](https://github.com/csdev19/general-knowledge/blob/main/desktop/native-dependencies.md): no `postinstall`.

## Decision

1. **`bun run verify`** is lint, format check, `turbo run build --filter='@invisible-assistant/*'`
   and `turbo run check-types`. It has **no tests**. Humans, agents and CI all run this same gate.

   > **Superseded by [ADR 0021](./0021-local-first-verification-with-cloud-release-gates.md),
   > decision 2 (2026-09-24).** `verify` now ends with `turbo run test`. Excluding the tests was
   > only worth it while `verify` ran on every PR push; ADR 0021 retired that trigger, so the
   > cheapness bought nothing while the split cost a second definition of "verified". The rest of
   > this ADR — the tiers, lefthook, and Desktop CI on `push: main` — stands.

2. **lefthook replaces husky and lint-staged.**
   - `pre-commit` formats and lints staged files.
   - `commit-msg` enforces Conventional Commits, which release-please parses.
   - `pre-push` runs `verify` and then `bun run test:affected`
     (`turbo run test --filter='...[origin/main]'`). That covers the changed packages and their
     dependents, so a change to `i18n`, `overlay-core` or `tokens` also runs desktop's suite.
3. **PR Validation runs `verify` only.** Tests and the web-hono and server-hono builds leave the PR
   path.
4. **Desktop CI moves to ladder rung 3**: `push: main`, `desktop-v*` tags and `workflow_dispatch`.
   It is one `ubuntu-latest` job that runs test, build and the E2E smoke under `xvfb`. Its `paths`
   filter watches `apps/desktop` plus the three packages desktop consumes, not `packages/**`. The
   owner of a red run is the repository owner, who merges every PR.
5. **macOS runs only signing and notarisation** (`release-desktop.yml`).
6. **No `postinstall`.** The Electron binary is fetched by `bun run setup:electron`, which the
   `dev`, `start` and `test:e2e*` scripts call explicitly. `doctor:electron`, also printed by
   `doctor:local`, reports a missing or stale binary against Electron's own `dist/version` stamp.
   `electron-builder install-app-deps` is dropped outright: desktop has no native module to rebuild
   (ADR-0001 chose `node:sqlite` to avoid one), and `npmRebuild: false` already covers packaging.

The projected cost is about 2 units per PR push plus about 5 per desktop-touching merge, down from
about 20.2 per push. That puts the month at roughly 375 units instead of 1,290.

## Alternatives rejected

- **Keep the E2E smoke on macOS and only gate it behind the Linux job.** That was the 2026-09-19
  shape. It kept 13.1 units per push for a spec with no platform gate.
- **Keep Desktop CI on `pull_request` and only move E2E to Linux.** That would cost about 7 units
  per PR push. The 2026-09-19 header rejected `push: main` because 36 of 38 merges matched the
  filter. That argument held while the job cost 16 units on macOS. After the Linux move the
  remaining difference is about 80 units a month, and the owner chose the playbook's tiering over
  keeping the pre-merge desktop signal. The local pre-push tests now carry that signal.
- **Keep husky.** The hub accepts it. lefthook was chosen because it keeps one config file, adds the
  `commit-msg` contract, and removes `prepare: husky` plus the lint-staged config block.
- **A `rebuild:native` script with its own stamp.** There is nothing native to rebuild. Electron's
  installer already writes the stamp the doctor needs.
- **Pin `ubuntu-24.04` ahead of the Ubuntu 26 migration on 2026-10-19.** The hub standardises on
  `ubuntu-latest`. If the `xvfb` or `install-deps` steps break after the migration, the fix is to
  update those steps, not to pin.

## Consequences

- **A desktop regression that the local hook missed** (a bypassed hook, or a push made before this
  lands) surfaces on `main` after merge, not on the PR. It is caught before the next merge only if
  the owner watches the notification.
- **Non-desktop package tests** (`domain`, `application`, `web-ui`) no longer run in CI at all. They
  run only locally, when affected. The Hono apps they belong to are inert (ADR-0003).
- **CI no longer launches the app on macOS.** Launch on macOS is checked by hand, as capture
  exclusion already is.
- **Existing clones switch over on their next `bun install`.** Husky left `core.hooksPath` pointing
  at `.husky/_`, and a plain `lefthook install` refuses to install while it is set, which fails
  `bun install`. So `prepare` is `lefthook install --reset-hooks-path`: it unsets that local
  setting and installs the hooks. Nobody has to remember a manual step. This is idempotent, and it
  also means a deliberate local `core.hooksPath` in this repository gets reset.
- **A fresh clone needs `bun run setup:electron`** (or any `dev`, `start` or `test:e2e*` script)
  before Electron launches. `bun install` no longer downloads roughly 100 MB.

## Non-goals

- Running the platform-gated E2E specs (`capture`, `transcription-replay`,
  `credentials-safe-storage`, `local-reasoning`, `overlay-acceptance`) in CI. They need real
  hardware.
- Restoring the Windows or Linux product legs. That happens when that platform work starts.
- A turbo cache in CI, self-hosted runners, and required status checks on `main`. Those are
  separate levers, to be measured or set after this lands.

## What would reopen this

- **More than about 2 reverts a month** on `main` caused by a failure Desktop CI would have caught
  pre-merge. Move Desktop CI back to `pull_request`.
- **A platform-gated spec added to CI.** It gets its own macOS job, with a guard test that fails off
  platform.
- **A native module added to desktop's `dependencies`.** Adopt the full `rebuild:native` + stamp
  pattern from the hub doc.

## Amendment (2026-10-16): decision 1 superseded, one extra step

ADR-0021 moved the per-PR enforcement point: `bun run verify` now runs every test
suite locally (lefthook pre-push) and the cloud gate sits at the release boundary,
so decision 1 as written no longer holds. The `main`/tag tier stands:
`.github/workflows/ci-desktop.yml` runs on push to `main` and `desktop-v*` tags, on
`ubuntu-latest`, and its job now has a `bun run test` step in `apps/desktop` before
the Playwright smoke.

## Amendment (2026-10-20): the desktop suite on `main` is manual only

[ADR-0061](0061-candidate-only-verification-with-core-e2e.md) retires `ci-desktop.yml`'s
`push: main` and tag triggers to `workflow_dispatch`. The same `verify`, build and E2E smoke now
run on the ready release candidate (`release-candidate.yml`), and the core E2E runs again on
macOS before signing.
