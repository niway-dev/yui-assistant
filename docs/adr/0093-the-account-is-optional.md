# ADR 0093 — The desktop account is optional

- **Status:** accepted by the owner and implemented in `apps/desktop` (2026-12-30). Not verified
  live in a packaged build. **Superseded in part by [ADR-0095](0095-free-sessions-before-a-license.md)
  (2026-12-30):** decision 3 (nothing is counted; no local allowance) no longer holds. Decision 2
  stands. Decision 1 stands for launching and screens, not for asking Yui after the 3 local
  sessions.
- **Date:** 2026-12-30
- **Supersedes in part:** [ADR-0054](0054-an-account-for-every-mode.md), its decision 1 (sign-in is
  required for every mode and comes before onboarding). Its decisions 2–4 stand.
- **Replaces a proposal:** the free allowance of three useful sessions before sign-in, designed on
  2026-11-05 in [the design PR](https://github.com/csdev19/invisible-assistant/pull/347) and never
  built.
- **Relates to:** [ADR-0059](0059-desktop-sign-in-uses-better-auth-electron.md) (the sign-in flow,
  unchanged), [ADR-0066](0066-visible-in-screen-share-is-a-product-mode.md) (first-run visibility),
  [ADR-0075](0075-software-license-and-five-useful-session-trial.md) (the future account trial).

## Context

ADR-0054 put the account first so a Cloud trial could be tied to a person. Cloud does not exist, the
account trial is not built, and a signed-in person has unlimited use during early access. The account
unlocks nothing in the desktop app, and it stands between a new person and their first answer.

## Decision

1. **No screen, window or action in the desktop app requires an account.** A launch opens the
   setup wizard until setup is finished or skipped ("Set up later"), and Home after that.
2. **Signing in is optional and lives in Settings › Account**, with the same browser flow, paste-code
   path and failures as before. Signing out stays on that page.
3. **Nothing is counted or limited without an account.** There is no local allowance.

## Alternatives rejected

- **Three useful sessions, then an account** (the 2026-11-05 design): it needs a ledger, an access
  policy in main and a new gate, to protect an account that unlocks nothing today. The desktop has no
  telemetry, so its result could be measured only in part.
- **Keep the welcome screen with a "Skip" button:** it still puts a decision about accounts before
  the first answer.

## Consequences

- Yui no longer learns who uses the desktop app unless they choose to sign in.
- A limit or a paid mode added later will feel like something taken away; it needs its own notice.
- The five-session trial of ADR-0075 is per account, so building it means deciding again when the
  account is asked for.

## What would reopen this

- Cloud answers, the account trial or billing ship, and a mode needs to know who the person is.

## Amendment (2026-12-30)

**Decision 3 is superseded by [ADR-0095](0095-free-sessions-before-a-license.md).** The desktop now
has a policy for 3 free sessions per Mac without an account and then 5 per account, spent locally
first. At this point it is **policy only, not wired**: the pure policy and ledger store exist, but
no screen, IPC, API or answer path calls them, so the app still counts and limits nothing. The
optional sign-in in Settings › Account (2) stands. The no-gate decision (1) stands for launching and
screens; once the desktop is wired, asking Yui after the 3 local sessions will need an account.

Later on 2026-12-30, step 03 wired the desktop main process: after the 3 local sessions, asking
Yui while signed out is refused with `sign-in-required` (Ask/Explain, live Recap and manual
History actions), while automatic digests and recaps are never checked and launching, Settings,
History, export and continuing a call stay reachable. Still absent: any screen showing counts,
the gate or the notice (step 04), and the server claim endpoint (step 02).
