# ADR 0061 — Candidate-only verification, Draft → Ready, and a core E2E before signing

- **Status:** accepted (2026-10-20, owner instruction: "este repo es privado y quiero usarlo
  principalmente para firmar … validemos donde valga la pena y siempre tengamos como firmar",
  then "actualízalo ya" and "prueba lo core nada más"). Implemented in the PR that adds this
  file. The ordinary-PR path is exercised by that PR itself; the release-PR path and the macOS
  E2E step have **not run yet** — the first desktop release candidate is their first run.
- **Date:** 2026-10-20
- **Amends:** [ADR-0021](0021-local-first-verification-with-cloud-release-gates.md) (the label
  trigger; the release gate gains an E2E step) and
  [ADR-0020](0020-ci-tiers-verify-on-pr-desktop-suite-on-main.md) (decision 2, the desktop suite
  on `main`, is retired to manual dispatch).
- **Applies:** general-knowledge
  [monorepos/release-gated-verification.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/release-gated-verification.md),
  "A required check with candidate-only verification", and
  [monorepos/pr-checks.md](https://github.com/csdev19/general-knowledge/blob/main/monorepos/pr-checks.md),
  "Draft → Ready for review as the trigger". Prior art: kaipu-record-monorepo ADRs 0005, 0006
  and 0027.

## Context

This repository is private, so every runner minute is billed, macOS at about ten times Linux.
Its main job in CI is to build, sign and notarize the desktop app. Three things were wrong with
the pipeline as of 2026-10-19:

1. **The candidate tier used a `verify` label** as trigger and gate (`release-candidate.yml`).
   A label trigger also fires on release-please's own `autorelease: pending` / `autorelease:
tagged` labels, and `edited` was in the trigger list, which release-please fires in the same
   second it force-pushes. In kaipu the same shape started verifications after merge and
   reported skipped checks as passing.
2. **Nothing ran the built app before signing.** `release-desktop.yml` went `verify` (lint,
   types, unit tests) → build → sign → publish. A release could ship signed without the app
   ever having opened. Kaipu burnt desktop 0.8.0 the opposite way: its E2E ran only after the
   tag, failed, and left an empty published release.
3. **`ci-desktop.yml` ran on every desktop merge to `main` and on every tag**, a Linux build
   and E2E smoke each time, duplicating what the candidate and the release already check.

4. **That per-merge run had been red for 11 consecutive runs** (last green 2026-10-18, PR #173)
   and nobody acted on it. The cause: `e2e/app.spec.ts` waited for the sidebar shell, but since
   PR #196 a fresh profile opens on the welcome screen. Had the core E2E gated signing, every
   release would have been blocked by a stale test. This PR fixes the spec (it finds the welcome
   screen by test id) — red on `main` locally, green with the fix.

The 2026-10-19 test audit (`docs/audits/2026-10-19-test-audit.md`, not on `main` yet) found the
unit suite runs in 23.5 s locally, so the pre-push hook keeps running it.

## Decision

1. **Draft → Ready for review is the signal.** release-please opens its PR as a draft
   (`"draft-pull-request": true`). A draft runs nothing. Ready for review runs the candidate
   verification; each later revision re-runs it and cancels the superseded run. Converting back
   to draft cancels it. `labeled`, `unlabeled` and `edited` are not triggers.
2. **Only the release PR is verified.** Every other non-draft PR, stacked ones included, gets
   the required check `Release candidate verified` reported as a pass in seconds and runs no
   verifying job. There is no `branches:` filter, so the upper layers of a stack report too. The
   gate reports only from a decision: a pass for a non-candidate, or the candidate's `verify`
   verdict. Drafts and cancelled runs report nothing.
3. **Core E2E only: `e2e/app.spec.ts`.** It runs twice:
   - on the ready candidate, on Linux under xvfb, after `verify` (cheap; the spec has no
     platform gate);
   - in `release-desktop.yml`, on the macOS runner the release already uses, between `build`
     and `Sign & notarize`, against the exact build that gets signed.
     The platform-gated specs (capture, transcription replay, safeStorage, local reasoning,
     overlay acceptance) stay manual.
4. **Signing always has a way through.** `release-desktop.yml` takes a `skip_e2e` input on
   manual dispatch. `verify` still gates signing; only the E2E step is skipped, and the run
   carries a warning annotation. It is an exception for a red E2E that is not the app's fault.
5. **`ci-desktop.yml` is manual only** (`workflow_dispatch`), for a risky change that should be
   checked on a clean runner before merging.

## Alternatives rejected

- **Every non-draft PR runs `verify` and the E2E** (kaipu ADR 0010). Kaipu could afford it
  because public repositories get free runners, and it went back to candidate-only two weeks
  later anyway (kaipu ADR 0027: 234 s to a green check vs about 10 s). A private repository
  pays for every run.
- **Keep the `verify` label.** It works, but bots churn labels; the draft flag is a GitHub
  primitive that blocks merging on its own.
- **A separate classify job before the gate** (the hub's full shape). It earns its place when
  the classification has several outputs (docs-only, E2E needed). Here the only input is the
  head branch name, which the `if:` reads directly; one job fewer is one billed minute fewer on
  every ordinary PR. Revisit if a second output appears.
- **A separate macOS E2E job in the release.** A second macOS runner would rebuild everything.
  A step on the runner that signs costs about one extra minute.
- **The full E2E suite at the candidate.** The platform-gated specs self-skip on CI runners
  without OS grants, so they would bill minutes and prove nothing (hub rule R7).

## Consequences

- An ordinary PR waits a few seconds for its required check, and must be **ready for review**
  (not a draft) to get it. Open PRs as drafts while iterating and mark them ready to merge.
- A PR stacked and then retargeted onto `main` needs one push, or close and reopen, to report.
- `main` can be red between releases; a breakage surfaces on the release PR, possibly several
  merges after its cause. The pre-push hook (`bun run verify`, unit tests included) is the
  first defence; `ci-desktop.yml` by dispatch is the second.
- A release costs one extra macOS minute or so for the E2E step.

## Non-goals

- The e2e migration and unit-test pruning proposed in the 2026-10-19 audit. This ADR only sets
  where the core E2E runs.
- `pr-integration.yml` (server-hono against Neon) and `deploy-production.yml` are unchanged.
- No simulator script for the gate conditions in `verify` (the hub's step 5). The ordinary-PR
  path is checked live on the PR that adds this ADR; the release path on the first candidate.

## What would reopen this

- A release PR fails on a regression that takes more than one bisect to place.
- A second person merges regularly, or the repository goes public with outside contributors.
- The core E2E flakes on the macOS runner more than once a month, so `skip_e2e` stops being an
  exception.
