# ADR 0084 — The API does not rely on obscurity: rate limit, origin check, no direct URL

- **Status:** accepted (2026-10-27, before the repository goes public). Implementation on branch
  `fix/api-public-hardening`; Worker behaviour not verified live.
- **Date:** 2026-10-27
- **Relates to:** [ADR 0055](0055-one-web-app-landing-and-dashboard-under-path.md) (the API sits
  behind the web proxy), [ADR 0056](0056-sign-in-email-through-resend-on-the-shared-niway-sender.md)
  (sign-in email), [ADR 0059](0059-desktop-sign-in-uses-better-auth-electron.md) (desktop bearer),
  [ADR 0063](0063-apps-named-by-role-workers-named-yui.md) (Worker names).

## Context

Three protections of `apps/api` held only because nobody knew the code:

1. `POST /api/auth/sign-in/magic-link` is unauthenticated, sends email through Resend and creates a
   user row, with no rate limit. Anyone could loop it with victim addresses.
2. The session cookie is `SameSite=None`, and `/api/v1/*` had no `Origin` check, so a third-party
   page could auto-submit a state-changing request (`POST /account/plan/cancel`,
   `POST /devices/{id}/revoke`) with the victim's cookie.
3. `yui-api` had `preview_urls: true` and no `workers_dev: false`, so the API was probably
   reachable at `yui-api.<account>.workers.dev`, outside askyui.app.

## Decision

1. **Workers Rate Limiting bindings**, applied by a Hono middleware on the email-sending auth paths
   (`apps/api/src/security/rate-limit.ts`): 5 requests per 60 s per caller IP
   (`AUTH_EMAIL_IP_LIMITER`) and 1 per 60 s per target address (`AUTH_EMAIL_TARGET_LIMITER`), a
   cooldown. Excess requests get 429 with `Retry-After`. A missing binding lets requests through
   (local dev, tests); an unknown IP skips the IP limit.
2. **Origin guard on `/api/v1/*`** (`apps/api/src/security/csrf.ts`): a non-GET/HEAD/OPTIONS request
   passes with a bearer `Authorization` header (the desktop) or an `Origin` in the trusted list
   (`CORS_ORIGIN` plus `yui:/`); any other `Origin` is 403, and so is `Sec-Fetch-Site: cross-site`
   with no `Origin`. The cookie stays `SameSite=None`.
3. **`workers_dev: false` and `preview_urls: false`** in `apps/api/wrangler.jsonc`. The web Worker
   reaches the API through its `API_SERVICE` binding, which needs neither.

## Alternatives rejected

- **Better Auth `rateLimit` with database or secondary storage.** Needs a `yui_` table, a
  migration and a database read/write on each auth request. Its default in-memory store is per
  isolate and does not hold on Workers.
- **`SameSite=Lax`.** The attribute dates from the first commit (the template) and no ADR gives a
  reason, but changing it alters a cookie every signed-in browser holds, and the origin guard
  closes the hole without that risk. Reopen it separately if a proof that nothing needs `None`
  is wanted.
- **Turnstile.** Needs a frontend change and a secret; a follow-up.

## Consequences

- Counts of a Workers rate limiter are per Cloudflare location and eventually consistent, so the
  limit is a strong brake, not an exact quota.
- The per-address cooldown means a person who asks for a second link within 60 s sees 429; the
  login page should say "wait a minute".
- The same per-address cooldown is a lockout lever: anyone who knows an address can request a link
  for it every minute and keep that person's magic-link requests at 429. The victim can still sign
  in with Google, which is the primary button on `/login`. Turnstile on the sign-in form is the
  follow-up that would let the cooldown count only verified requests.
- A bearer request from any `Origin` passes the guard: a page cannot set `Authorization`
  cross-site without a CORS preflight, which `cors()` only grants to mobile origins.

## Non-goals

Turnstile, a database-backed limiter, changing the cookie, rate limits on authenticated routes.

## What would reopen this

Evidence that `cf-connecting-ip` does not reach the API through the service binding (the IP limit
would then be inert), a need for exact quotas, or a browser client that must call the API
cross-origin with cookies.
