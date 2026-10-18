# ADR 0052 — The landing and the account dashboard live on separate hosts

- **Status:** accepted; implemented. Dashboard host in `apps/web-hono` (phase 1) and the static
  landing in `apps/landing` (phase 2). Device authorization (phase 3) pending. Not deployed;
  DNS and custom domains not configured. Plan: `docs/plans/2026-10-18-dashboard-subdomain.md`.
- **Date:** 2026-10-18
- **Supersedes (in part):** [ADR-0029](0029-web-hono-serves-the-landing.md), its decision that
  `apps/web-hono` serves the landing, and its rejection of "the landing on its own
  subdomain/Worker".
- **Relates to:** [ADR-0046](0046-website-accounts-on-better-auth-and-neon.md) (accounts),
  [ADR-0051](0051-desktop-account-via-browser-sign-in.md) (desktop sign-in through the browser).

## Context

ADR-0029 merged the landing into `apps/web-hono` because a second app serving a handful of
static routes was duplicated setup with no product reason. That reason has changed:

- The account side is growing. It now has the dashboard (plan, Macs, billing, how it works),
  and it will soon add the desktop sign-in pages ADR-0051 needs: entering a device code and
  confirming "Sign in to Yui on this Mac?". There will also be account settings and the
  checkout return. All of these need a live session.
- The landing needs none of that. TanStack Start prerenders it to HTML, but it still ships
  React's runtime and hydration to every visitor. A static Astro site ships close to zero
  JavaScript, and Astro is already in the repo (`apps/documentation`).
- The owner chose the domain `askyui.app` and a dashboard subdomain. On 2026-10-18 the owner
  asked "why not dashboard?" when `app.` was proposed, and settled on `dashboard.`.

## Decision

1. **`askyui.app` is the landing: a static Astro app, `apps/landing`.** It reuses the landing's
   React components rendered at build time with no client directive, so no React runtime ships
   unless a component opts in. It deploys as Cloudflare Workers static assets.
2. **`dashboard.askyui.app` is the account app, `apps/web-hono`.** It owns every page that
   needs a session or talks to the account API: `/login`, `/activate`, `/plan`, `/macs`,
   `/billing`, `/how`, `/settings`, with `/` redirecting by session state. The API stays
   `apps/server-hono` behind the existing service binding, so auth cookies stay same-origin on
   the dashboard host.
3. **The session cookie is scoped to `dashboard.askyui.app` only.** The landing never reads it.
   The landing's "Sign in" goes to the dashboard, which redirects a signed-in visitor straight
   to the plan.
4. **Typed URLs stay short on the root domain.** The landing serves static redirects for
   `askyui.app/activate` (query kept), `/login` and `/dashboard` to the dashboard host. The
   desktop app shows `askyui.app/activate`, which is what a person types.

## Alternatives rejected

- **One host, path-based (`askyui.app/dashboard/*`).** Two Workers would split one hostname by
  route pattern. TanStack Start would need a `/dashboard` basepath, and every auth redirect
  and OAuth callback would have to carry that prefix. It works, but every new page has one
  more way to break, for no user-visible gain.
- **`app.askyui.app`.** Equivalent technically. The owner preferred `dashboard.`. The cost is
  cosmetic: login and activation live under "dashboard", and the root-domain redirects hide it.
- **A cookie on `.askyui.app` so the landing can greet a signed-in visitor.** It widens the
  session cookie to a static site for a greeting.
- **Keep the landing in `apps/web-hono`.** This keeps one deploy, but the dashboard could not
  own `/`, and the landing keeps shipping the React runtime.

## Consequences

- Two deploys and two `wrangler.jsonc` files again. `apps/landing` has no Worker code, only
  static assets plus `_redirects`.
- `apps/web-hono` loses its landing routes and components (`/`, `/en`, `/es`,
  `/{en,es}/features`, `components/landing/*`, `lib/seo`, `lib/locale-routing` where they are
  unused). `/account` becomes `/login`, and `/dashboard` tabs become real URLs.
- `CORS_ORIGIN`, the better-auth `baseURL` / `trustedOrigins`, and the OAuth redirect URIs move
  to the dashboard host. The magic-link URL points at the dashboard.
- The desktop copy changes from `yui.app` to `askyui.app` (ADR-0051 surfaces).
- Nothing here changes the plan model. ADR-0046's plan constants (License $8, Cloud $24,
  14-day trial) still conflict with the 2026-10-18 offer (30 free questions, then $10 a month,
  Pro $39). The dashboard keeps ADR-0046's model until a separate ADR decides.

## Non-goals

- Owning or configuring the domain in DNS. The owner adds the Cloudflare custom domains when
  deploying.
- Billing (Polar), entitlements, the desktop's real account adapter.
- Moving the internal docs (`apps/documentation`) under the public domain.

## What would reopen this

- The landing needs per-visitor state (a signed-in header, pricing tied to the account). Then
  revisit a shared-parent cookie or a landing Worker.
- A Lighthouse run shows the Astro landing is no faster than the prerendered TanStack page.
  Then the split keeps only its routing reason, and the landing could return to `web-hono`
  under a host check.

## Amendment (2026-10-18)

Phase 1 is implemented in `apps/web-hono`: the landing routes and components are gone, `/` redirects
by session state, `/login` replaces `/account`, the dashboard tabs are the routes `/plan`, `/macs`,
`/billing`, `/how` and a new `/settings`, and `/account` and `/dashboard` redirect permanently. The
shared layout route is named `_signed-in`, not `_dashboard` as the plan said, because the router
generator names routes from their path and `_dashboard` collides with the legacy `/dashboard`
redirect. `/activate` (phase 3) is reserved but not built. The hosts are not deployed: DNS and custom domains remain the owner's step.

Phase 2 is implemented in `apps/landing` (Astro, static assets, `public/_redirects` with
`/activate`, `/login`, `/account`, `/dashboard` and the old `/features` alias). The only island is
the Home scenario tabs (`client:visible`); the mobile menu and language switch are a small inline
module. Measured from both build outputs: the eager JS on Home went from about 675 kB raw / 209 kB
gzip (prerendered TanStack page) to about 5 kB raw / 2.3 kB gzip, plus 240 kB raw / 77 kB gzip
when the tabs scroll into view; the features pages load about 1 kB. No Lighthouse run yet, so the
second reopen condition is not settled.
