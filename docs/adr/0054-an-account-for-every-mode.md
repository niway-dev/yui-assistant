# ADR 0054 — Every mode requires an account

- **Status:** proposed; not implemented. Onboarding v2 on `main` still lets Local and BYOC continue
  without signing in ("Private · no account").
- **Date:** 2026-10-18
- **Supersedes in part:** [ADR-0051](0051-desktop-account-via-browser-sign-in.md) — its premise that
  "Local and own-key (BYOC) never need one". Its browser flow, PKCE, device-code fallback and
  Keychain storage stand.
  [ADR-0046](0046-website-accounts-on-better-auth-and-neon.md) — its email magic link as a sign-in
  method, and Apple as a provider for Yui's desktop sign-in.
- **Relates to:** [ADR-0053](0053-launch-pricing-and-question-allowance.md) (one trial per
  account), `docs/specs/2026-10-18-yui-pricing-design.md`.

## Context

The Cloud trial is one per account, and the plan, trial and balance all live on the account. When
Local and BYOC skip sign-in, a user who starts on Local and later tries Cloud meets the account for
the first time in the middle of a decision, and the app cannot tell a returning user from a new one.
The owner chose a single entry: sign in first, then choose where answers run.

## Decision

1. **Sign-in is required for every mode** (Local, BYOC, Cloud) and comes before the Answers step of
   onboarding.
2. **The account only carries the plan, the trial and the balance.** In Local and BYOC no audio,
   transcript, screenshot or answer reaches Yui's servers. API keys stay in the macOS Keychain and
   are never synced.
3. **Methods:** Google, GitHub, or a 6-digit code sent by email. No magic link.
4. **Flow:** unchanged from ADR-0051 — the browser at `yui.app/auth/desktop` with PKCE, back on
   `yui://auth/callback`, device code as fallback, token in the Keychain.

## Alternatives rejected

- **Sign-in only for Cloud** (ADR-0051): the trial cannot be tied to a person before they try Cloud,
  and the account appears mid-decision.
- **Magic link:** fails when the email is opened on another device than the Mac; a code typed on the
  website does not.
- **Anonymous device identity for the trial:** trivially reset by reinstalling, and cannot follow a
  user to a second Mac.

## Consequences

- Free users must create an account before first use; some will leave at that step. Measure the
  drop-off at sign-in.
- Local and BYOC stop working without an account; the offline behaviour of a signed-in Mac whose
  refresh fails must be decided before shipping (open in the business sign-in page).
- `apps/server-hono` needs GitHub and an email-code method; better-auth's `emailOTP` plugin is the
  candidate (not verified here).
- The onboarding flow page and the Local card copy change when this is implemented.

## Non-goals

- Implementing the server methods or the real desktop adapter.
- Collecting any call data for free users.

## What would reopen this

- Sign-in drop-off for Local/BYOC is large enough to outweigh the trial's protection.
- A privacy requirement forbids an account for local-only use.

## Amendment (2026-10-18)

- **Website domain:** `yui.app/auth/desktop` reads `askyui.app/auth/desktop`; the website domain is
  `askyui.app`. The `yui://auth/callback` deep link is unchanged.
