# web

Yui's public landing site: a fully prerendered TanStack Start app with no server
data, no auth and no oRPC (see the repo's root `CLAUDE.md`). Two locales — `/en`
and `/es` — plus `/` which renders the English page (ADR-0004, `@invisible-assistant/i18n`).

## Run it

```bash
# from the repo root
bun install
bun run --cwd apps/web dev     # http://localhost:3002
```

## Build and prerender

```bash
bun run --cwd apps/web build
```

Prerendering is configured in `vite.config.ts` (`tanstackStart({ prerender: { enabled: true, crawlLinks: true } })`).
The build emits static HTML for every discovered route under `dist/client/`,
e.g. `dist/client/en/index.html` and `dist/client/es/index.html`, alongside the
hashed JS/CSS assets that hydrate them.

## Preview a production build locally

```bash
bun run --cwd packages/web-ui build   # web-ui ships from dist/, not src/ — see below
bun run --cwd apps/web build
bun run --cwd apps/web serve           # vite preview
```

See the knowledge hub's
[local-preview](https://github.com/csdev19/general-knowledge/blob/main/web/local-preview.md)
and
[tailwind-v4-split-css-cascade](https://github.com/csdev19/general-knowledge/blob/main/web/tailwind-v4-split-css-cascade.md)
for why a production build can differ from `dev` (CSS bundle splitting,
workspace package resolution) and the one Tailwind-source rule this app
follows in `src/styles/theme.css`.

## Deploy

Cloudflare Workers static assets, the same shape as `apps/web-hono`
(`wrangler.jsonc`), except `assets.run_worker_first` is `false` and there's no
`services` binding — every route is static, so nothing needs the Worker to run
per request.

```bash
bun run --cwd apps/web deploy
```

Not yet deployed — see `docs/progress.md` for what's outstanding (the real
`DOWNLOAD_URL`, the macOS 15+ screen-capture claim, no live domain for
`SITE_URL`/hreflang yet).

## i18n

Landing copy lives in `packages/i18n/messages/{en,es}.json` under the
`landing.*` namespace, loaded through `@invisible-assistant/i18n` like every
other string in this repo (ADR-0004). `src/lib/locale-routing.ts` maps a
pathname to its locale and computes the nav's EN/ES switch target; it has its
own unit test in `src/lib/__tests__/locale-routing.test.ts`.

## web-ui

This app imports `@invisible-assistant/i18n` and `Button` from
`@invisible-assistant/web-ui`. The web-ui package ships from `dist/`, not
`src/` — see the hub's
[web-ui-package](https://github.com/csdev19/general-knowledge/blob/main/web/web-ui-package.md)
doc. `bun run verify` at the repo root builds it first; running `apps/web`'s
own `build`/`check-types` directly without that step can fail with "Cannot
find module" if `packages/web-ui/dist` doesn't exist yet.
