# Desktop sign-in, PR 2 follow-up: aligned with the auth playbook (2026-10-19)

PR 2 (#200) merged before the owner's auth playbooks landed in the hub. This follow-up brings the
server config and the `/auth/desktop*` pages in line with
`general-knowledge/auth/desktop-browser-sign-in.md` (and `better-auth-1-7-upgrade.md` for the
bearer and origin tests). The desktop client (PR 3) is not here. No ADR changes: ADR-0059's
decisions stand, and its Status still says the desktop half is not on `main`.

- **Server.** `desktopSignInOptions()` now registers `bearer({ requireSignature: true })`. The
  exchange's `set-auth-token` header is the signed token, and that is what the desktop must store
  and send as `Authorization: Bearer`. The raw session token in the exchange's JSON body is now
  refused. This corrects the PR 2 section above, which said the raw token was accepted. PR 3 must
  read `set-auth-token`.
- **Web: the done state is its own route.** `/auth/desktop/done` (`auth.desktop_.done.tsx`: the `_`
  keeps it a sibling of `/auth/desktop` instead of a child that would need an `<Outlet />`).
  It polls `getAuthorizationCode()` every 100 ms for up to 10 s, keeps the value, then calls
  `ensureElectronRedirect()` (which deletes the cookie) and shows "Returning to Yui…". After about
  4 s it adds **Open Yui** (the same deep link) and **Copy code** (the kept value, with a line
  saying a failed paste means starting again from the app). With no value after 10 s it says "No
  sign-in code here — start again from the Yui app." and links to `/dashboard`. A cookie whose
  `state` is not the URL's is ignored.
- **Web: `/auth/desktop`.** "Continue" navigates to the done page through the router (no
  `router.invalidate()` first, which would flash "Continue as"). Google, Apple and the magic link
  use the done page, with the query, as `callbackURL`; `errorCallbackURL` stays `/auth/desktop` with
  the query. Both routes are `noindex`.
- **Removed.** The page no longer builds the paste value from `transferUser`'s code and state when
  the cookie is missing (`encodeDesktopCode`), and no longer shows the code on screen. The playbook
  has one source for the value, the cookie; a second builder could drift from the plugin's. The cost
  is that a browser which refuses the cookie (Safari on `http://localhost`, per the playbook) gets
  "No sign-in code here"; develop in Chrome.
- **Cookie name.** `better-auth.yui-desktop` (`<cookiePrefix>.<clientID>`) is now derived from named
  constants and passed to `electronProxyClient`. The real-client test plants the literal name,
  checks `better-auth.electron` is not read, and checks `ensureElectronRedirect` opens
  `yui://auth/callback#token=<value>` and deletes the cookie.
- **Constants stay where they are** (`packages/infra-auth` plus a web copy), not in
  `packages/domain` as the playbook suggests: the root `CLAUDE.md` forbids the desktop importing
  `packages/domain` until Phase 5.
- **Not done here:** `baseURL: env.BETTER_AUTH_URL` (playbook "Server config") is left to #203, which
  adds it. Production must set `BETTER_AUTH_URL` to the web origin once that lands.

## Tests added or changed

- `packages/infra-auth/src/config/desktop-auth.test.ts` (27 to 30): signed bearer accepted on
  `/get-session` and `auth.api.getSession`; the unsigned token and a signature-altered token
  refused; bearer sign-out with no cookie and no `Origin` ends only that session; origins (`yui:/`
  trusted; `evil:/`, `https://evil.example`, `https://yui.evil.example`, `yuix:/` refused; a
  host-bearing pattern alone, `yui://app`, does not match `Origin: yui:/`).
- web: query parsing and the done path; the real proxy client's cookie name and redirect; the sign-in
  page (invalid, Continue, transfer failure by response and by exception, Switch account, OAuth
  error, unknown error code); the done page (redirect, late cookie, fallback copies the cookie
  value, no code, another attempt's cookie); both routes (client-only, `noindex`, search).

## The playbook is wrong about look-alike origins

The playbook expects `yui://app.evil.example` and `yui://other` to be refused. With Better Auth
1.7.11 they are accepted: a pattern without an authority (`yui:/`) is matched on the scheme alone
(`matchesOriginPattern` in `better-auth/dist/auth/trusted-origins.mjs`), and a pattern with one
(`yui://app`) never matches `Origin: yui:/`. Both cannot hold, so the test pins the real behaviour.
It does not widen the attack surface: a web page cannot send an `Origin` with this scheme, and a
local process can already send `yui:/`. The hub playbooks need correcting.

Checks: `bun run verify` exits 0. Uncached `bunx turbo run test --force`: desktop 2077 passed and 2
skipped; overlay-core 571; web-hono 141; infra-auth 71; infra-email 12; application 12; domain 16;
tokens 8; web-ui 2.

## Not proven, to check live

- The `better-auth.yui-desktop` cookie through the web proxy on a real domain, and through the Google
  and Apple redirects (Secure, `SameSite=None`).
- A real `yui://` open from a packaged build, and the fallback after 4 s in a development build.
- That a signed `set-auth-token` works as `Authorization: Bearer` on `/api/v1/*` through the web
  proxy (the flow test covers `/api/auth/get-session` and `auth.api.getSession` only).
- `bun run build` in `apps/web-hono`: the client build and the route tree generation ran, but the
  prerender step failed with "Failed to fetch /es: Internal Server Error" in this sandbox, and was
  not compared against `main`.
