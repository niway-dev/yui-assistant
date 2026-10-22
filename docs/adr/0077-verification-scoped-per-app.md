# ADR 0077 — Verification is scoped per app and per change

- **Status:** accepted (2026-10-22, owner decision: "no hay razon para verificar todo si estamos
  seccionando las apps … quiero que api y web tengan cosas separadas … me dio una pereza horrible
  tener que correr todo todo el tiempo si no hay cambios"). Implemented on
  `ci/split-verify-per-app`; no release has run through the scoped gates yet.
- **Date:** 2026-10-22
- **Amends:** [ADR 0021](0021-local-first-verification-with-cloud-release-gates.md) — decision 2
  ("`bun run verify` is the only definition of verified") and the pre-push half of decision 3 are
  superseded. Decision 1 (a gate on the shipped SHA in every publishing workflow) stays.
- **Relates to:** [ADR 0057](0057-release-units-desktop-and-web-api.md) (the two release units).

## Context

ADR 0057 split shipping into two release units, `desktop` and `web-api`, but both release gates
and the pre-push hook still ran one `bun run verify` over every workspace. On 2026-10-22 the
`web-api-v0.4.0` deploy (run 39826037912) was stopped by a timing-dependent desktop test
(`transcription-service.test.ts`, fixed in #261). Nothing in that test could affect askyui.app,
yet the landing's download button and copy stayed unpublished. Locally, every push paid for the
whole desktop suite even when the branch only changed web copy or docs.

## Decision

1. **One verify script per scope**, all in the root `package.json`:
   - `verify:shared` — lint, format check, `bun test ./scripts/`, the answering-registry doc check.
     Repo-wide and deterministic.
   - `verify:web`, `verify:api`, `verify:desktop` — build the app's workspace dependencies
     (`turbo --filter='<app>^...'`), then type-check and test the app and those dependencies
     (`--filter='<app>...'`). A shared package such as `i18n` or `domain` is tested by every
     scope whose app depends on it.
   - `verify` — everything, as before. Used by `PR Validation` and on demand.
2. **Each release gate checks only its own unit.** `deploy-web-api.yml` runs `shared`, `api` and
   `web` as three parallel matrix jobs; `release-desktop.yml` runs `shared` and `desktop`. The
   publishing job still `needs:` all of them.
3. **Pre-push runs `verify:changed`:** `verify:shared`, the package builds, then type checks and
   tests for the workspaces changed since `origin/main` and their dependents
   (`--filter='...[origin/main]'`). A docs-only branch runs no workspace tests; a change to the
   root `package.json` runs all of them.

## Alternatives rejected

- **Keep one `verify` and make the tests less flaky.** Necessary anyway (#261), but it leaves a
  desktop regression able to block a web deploy, and the reverse.
- **Scope lint and format too.** They take seconds, cannot be flaky and are already enforced at
  commit time; per-app paths would add configuration for no gain.
- **`turbo --affected` instead of `...[origin/main]`.** It would likely work too; the explicit
  filter was already the repository's spelling (the former `test:affected`) and was checked here.

## Consequences

- A web-only change can no longer be blocked by the desktop suite, and the reverse.
- A change to a shared package that breaks the other app is caught by pre-push (that app is a
  dependent), and otherwise only at that app's next release gate. Dispatch `PR Validation` when a
  shared package changes in a risky way.
- `verify:changed` depends on how fresh the local `origin/main` is; a stale ref runs more, never
  less.
- `test:affected` is removed; `verify:changed` replaces it.

## Non-goals

- Running anything on `pull_request` again (ADR 0021 decision 4 stands).
- Scoping `PR Validation`; it stays the one full check.

## Reopen condition

A regression in one app ships because only another app's scope ran — for example a shared package
change that `...[origin/main]` did not mark as affected.
