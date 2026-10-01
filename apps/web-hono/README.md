# web-hono

The web product's home: Yui's public landing site, plus the template's auth/todos example
backed by `apps/server-hono`. TanStack Start on Cloudflare Workers (DDD + Hexagonal
Client-Server Hono pattern — see the repo's root `CLAUDE.md` and `.claude/architecture.md`).

## Run it

```bash
# from the repo root
bun install
bun run --cwd apps/web-hono dev     # http://localhost:3001
```

The landing routes (`/`, `/en`, `/es`) render with no server data, no auth and no oRPC call,
so they come up even with `apps/server-hono` NOT running. Auth and `/todos` need
`apps/server-hono` running and `VITE_SERVER_URL` pointed at it (`.env`).

## Routing shape

- `/`, `/en`, `/es` — the landing (`src/routes/index.tsx`, `en.tsx`, `es.tsx`). `/` renders the
  English page; its canonical URL is `/en` (see `src/lib/seo.ts`'s `rel="canonical"`). These
  routes are siblings of `src/routes/_app.tsx`, not children of it, so none of that layout's
  chrome or session fetch runs for them.
- `src/routes/_app.tsx` — a pathless layout wrapping the template's `Header`, `Toaster`, and the
  dev-only router/query devtools. Its `beforeLoad` is the only place that calls
  `getAuthSession()`; every route nested under it (`auth/login`, `auth/signup`,
  `_authenticated` and its `todos` child) reads `isAuthenticated`/`session` from that context
  instead of fetching its own.
- `src/routes/api/*` — the oRPC/Better Auth proxy to `apps/server-hono`, unaffected by the above.

## Build and prerender

```bash
bun run --cwd apps/web-hono build
```

`vite.config.ts` prerenders exactly `/`, `/en` and `/es` to static HTML
(`tanstackStart({ pages: [...], prerender: { enabled: true, crawlLinks: false } })`) while every
other route keeps running through the SSR Worker entry in `wrangler.jsonc`'s `main` — this app is
a hybrid, not a fully static site like the old `apps/web` was. The build emits
`dist/client/index.html`, `dist/client/en/index.html` and `dist/client/es/index.html` alongside
the hashed JS/CSS assets that hydrate them; `/auth/*` and `/todos` have no prerendered HTML and
are served by the Worker per request.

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
`/api/*` proxy. Not yet deployed — see `docs/progress.md` for what's outstanding (the real
`DOWNLOAD_URL`, no live domain for `SITE_URL`/hreflang yet).

```bash
bun run --cwd apps/web-hono deploy
```
