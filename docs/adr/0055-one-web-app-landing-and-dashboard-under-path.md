# ADR 0055 — One web app: the landing and the dashboard under `/dashboard`

- **Status:** accepted; implemented on `feat/dashboard-under-path`; not deployed.
- **Date:** 2026-10-19
- **Amends:** [ADR-0029](0029-web-hono-serves-the-landing.md) — `apps/web-hono` keeps serving the
  landing (that decision stays in force); this ADR adds the signed-in account pages to the same
  app and fixes where they live.
- **Relates to:** [ADR-0046](0046-website-accounts-on-better-auth-and-neon.md) (accounts),
  [ADR-0051](0051-desktop-account-via-browser-sign-in.md) (the desktop sign-in page will live on
  this origin).

## Context

The account side of the website is growing: sign in, plan, Macs, billing, settings, and later the
desktop sign-in page. Two earlier proposals (PR #180 and PR #182, both closed) wanted to split the
web product: the dashboard on its own host (`dashboard.askyui.app`) and the landing as a separate
Astro app. On 2026-10-18/19 the owner chose to keep one TanStack Start app, `apps/web-hono`, serving
`askyui.app`.

## Decision

| Decision                                                                                                                                             | Why                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| One web app on one origin, `askyui.app`.                                                                                                             | One codebase for the landing, the dashboard and the auth proxy; one deploy; one cookie origin.                       |
| The landing stays prerendered at `/`, `/en`, `/es`, `/features`, `/en/features`, `/es/features`. `vite.config.ts` lists exactly those pages.         | Public, static copy; no session or server data. Nothing under `/dashboard` is prerendered.                           |
| The dashboard lives at `/dashboard/*`: `/dashboard` (redirects to `/dashboard/plan`), `plan`, `macs`, `billing`, `how`, `settings`.                  | The URL is the tab state, so links and the back button work.                                                         |
| The `/dashboard` layout route sets `ssr: false` (TanStack Router's per-route option) and redirects to `/login?next=<path>` when there is no session. | The pages are private and interactive; the browser renders them, the server sends only the document shell.           |
| `/login` stays at the root (`?mode=signup` for sign up, `?next=` a same-origin path). `/account` redirects to `/login` (301), translating the mode.  | A short URL to type and link; nothing already linked breaks. After signing in the visitor lands on `/dashboard`.     |
| Cookies, `CORS_ORIGIN`, the better-auth base URL and the OAuth redirect URIs all stay on the one web origin (`https://askyui.app`).                  | The web app already proxies `/api/auth/*` and `/api/v1/*` to the API Worker, so nothing has to move to another host. |

## Alternatives rejected

- **Separate hosts: `dashboard.askyui.app` plus an Astro landing (PR #180, PR #182).** Two apps would
  duplicate the landing's components and copy, which had already drifted from Home v2 while the
  Astro port was open; there would be two deploys; and cookies, CORS origin, the better-auth base URL
  and every OAuth redirect URI would move to a second host. The only gain was a smaller landing
  bundle, which is not yet a measured problem (see Consequences).
- **One Worker serving two hostnames.** Possible later without rewriting anything here, because the
  routes already separate the landing from `/dashboard/*`. Not needed now.
- **SPA mode for the whole app.** Would drop landing prerendering, the one thing the public pages
  need from the server.

## Consequences

- The landing still ships the React runtime. PR #182 measured about 209 kB gzip on Home against
  2.3 kB in Astro. Accepted for now: the lab LCP is about 0.63 s ([`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#public-site-focused-home-and-a-features-page-2026-10-15)).
- `/dashboard/*` first paints after the JavaScript loads, because `ssr: false` skips server
  rendering. Acceptable for a signed-in tool behind a login.
- `/account` and the template's `/auth/*` and `/todos` pages keep working; `/auth/*` and `/todos`
  stay under `_app` (ADR-0046, template example).
- `/activate` (the desktop device-code page) is reserved: no route may claim it.

## Non-goals

- The device-code `/activate` page.
- Polar checkout (ADR-0052 / ADR-0053); the Billing page stays as it is.

## What would reopen this

- A Lighthouse or field measurement showing the landing's JavaScript hurts LCP or INP materially.
- A non-developer who needs to edit the landing without the React app.
- The landing and the dashboard needing different deploy cadences.
