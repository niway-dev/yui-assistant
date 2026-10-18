# landing

The public site at `askyui.app`: a static Astro build of Yui's landing (Home and Features, in
English and Spanish). Decision: [ADR-0052](../../docs/adr/0052-landing-and-dashboard-on-separate-hosts.md).
The account app lives at `dashboard.askyui.app` (`apps/web-hono`); this site never reads a session.

## Pages

| URL            | Page                                  |
| -------------- | ------------------------------------- |
| `/`            | English Home (canonical URL is `/en`) |
| `/en`, `/es`   | Home                                  |
| `/en/features` | Features (English)                    |
| `/es/features` | Features (Spanish)                    |

Copy comes from the `landing` namespace of `packages/i18n/messages/{en,es}.json`. Components live in
`src/components/landing/` and render at build time to plain HTML.

## JavaScript on the page

React components render with no `client:*` directive unless they need state.

- **Island:** `UseCases` (the scenario tabs on Home) uses `client:visible`. React and its runtime are
  downloaded only on Home, and only once the tabs scroll into view. Features ships no React.
- **Plain script:** `src/scripts/site-nav.ts` (under 1 kB) handles the mobile menu and keeps the URL
  hash when switching language.

## Run

From the repo root: `bun run dev:landing` (port 3002). In this folder: `bun run build`,
`bun run preview`, `bun run test`, `bun run check-types`.

The landing is not part of the desktop `verify` build filter (the web products stay outside it, like
`web-hono`), so run its build yourself when you change it.

## Deploy

`wrangler.jsonc` serves `dist/` as Cloudflare Workers static assets: no Worker code, no `vars`.

1. `bun run build`
2. `bun run deploy` (Wrangler)
3. In Cloudflare, attach the custom domain `askyui.app` to the `landing` Worker. DNS is not
   configured by this repo.

Optional: `PUBLIC_DASHBOARD_URL` at build time overrides the dashboard host (for example for a preview
deploy). The default is `https://dashboard.askyui.app`.

## Redirects

`public/_redirects` sends the URLs people type on the root domain to the dashboard. Query strings are
kept, so `askyui.app/activate?user_code=ABCD-EFGH` lands on the dashboard with the code.

| From         | To                                      |
| ------------ | --------------------------------------- |
| `/activate`  | `https://dashboard.askyui.app/activate` |
| `/login`     | `https://dashboard.askyui.app/login`    |
| `/account`   | `https://dashboard.askyui.app/login`    |
| `/dashboard` | `https://dashboard.askyui.app/plan`     |

`tests/redirects.test.ts` pins the four rules.

## Account links

"Sign in" goes to `https://dashboard.askyui.app/login`; "Create account" goes to
`https://dashboard.askyui.app/login?mode=signup`.
