# Desktop sign-in, PR 3: the real account adapter (2026-10-19)

Branch `feat/desktop-sign-in-client`, on `main` after PR #200 merged. The desktop stops simulating
its account (ADR-0059). It follows the owner's playbook
[`auth/desktop-browser-sign-in.md`](https://github.com/csdev19/general-knowledge/blob/main/auth/desktop-browser-sign-in.md)
(general-knowledge), which overrides the first brief where they differ.

- **Adapter.** `apps/desktop/src/main/account/yui-account-adapter.ts` implements the existing
  `AccountService` port (ADR-0051 §3) on a narrow `BrowserSignIn` (`begin()`, `exchange(code)`).
  `electron-browser-sign-in.ts` builds it from `@better-auth/electron` 1.7.11's `electronClient()`;
  the plugin's `setupMain` and `setupRenderer` are never called (a source test pins it), so there is one
  single-instance lock, one `second-instance` handler and our own typed IPC. `exchange` first checks the
  value decodes as base64url `{ identifier, state }` (else `invalid-code`, no request), then calls
  `authenticate` and captures the **signed** session token from the `set-auth-token` header (fallback:
  the session `Set-Cookie`); the unsigned token in the body is never used. The plugin's storage is a
  synchronous in-memory map cleared after every exchange. States: `signed-out` -> `waiting-browser`
  (3 minutes, then `no-response`) -> `signed-in`. Failures: `no-response`, `offline` (a `TypeError`),
  `invalid-code` (not a code, or a 4xx), `not-started-here` ("verifier not found"), `unknown`, and
  `not-configured` (no web origin in this build). The plugin drops its verifier on the first exchange
  attempt, even a failed one, so after any failure the person starts again; the panel says so. Signing in
  over an existing session signs the old one out on the server.
- **Deep links.** `deep-link-router.ts` is pure: `receive(url)`, `receiveArgv(argv)`, `start()`. Links
  queue until `start()` (called once the adapter exists); `auth/callback#token=` (both `yui:/` and
  `yui://` forms) dispatches the exchange and brings the app forward; any other path is inert; a URL is
  never logged.
- **Session.** The signed token is sent as `Authorization: Bearer` to the web origin's
  `/api/auth/get-session` and `/api/v1/account` (the snapshot's user and plan). It lives in
  `userData/account.enc` through `safeStorage` (the Keychain), written atomically, together with the
  last good user and plan. Without `safeStorage` it stays in memory, nothing is written, and the
  snapshot has `canKeepSignIn: false` (Settings and the welcome screen say so). The renderer never
  receives it.
- **Refresh.** On launch and when the main window gains focus, at most once a minute. A network error
  or 5xx keeps the last good snapshot (the open offline question in ADR-0054 is answered this way: never
  sign out for being offline). A 401, or Better Auth's `null` session, signs out. Signing out POSTs
  `/api/auth/sign-out` with the Bearer (best effort) and clears the local session.
- **Protocol.** electron-builder `protocols` (`yui`); `app.setAsDefaultProtocolClient("yui")` only when
  packaged (in development it would register the Electron binary and steal the scheme); `open-url`
  subscribed at module load into the router; the existing single-instance lock's `second-instance` argv
  and `process.argv` carry the link on Windows and Linux. Only `auth/callback#token=` is handled.
- **Web origin.** `MAIN_VITE_WEB_URL` (inlined by electron-vite at build time): default
  `http://localhost:3001` in development; a packaged build has no default, so one made without it
  reports "This build doesn’t know where to sign in" instead of crashing. A value that is not an `http(s)`
  URL counts as unset. Documented in `apps/desktop/.env.example`; `release-desktop.yml` fails with a clear
  error when the Actions variable `MAIN_VITE_WEB_URL` is unset and passes it to the build (not a secret).
- **Shared constants.** The playbook keeps the client id, scheme and callback path in `packages/domain`;
  this repository's CLAUDE.md forbids `apps/desktop` importing it, so `desktop-auth-constants.ts` is the
  desktop's own copy, commented "must match `packages/infra-auth/src/config/desktop-auth.ts`".
- **Bundling.** `better-auth` and `@better-auth/electron` are ESM-only, so they are runtime
  `dependencies` and listed in `ESM_ONLY_RUNTIME_DEPS` (bundled into `out/main`), like `@tanstack/ai`.
  The main bundle went to about 2.4 MB.
- **Entitlements.** `AccountEntitlements` is now `{ plan, cloud }`: `plan` from `/api/v1/account`
  (License or Cloud, trial, active or canceled) and `cloud: { status: "untracked" }`, because no
  server counts Cloud trial questions (ADR-0053). Settings says "Cloud trial: not tracked yet", the
  wizard's Stage 1 treats it as usable, and the trial-end dialog never shows for it. The counted
  statuses and their UI stay, tested with fakes, for the gateway. `pro` and the top-up target are gone.
- **Removed.** `SimulatedAccountAdapter` and its test, the file store for `account.json` (the old file
  is deleted on launch), the `account:demo` channel and `DesktopApi.account.demo`, the demo row, every
  "Simulated" label on the account, the device-code state and strings, the `cancelled` and
  `code-expired` failures, the practice call's trial counter, `account.getMore` and `account.planPro`.
- **UI.** The idle panel has no code link. Waiting has "Paste a code instead", which reveals a field
  and "Sign in"; a rejected value ends as `invalid-code` ("That code didn’t work. It may have expired or
  been used already. Start again — each code works once."). One message per failure kind. The welcome
  subtitle no longer says "Nothing to paste, ever." A test pins that no account screen has a password
  field.

Checks: `bun run verify` exits 0; the desktop build (`bun run --cwd apps/desktop build`) succeeds.
Beyond unit tests, a throwaway script (not committed) drove the BUILT app in a real Electron, with the real
plugin client and the real `safeStorage`, against a fake web server on `localhost:3001` that issues
`set-auth-token` and requires that signed token as the Bearer: the browser URL carried `client_id`,
`state` and `code_challenge`; a pasted code was exchanged with a PKCE check on the fake server; the signed
token was the Bearer on `get-session` and `/api/v1/account`; `account.enc` held no plain text; a junk
paste made no request and ended `invalid-code`; a code for a state this run never started ended
`not-started-here`; `yui://billing/refresh` was inert; `yui:/auth/callback#token=` signed in; a relaunch
was signed in from `account.enc`; sign-out POSTed with the signed Bearer and deleted `account.enc`. The
fake server stands in for the real one: it proves the desktop half only.

## Not proven, to check live

- **Against the real server.** Run API :3000 and web :3001, press "Continue in your browser", sign in,
  paste the page's code. The exchange, `get-session` and `/api/v1/account` through the web proxy with a
  real Bearer have not been run together.
- **A packaged build receiving `yui://auth/callback`** from the browser, cold and warm, and the
  Info.plist `CFBundleURLTypes` entry electron-builder writes. Nothing was packaged here.
- **The Keychain prompt** of a signed build on first use of `safeStorage`.
- **`safeStorage` unavailable** (Linux without a keyring): covered by tests with a fake, never run for real.
- **Windows and Linux** delivery of the link through `second-instance` argv (code path only).
- **Offline policy under real conditions**: a long offline period with an expired server session shows
  the old snapshot until the next successful refresh.
- **ADR-0059's Status** should move to "implemented" once all three PRs merge; it is not edited here.
- **The signed bearer end to end.** The fake server in the throwaway script accepted any `Bearer`. The
  server's `bearer({ requireSignature: true })` and the `set-auth-token` header come with the playbook
  follow-up PR (`fix/desktop-sign-in-playbook`); this client reads `set-auth-token` and falls back to the
  session cookie, and was only exercised against fakes of both.
- **Playbook "How to test it yourself" steps 6-8** (dev build: sign in, relaunch, sign out; a used code
  asks to start again; a packaged build opens from the browser and a stale link says "not started from
  this app") have not been run by hand.
