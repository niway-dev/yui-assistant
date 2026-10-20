# ADR 0062 — The core E2E runs against the release build before signing

- **Status:** accepted (2026-10-20, owner request to fix PR #210 after ADR-0057 merged).
  Implemented on `ci/candidate-only-draft-ready`; the spec passes locally on macOS, the release
  step has not run on a GitHub runner.
- **Date:** 2026-10-20
- **Amends:** [ADR 0057](0057-release-units-desktop-and-web-api.md) — adds one step to the desktop
  release; its decision to retire the candidate tier and make Desktop CI manual stands.

## Context

ADR-0057 retired the release-candidate tier and made `ci-desktop.yml` manual, so the core E2E
(`e2e/app.spec.ts`) no longer ran anywhere by default. `release-desktop.yml` went verify → build →
sign → publish, and nothing opened the built app before it was signed. The spec had also been red
since #196: it waited for the sidebar shell, but a fresh profile now opens on the welcome screen.

PR #210 proposed fixing both inside a redesigned candidate tier. That tier no longer exists after
ADR-0057, so only the two parts that do not depend on it are kept here.

## Decision

1. **`e2e/app.spec.ts` finds the welcome screen** by its test id (`welcome-screen`) instead of the
   sidebar, so it matches what a fresh profile opens on.
2. **The release job runs it between build and signing**, on the macOS runner the release
   already uses: Build → Core E2E → Sign & notarize. A red E2E stops the release before anything
   is signed.
3. **No way to skip it.** #210 proposed a `skip_e2e` dispatch input as an escape hatch. It is not
   adopted: a release that needs it fixes the spec or the app and releases again.

## Alternatives rejected

- **#210's candidate tier on the release PR** (ready-for-review trigger, gate job as required
  check): superseded by ADR-0057, which removed the tier and the required check.
- **A `skip_e2e` escape hatch:** it turns a broken spec into a habit of signing untested builds.
- **A separate E2E job:** another runner start; a step on the release runner costs about a minute.

## Consequences

- A flaky E2E blocks a release until it is fixed. That is the intended trade-off.
- The E2E has not run on a GitHub macOS runner yet. A Keychain prompt (Safe Storage) is one known
  risk on a fresh profile; it did not appear on the owner's Mac.

## Non-goals

Running the E2E on PRs, the full desktop suite in the release, and Linux or Windows builds.

## Reopening condition

The step is red on a runner for reasons unrelated to the app on two consecutive releases.
