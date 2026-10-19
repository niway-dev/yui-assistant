# Desktop sign-in through the browser

> **Status:** designed 2026-10-19; implementation in three stacked PRs. Nothing below is on `main`
> yet.

## Summary (one minute)

The desktop stops simulating its account. Clicking "Continue in your browser" on the welcome screen
opens `askyui.app/auth/desktop` in the default browser. There the person does one of two things:

- signs in with Google, Apple or an emailed link;
- or, if the browser already has a session, picks "Continue as …".

They then confirm that this Mac may sign in. The browser opens `yui://auth/callback` with a
single-use code, and the app exchanges that code for a session of its own. The exchange carries
the PKCE verifier and state, which only the app holds. The session token is kept in the macOS
Keychain, and the app then goes on to onboarding.

If the link does not reach the app, the page shows the code so the person can paste it in the app.
This is always the case for a development build, because macOS routes custom schemes only to
packaged apps. Better Auth is upgraded first, from 1.4.18 to 1.7.11, so this is the official
`@better-auth/electron` plugin rather than security code of our own. The owner's sister product
(Kaipu) took the same approach the same day; that was a reference for the design only, and no code
was copied (ADR-0002).

| #   | Decision                                                                              | Why                                                                                      | ADR           |
| --- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------- |
| 1   | Return via `yui://auth/callback`, as ADR-0051 §2 already says                         | The native-app OAuth pattern (RFC 8252); a stolen code is useless without the verifier   | 0051 (reused) |
| 2   | Use `@better-auth/electron`; upgrade Better Auth to 1.7.11 first                      | A maintained implementation of the code exchange (PKCE S256, state, single use, 300 s)   | 0059 (new)    |
| 3   | The desktop session is a native Better Auth session, sent as `Authorization: Bearer`  | One session per Mac, listable and revocable; the API already authenticates sessions      | 0059 (new)    |
| 4   | The token lives in the Keychain through `safeStorage`; the renderer never receives it | ADR-0051 §5                                                                              | 0051 (reused) |
| 5   | Paste-code fallback now; device code (RFC 8628) later, with the playbook              | Development builds cannot receive `yui://`; the owner deferred the device code           | 0059 (new)    |
| 6   | The simulated adapter and its demo controls leave the app                             | The owner asked for the real flow; a simulated account in a shipped build misleads       | 0059 (new)    |
| 7   | After sign-in the desktop goes to onboarding (or Home), the web to `/dashboard`       | Owner decision 2026-10-19; the desktop gate is ADR-0054 §1                               | 0054 (reused) |
| 8   | Client id `yui-desktop`, scheme `yui`, trusted origin `yui:/`                         | Readable; PKCE covers interception, which is what a reverse-domain scheme would mitigate | 0059 (new)    |

## Open questions

- **Which value the page must show for pasting.** The plugin's manual `authenticate({ token })`
  may expect a different value from the short code its docs describe. PR 2 checks this against the
  1.7.11 source and shows the value the app accepts.
- **What Cloud shows once signed in.** The server stores the plan (ADR-0046) but does not count
  the 30 trial questions yet (ADR-0053, gateway not built). PR 3 shows only real data: the email,
  the plan, and "trial not tracked yet" for Cloud. It never shows an invented counter.

## Out of scope

- The device-code sign-in, which comes later with the playbook.
- `yui://billing/refresh`, which is reserved for billing.
- A "your Macs" page change.
- Windows and Linux.
- Deploying askyui.app (ADR-0057).

## Failures this must protect against

- **The code is rejected** when it is used twice, after 300 s, or with a wrong verifier, state or
  client id.
- **Another app that registers `yui://`** and receives the link cannot exchange the code.
- **A page opened without `client_id`, `state` and `code_challenge`** explains itself. It must not
  sign the browser in and then stop.
- **An app launched cold by the link** still completes the sign-in. There is one single-instance
  lock.
- **Signing out on the desktop** ends only the desktop's session, not the browser's.
- **The renderer never receives the token.** If `safeStorage` is unavailable, the token is never
  written in plain text, and the person is told why sign-in cannot be kept.

## Flow

```
desktop main                       browser (askyui.app)                       API (Better Auth)
────────────                       ────────────────────                       ─────────────────
"Continue in your browser":
  verifier + state (S256)
  open /auth/desktop?client_id&state&code_challenge ──►
                                   signed in? ── yes ─► "Continue as X" ───► electron transfer
                                              └─ no ──► /login (Google first), query carried ──► challenge stored,
                                                                                          code issued (300 s)
                                   done page: open yui://auth/callback, show the code,
                                   link to /dashboard
◄── yui://auth/callback (or the person pastes the code)
exchange {code, verifier, state} ────────────────────────────────────────────► new session for this Mac
token → Keychain (safeStorage) → /api/v1/* with Authorization: Bearer → snapshot → onboarding
```

## Work split

1. **`chore/better-auth-1-7`:** upgrade to 1.7.11 with no behaviour change. Better Auth 1.7 moves
   the Drizzle adapter to `@better-auth/drizzle-adapter` (which needs `drizzle-orm ^0.45.2`). It also
   removes or renames a few internal APIs and error codes.
2. **Server and web:**
   - `electron()` on the API, `yui:/` in `trustedOrigins`, and the bearer path for desktop
     requests;
   - `/auth/desktop`, with "Continue as" or sign-in, and a done page;
   - an in-process test of the whole exchange.
3. **Desktop:**
   - **Protocol:** register `yui` (electron-builder `protocols`, `setAsDefaultProtocolClient`),
     handle `open-url` and the single-instance argv.
   - **Adapter:** the plugin's main-process client behind the existing `AccountService` port
     (ADR-0051 §3), with the token in the Keychain. The snapshot comes from `get-session` and
     `/api/v1/account`.
   - **UI:** the paste-code field. The simulated adapter, the demo IPC and the "Simulated" badge
     are removed.

## Environment

- **Desktop:** gains a main-process variable for the web origin, which also serves `/api/*`
  through the proxy (ADR-0055). It is `http://localhost:3001` in development and
  `https://askyui.app` in a packaged build. PR 3 names it.
- **Server:** needs no new secret. Google, Resend and `BETTER_AUTH_URL` are already configured per
  ADR-0056 and ADR-0057.

## Sources

- ADR-0051 (browser sign-in), ADR-0054 (account first), ADR-0055 (one web app), ADR-0058 (no
  password).
- RFC 8252 (OAuth 2.0 for native apps) and RFC 7636 (PKCE).
- Better Auth's Electron integration docs, and the `@better-auth/electron` package for 1.7.11.
