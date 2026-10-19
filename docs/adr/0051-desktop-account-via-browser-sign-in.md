# ADR 0051 — The desktop account signs in through the browser

- **Status:** accepted; desktop UI (Settings › Account, trial-end dialog) and the simulated adapter
  implemented. Server side, deep links and the real adapter not built. Not verified in the running
  app. Superseded in part (proposed, not built) by [ADR-0054](0054-an-account-for-every-mode.md)
  (every mode requires an account); plan-constants conflict resolved by
  [ADR-0053](0053-launch-pricing-and-question-allowance.md).
- **Amended by:** [ADR-0059](0059-desktop-sign-in-uses-better-auth-electron.md) (2026-10-19): the
  real flow uses `@better-auth/electron`; §2's device code is deferred and a paste-code fallback is
  added; §4's simulated adapter leaves the app.
- **Date:** 2026-10-18
- **Relates to:** [ADR-0046](0046-website-accounts-on-better-auth-and-neon.md) (website accounts; see
  the open conflict below), `apps/documentation/src/content/docs/business/desktop-sign-in-and-entitlements.mdx`,
  `billing-polar-and-question-balance.mdx`, `local-cloud-byoc-and-free-trial.mdx`.

## Context

Yui needs an account for exactly two things: Cloud (the 30 free questions, then a subscription) and
activating a Pro licence. Local and own-key (BYOC) never need one. The business docs propose that the
desktop app signs in through yui.app, and that all money moves on the web.

The server endpoints that make this real (device authorization, entitlements, the `yui://` callback)
do not exist yet, and yui.app is not ours to open from the app. The desktop UI still has to be built
and reviewed now, because onboarding and Settings both depend on its states.

## Decision

1. **The desktop never shows a password or a card field.** Sign-in and every payment happen in the
   person's browser on yui.app. The app opens the browser, waits, and picks the result up by itself.
2. **Target flow (not built):** authorization code with PKCE, returned on a `yui://auth/callback`
   deep link; `yui://billing/refresh` after a purchase. If the deep link does not return, a
   device-code fallback (RFC 8628): the app shows an 8-character code such as `WDJB-MJHT` to enter at
   `yui.app/activate`, valid 10 minutes. The browser wait gives up after 3 minutes.
3. **An `AccountService` port in main** (`apps/desktop/src/main/account/account-service.ts`): get,
   start sign-in, use code, cancel, sign out, open a yui.app page, and a change listener. The IPC
   layer (`account:*`, `account:changed` broadcast) and the renderer only know this port and the
   `AccountSnapshot` in `src/shared/types/account.ts`.
4. **A simulated adapter implements it until the server exists.** It is a pure state machine with an
   injectable clock and code source. It never makes a network call and never opens a browser:
   `startSignIn` and `openWeb` only log. Every snapshot carries `simulated: true`, the UI says so, and
   a demo row (`account:demo`, rejected for any non-simulated service) walks the states by hand.
5. **Persistence.** The simulated adapter keeps only a signed-in demo account in
   `userData/account.json` (atomic write), so a relaunch keeps it. The **real adapter will keep its
   session in the macOS Keychain through Electron `safeStorage`**, never in a plain JSON file or
   renderer storage.
6. **Entitlements decide the Cloud exits, not the transcription.** When the trial is used up and no
   call is live, a dismissible dialog offers Keep Cloud (yui.app), Switch to Local, or Use my own
   key. It is never shown during a call, and transcription keeps running whatever is chosen.

## Alternatives rejected

- **Email and password (or a card form) inside the app:** the app would handle secrets and PCI
  surface it does not need; the website already owns both.
- **An embedded webview for sign-in:** it hides the real address bar, defeats password managers and
  passkeys, and is the pattern identity providers discourage for desktop apps.
- **Device code only:** works everywhere but is slower and asks the person to type; kept as the
  fallback, not the default.
- **Waiting for the server before building any UI:** blocks onboarding and Settings review on work in
  another repository, with nothing to look at.
- **Registering `yui://` now:** a protocol handler with nothing behind it would accept links it
  cannot honour.

## Consequences

- The Account UI can be reviewed and walked end to end without a server, and swapping in the real
  adapter changes `src/main/index.ts` only.
- A simulated "signed-in" account exists on disk for anyone who tries the demo row; it grants
  nothing, because no Cloud call checks it yet.
- The renderer never receives a token. It sees an `AccountSnapshot` and asks main to act.

## Open conflict: plan constants

[ADR-0046](0046-website-accounts-on-better-auth-and-neon.md) describes License at $8/month and Cloud
at $24/month with a 14-day trial. The business docs and this UI use a 30-question free trial, Cloud at
$10/month and a one-time Pro at $39. These are not reconciled. This ADR does not rewrite ADR-0046; the
copy shown in the desktop follows the business docs and will change if the product decision lands
the other way.

## Non-goals

- The server endpoints, better-auth device plugin, Polar checkout and the question-balance gateway.
- Registering the `yui://` protocol and handling `auth/callback` or `billing/refresh`.
- The real adapter, token refresh and per-Mac revocation (open questions in the business doc).
- The onboarding Stage 1 sign-in panel (built separately on `features/onboarding/`).
- Any in-app purchase, invoice or card management UI.

## What would reopen this

- The server ships the device-authorization and entitlement endpoints: add the real adapter, register
  the protocol, and change this status line.
- The plan constants conflict is resolved: update the business docs, the UI copy and ADR-0046's
  status.
- Browsers or macOS policy break custom-protocol return on a large share of sign-ins, which would
  promote the device code from fallback to default.

## Amendment (2026-10-18)

- **Who needs an account:** ADR-0054 (proposed) requires sign-in for Local and BYOC too, before the
  Answers step. The flow in this ADR (browser, PKCE, device code, Keychain) is unchanged.
- **Plan constants:** ADR-0053 (proposed) sets Cloud at USD 15/month or USD 144/year with 500
  questions, and defers Pro. The desktop copy still shows USD 10/month and Pro USD 39 until billing
  is built.

## Amendment (2026-10-18, domain)

- **Website domain:** the website is `askyui.app`, not `yui.app`. Every web address in this ADR
  (`yui.app/activate`, the browser sign-in pages) reads `askyui.app`; the desktop copy, the
  simulated adapter and the documentation site already use it. The `yui://` deep-link scheme is
  unchanged.

## Amendment (2026-10-19): the real flow uses Better Auth's Electron plugin

[ADR-0059](0059-desktop-sign-in-uses-better-auth-electron.md) amends this ADR:

- **§2:** `yui://auth/callback` stays. The plugin binds the single-use code to PKCE and state. The
  device-code fallback is deferred, and a paste-code fallback is added for blocked schemes and
  development builds.
- **§3** (the `AccountService` port) and **§5** (Keychain through `safeStorage`) stand.
- **§4 is superseded:** the simulated adapter, the demo IPC and the "Simulated" badge leave the
  app.

The decision text above is unchanged.
