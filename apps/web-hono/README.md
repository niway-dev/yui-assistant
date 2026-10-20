# web-hono

The web product's home, served at `askyui.app` ([ADR-0055](../../docs/adr/0055-one-web-app-landing-and-dashboard-under-path.md)):
Yui's public landing site (prerendered) and the signed-in account dashboard (`/dashboard/*`,
client-rendered), backed by `apps/server-hono`, plus the template's auth/todos example.
TanStack Start on Cloudflare Workers (DDD + Hexagonal Client-Server Hono pattern — see the repo's
root `CLAUDE.md` and `.claude/architecture.md`).

## Run it

```bash
# from the repo root
bun install
bun run --cwd apps/web-hono dev     # http://localhost:3001
```

The landing routes render with no server data, no auth and no oRPC call, so they come up even
with `apps/server-hono` NOT running. `/login`, `/dashboard/*`, `/auth/*` and `/todos` need
`apps/server-hono` running and `VITE_SERVER_URL` pointed at it (`.env`).

## Routing shape

| Path                                                                                                | What it is                                                                                                                                |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `/`, `/en`, `/es`, `/features`, `/en/features`, `/es/features`                                      | The landing. Prerendered. `/` renders the English page; its canonical URL is `/en` (`src/lib/seo.ts`).                                    |
| `/login`                                                                                            | Sign in; `?mode=signup` for sign up; `?next=` is a same-origin path to land on (anything else dropped). Default landing: `/dashboard`.    |
| `/dashboard`                                                                                        | Redirects to `/dashboard/plan`.                                                                                                           |
| `/dashboard/plan`, `/dashboard/macs`, `/dashboard/billing`, `/dashboard/how`, `/dashboard/settings` | The dashboard, one URL per tab, under the `/dashboard` layout (`src/routes/dashboard.tsx`). No session redirects to `/login?next=<path>`. |
| `/account`                                                                                          | Permanent (301) redirect to `/login`, so old links keep working (`/account` becomes `/login?mode=signup`).                                |
| `/auth/*`, `/todos`                                                                                 | The template's example, under `_app`. Kept for its integration tests (ADR-0046).                                                          |
| `/api/*`                                                                                            | The oRPC and Better Auth proxy to `apps/server-hono`.                                                                                     |

`/activate` is reserved for the desktop sign-in page (a later phase): no route may claim it.

- `src/routes/dashboard.tsx` is the layout for `/dashboard/*`. It sets `ssr: false` (TanStack
  Router's per-route option), so the server sends only the document shell and the browser renders
  the page; it checks the session and renders the header and side nav
  (`components/dashboard/dashboard-shell.tsx`). The landing routes are not affected.
- `src/routes/_app.tsx` wraps the template's `Header`, `Toaster` and dev-only devtools. Its
  `beforeLoad` is the only place the template's pages read the session from. The landing, `/login`
  and `/dashboard/*` are siblings of it, not children, so none of that chrome runs for them.

## Build and prerender

```bash
bun run --cwd apps/web-hono build
```

`vite.config.ts` prerenders exactly the six landing pages to static HTML
(`tanstackStart({ pages: [...], prerender: { enabled: true, crawlLinks: false, autoStaticPathsDiscovery: false } })`)
while every other route keeps running through the SSR Worker entry in `wrangler.jsonc`'s `main`.
The build emits `dist/client/index.html`, `dist/client/{en,es}/index.html` and
`dist/client/{features,en/features,es/features}/index.html` alongside the hashed JS/CSS assets;
`/login`, `/dashboard/*`, `/auth/*` and `/todos` have no prerendered HTML and are served by the
Worker per request.

## i18n

Landing copy lives in `packages/i18n/messages/{en,es}.json` under the `landing.*` namespace,
loaded through `@invisible-assistant/i18n` (ADR-0004). `src/lib/locale-routing.ts` maps a
pathname to its locale and computes the nav's EN/ES switch target; it has its own unit test in
`src/lib/__tests__/locale-routing.test.ts`.

## web-ui and the Chicha palette

This app imports `@invisible-assistant/web-ui`, which ships from `dist/`, not `src/` — see the
hub's [web-ui-package](https://github.com/csdev19/general-knowledge/blob/main/web/web-ui-package.md)
doc. `bun run verify` at the repo root builds it first; running this app's own
`build`/`check-types` directly without that step can fail with "Cannot find module" if
`packages/web-ui/dist` doesn't exist yet.

`src/index.css` is the one Tailwind source for this app (hub:
[tailwind-v4-split-css-cascade](https://github.com/csdev19/general-knowledge/blob/main/web/tailwind-v4-split-css-cascade.md)):
`@import "@invisible-assistant/web-ui/styles.css"` first, then the Llimp'i Chicha palette
overrides (`:root` tokens, `@theme inline` fonts/glows, the reveal/mask CSS) that retint every
shadcn component for the landing without touching the components the auth/todos pages still use
unstyled.

## Deploy

Cloudflare Workers, `wrangler.jsonc`, with a `services` binding to `server-hono-api` for the
`/api/*` proxy. Not yet deployed — what was outstanding (the real
`DOWNLOAD_URL`, whether the Worker is served on `askyui.app`) is last recorded in the
[archived Home v2 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#public-site-home-v2-pricing-and-the-askyuiapp-domain-2026-10-18). The whole web product is one origin:
`apps/server-hono`'s `CORS_ORIGIN` and `BETTER_AUTH_URL` are that origin (see
`apps/server-hono/.env.example`).

```bash
bun run --cwd apps/web-hono deploy
```
