# ADR 0059 — The desktop signs in with Better Auth's Electron plugin

- **Status:** accepted (2026-10-19, owner decision: "implementemos", with the device code left
  for later). Implemented on `main` by three stacked PRs (upgrade, server and web, desktop); the
  deep link has not run in a signed build, because no release has run yet. Design: [`docs/specs/2026-10-19-desktop-browser-sign-in.md`](../specs/2026-10-19-desktop-browser-sign-in.md).
- **Date:** 2026-10-19
- **Amends:** [ADR-0051](0051-desktop-account-via-browser-sign-in.md):
  - §2 keeps `yui://auth/callback`; its device-code fallback is deferred and a paste-code fallback
    is added;
  - §4 is superseded: the simulated adapter leaves the app.
- **Relates to:** [ADR-0054](0054-an-account-for-every-mode.md) (the desktop starts at sign-in),
  [ADR-0055](0055-one-web-app-landing-and-dashboard-under-path.md) (the web origin),
  [ADR-0058](0058-email-and-password-sign-in-is-off.md) (no passwords).

## Context

- **The sign-in is still simulated.** ADR-0051 designed browser sign-in and built the desktop
  half against a simulated adapter. That adapter makes no network call and labels everything
  "Simulated". The owner now wants the real flow: the welcome screen opens askyui.app in the
  default browser, and the app comes back signed in.
- **Better Auth ships an official integration.** `@better-auth/electron` implements the
  authorization-code-with-PKCE exchange that ADR-0051 §2 describes. It requires Better Auth 1.7;
  this repository is on 1.4.18.
- **Development builds cannot receive the link.** macOS delivers a custom-scheme link only to a
  packaged app.

## Decision

1. **Upgrade Better Auth to 1.7.11 and use `@better-auth/electron`.**
   - The upgrade is its own PR, with no behaviour change.
   - The API registers `electron()` with client id `yui-desktop` and trusts the origin `yui:/`.
   - The web page `/auth/desktop` uses the plugin's proxy client.
   - The desktop main process uses its Electron client.
   - We write no code exchange of our own.
2. **The return stays `yui://auth/callback` (ADR-0051 §2).** The plugin binds a single-use code
   (300 s) to the PKCE challenge (S256) and the state. The exchange creates a new Better Auth
   session for that Mac. It never reuses the browser's session.
3. **The desktop calls the API with that session as `Authorization: Bearer`.** It goes through
   the web origin's `/api/*` proxy (ADR-0055). The token is kept in the Keychain through
   `safeStorage` (ADR-0051 §5), and the renderer never receives it. Signing out revokes only this
   Mac's session.
4. **Paste-code fallback.** When the link does not reach the app, the done page shows the code
   and the app accepts it pasted. This covers a blocked scheme, and every development build. The
   RFC 8628 device code of ADR-0051 §2 is deferred to the playbook.
5. **The simulated adapter, the `account:demo` IPC and the "Simulated" badge are removed** from
   the app (supersedes ADR-0051 §4). Tests fake the `AccountService` port instead.
6. **Real entitlements only.** The snapshot shows the signed-in user and the plan from
   `/api/v1/account`. Until the gateway counts Cloud trial questions (ADR-0053), the app says the
   trial is "not tracked yet" rather than showing a number.

## Alternatives rejected

- **Our own code-issuing and exchange endpoints.** That is less code than the plugin today, but it
  is security code we would have to keep correct ourselves. The official plugin is maintained, and
  it is what the owner's other desktop product uses.
- **A loopback redirect (`http://127.0.0.1:<port>/callback`).** It works in development without a
  packaged app. But the official plugin is built around a custom scheme, the paste-code path
  already covers development, and it would contradict ADR-0051 §2 for no gain in production.
- **Keeping the simulated adapter behind a flag.** That is a second account path to maintain, and
  a shipped build could still show a fake account.
- **Shipping the device code now.** The owner deferred it to the playbook. It also needs the
  `deviceAuthorization` plugin, which only became safe after 1.6.11.

## Consequences

- **The desktop needs the web origin as a main-process setting:** `http://localhost:3001` in
  development and `https://askyui.app` packaged. Until askyui.app is deployed (ADR-0057), only a
  local web app can sign the desktop in.
- **Local development always uses the paste-code path.**
- **Every Mac is a session row.** The dashboard's device list can later list and revoke them.
- **The Cloud trial counter shows "not tracked yet"** until the gateway exists.

## Non-goals

- The device-code sign-in.
- `yui://billing/refresh`.
- Windows and Linux.
- Changes to the dashboard's Macs page.

## What would reopen this

- `@better-auth/electron` being abandoned, or the custom scheme becoming unreliable on macOS.
  Revisit the loopback redirect then.
- The device code shipping with the playbook. Amend this ADR's decision 4.
