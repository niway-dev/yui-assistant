# ADR 0054 — Every mode requires an account

- **Status:** accepted by the owner on 2026-10-19. Decision 1 is implemented in the desktop UI
  (a welcome and sign-in screen before onboarding) against the simulated account adapter; nothing
  has run against a real server, and decisions 2–4's server and Keychain work is not built.
  GitHub (decision 3) is built on the website, not yet run against GitHub (2026-10-19 amendment).
  **Superseded in part by [ADR-0093](0093-the-account-is-optional.md) (2026-12-30):** decision 1
  (an account for every mode, before onboarding) no longer holds; decisions 2–4 stand.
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

## Amendment (2026-10-19)

- **Accepted, and the first part is built.** The owner decided account-first on 2026-10-19: when
  the app starts with no account it goes to the sign-in screen, then onboarding. Decision 1 is
  implemented in `apps/desktop` (the welcome screen is `features/account/welcome-screen.tsx`; the
  gate is `MainSurface` in `app/app.tsx`). It applies to the main window only: the widget, the
  panel and the popover are never gated.
- **Also for returning users.** Someone who finished setup earlier and signed out sees the same
  welcome screen instead of Home, so "Sign out" in Settings › Account lands there. Settings keeps
  only the signed-in account; its signed-out views were removed.
- **Stage 1 no longer signs in.** It only picks where answers run; the Cloud card reads the account
  snapshot. The "Private · no account" and "Your API · no account" labels are gone.
- **Still simulated.** The account runs on `SimulatedAccountAdapter`, so the welcome screen shows
  "Simulated — no account is contacted yet" and a demo-outcomes row. Nothing was verified against
  a real askyui.app sign-in.
- **Copy and decision 3 differ.** The welcome screen says "Google, Apple or an email link", which
  is what the design and the website's `/login` offer today (Google, Apple and the emailed magic
  link). Decision 3 above names Google, GitHub and a 6-digit code with no magic link. That
  contradiction is unresolved; the website's final method set decides the copy, and this ADR's
  decision text is left as written.
- **Not decided here.** The offline behaviour of a signed-in Mac whose refresh fails (see
  Consequences) is still open; the screen currently only handles a failed sign-in attempt.

## Amendment (2026-10-19): GitHub on the server and the website

- **GitHub is built** as a website sign-in provider (`feature/google-sign-in-hardening`): env-gated
  in `packages/infra-auth` like Google, with "Continue with GitHub" on `/login`. No GitHub OAuth App
  exists yet, so it has not run against GitHub.
- **The method set is still not reconciled.** The website now offers Google, GitHub, Apple and the
  emailed magic link. Decision 3 names Google, GitHub and a 6-digit code with no magic link; the
  6-digit code is not built, and Apple and the magic link were not removed. The desktop welcome
  screen still says "Google, Apple or an email link". The decision text is left as written.

## Amendment (2026-12-30): the gate is removed

The welcome screen and the gate in `MainSurface` are gone, and signing in moved to Settings ›
Account ([ADR-0093](0093-the-account-is-optional.md)). The drop-off this ADR asked to measure was
never measured, so the change is an owner decision, not a result.
