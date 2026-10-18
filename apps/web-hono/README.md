# web-hono

The web product's account app, served at `dashboard.askyui.app` ([ADR-0052](../../docs/adr/0052-landing-and-dashboard-on-separate-hosts.md)):
sign in, plan, Macs, billing, settings, backed by `apps/server-hono`, plus the template's
auth/todos example. TanStack Start on Cloudflare Workers (DDD + Hexagonal Client-Server Hono
pattern — see the repo's root `CLAUDE.md` and `.claude/architecture.md`). The public landing
(`askyui.app`) is a separate app and is not rendered here.

## Run it

```bash
# from the repo root
bun install
bun run --cwd apps/web-hono dev     # http://localhost:3001
```

Every page needs `apps/server-hono` running and `VITE_SERVER_URL` pointed at it (`.env`), because
every page checks the session. The two public hosts default to production and can be overridden
with `VITE_DASHBOARD_URL` / `VITE_LANDING_URL` (see `.env.example`, `src/config.ts`).

## Routing shape

| Path                                              | What it is                                                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `/`                                               | No page. Signed in goes to `/plan`, signed out to `/login`.                                                  |
| `/login`                                          | Sign in; `?mode=signup` for sign up; `?next=` is a same-origin path to land on (anything else dropped).      |
| `/plan`, `/macs`, `/billing`, `/how`, `/settings` | The dashboard, one URL per tab, under the `_signed-in` layout. No session redirects to `/login?next=<path>`. |
| `/account`, `/dashboard`                          | Permanent (301) redirects to `/login` and `/plan`, so old links keep working.                                |
| `/auth/*`, `/todos`                               | The template's example, under `_app`. Kept for its integration tests (ADR-0046).                             |
| `/api/*`                                          | The oRPC and Better Auth proxy to `apps/server-hono`.                                                        |

`/activate` is reserved for the desktop sign-in page (a later phase): no route may claim it.

- `src/routes/_signed-in.tsx` is the pathless layout that checks the session and renders the
  header and side nav (`components/dashboard/dashboard-shell.tsx`). It is named `_signed-in`
  because the router generator cannot tell `_dashboard` and the legacy `/dashboard` apart.
- `src/routes/_app.tsx` wraps the template's `Header`, `Toaster` and dev-only devtools. Its
  `beforeLoad` is the only place the template's pages read the session from.
- Every page is `noindex` (set once in `__root.tsx`).

## Build

```bash
bun run --cwd apps/web-hono build
```

Nothing is prerendered: every route runs through the SSR Worker entry in `wrangler.jsonc`'s
`main`, and `dist/client` holds only hashed assets.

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
shadcn component for the account pages without touching the components the auth/todos pages still use
unstyled.

## Deploy

Cloudflare Workers, `wrangler.jsonc`, with a `services` binding to `server-hono-api` for the
`/api/*` proxy. Not yet deployed. The owner attaches `dashboard.askyui.app` as a custom domain
in Cloudflare; `apps/server-hono`'s `CORS_ORIGIN` and `BETTER_AUTH_URL` must then be that origin
(see `apps/server-hono/.env.example`).

```bash
bun run --cwd apps/web-hono deploy
```
