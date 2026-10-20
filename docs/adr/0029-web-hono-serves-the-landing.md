# ADR 0029 — `apps/web-hono` serves Yui's landing site; `apps/web` is retired

- **Status:** accepted. Supersedes, in part, ADR-0003's "`apps/web-hono` stays inert" clause.
  Amended by [ADR-0055](0055-one-web-app-landing-and-dashboard-under-path.md) and
  [ADR-0063](0063-apps-named-by-role-workers-named-yui.md) (renamed apps).
- **Date:** 2026-10-01
- **Supersedes (in part):** `docs/adr/0003-overlay-stack-and-electron-pin.md`'s decision to
  keep `apps/web-hono`/`apps/server-hono` inert alongside the desktop overlay build.

## Context

Yui's public landing site (10 sections, EN/ES, prerendered — see [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#yui-landing-site-appsweb-10-sections-enes-prerendered-2026-10-01)'s
2026-10-01 entry) was built as a brand-new app, `apps/web`: a fully static TanStack Start site
with no server data, no auth and no oRPC, deployed as its own Cloudflare Workers static-assets
site alongside `apps/web-hono` (the template's DDD + Hexagonal Client-Server Hono pattern — auth,
a Todo CRUD example, kept inert per ADR-0003 since there was no real product need for a server
component yet).

The owner is about to add a database and a real Cloudflare environment to `apps/web-hono` for the
product this repository is actually building toward. Having the landing live in a second,
unrelated app (`apps/web`) that duplicates `apps/web-hono`'s Tailwind/web-ui setup, its own
`wrangler.jsonc`, and its own CI build step is overhead with no benefit once `apps/web-hono`
becomes the web product's real home: every new web surface this product needs — the landing,
auth, and whatever the DB-backed features turn into — belongs under one Worker, not two.

## Decision

Move the landing's routes, components, styles, `lib/`, `config.ts`, tests and vitest config from
`apps/web` into `apps/web-hono`, and delete `apps/web`.

| Decision                                                                                                                                                                                    | Why                                                                                                                                                                                                                                                                                                                       | ADR                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Landing routes (`/`, `/en`, `/es`) live in `apps/web-hono`, as siblings of a new pathless layout, not children of it                                                                        | The template's session fetch and `Header` chrome must not run for the landing — a sibling route never enters that subtree, so no conditional skip logic is needed inside shared code                                                                                                                                      | This ADR                        |
| A new pathless layout route (`src/routes/_app.tsx`) owns the template's `Header`, `Toaster`, devtools, and the one `getAuthSession()` call, scoped to `auth/*` and `_authenticated`/`todos` | Minimum restructuring: the template's own behavior (and its one real redirect-after-login bug class) is preserved exactly, just re-parented                                                                                                                                                                               | This ADR                        |
| `apps/web-hono` stays an SSR Worker; only `/`, `/en`, `/es` are prerendered to static HTML via `tanstackStart({ pages: [...], prerender: { enabled: true, crawlLinks: false } })`           | This TanStack Start version supports a fixed prerendered page list alongside an SSR fallback for everything else — `crawlLinks: true` (apps/web's old setting) would also try to statically render the template's SSR-only `auth`/`todos` routes it can reach by link, which is wrong for routes that need a live session | This ADR                        |
| `apps/web-hono/src/index.css` keeps `@import "@invisible-assistant/web-ui/styles.css"` first, then the Llimp'i Chicha palette overrides ported from `apps/web/src/styles/theme.css`         | Same cascade-order rule `packages/web-ui/src/index.ts`'s own comment documents — web-ui's names, then this app's one retint                                                                                                                                                                                               | None (reuses the existing rule) |
| `apps/web` is deleted outright, not archived or merged as a separate workspace package                                                                                                      | No reason for two web apps once one Worker can serve both surfaces; see "Alternatives rejected"                                                                                                                                                                                                                           | None                            |

## Open questions

None — this is a mechanical port plus the minimum restructuring the port requires. The eventual
database/Cloudflare-env work the owner mentioned is out of scope here (see Non-goals).

## Out of scope

- Any database or Cloudflare environment change to `apps/web-hono` — that is separate, upcoming
  work this ADR does not anticipate beyond leaving room for it.
- Touching `apps/server-hono` or `apps/documentation`.
- Modifying any package under `packages/` beyond the `landing.*` i18n keys, which already existed
  from the original `apps/web` build and needed no change.
- Deploying the merged app, picking a real `SITE_URL`, or shipping a real `DOWNLOAD_URL` — both
  remain the placeholders `apps/web` shipped with ([`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#yui-landing-site-appsweb-10-sections-enes-prerendered-2026-10-01)).

## Alternatives rejected

- **Keep `apps/web` as a separate, permanently static app, and let `apps/web-hono` stay
  inert.** This is the status quo this ADR replaces. Rejected because the owner's upcoming
  DB/env work makes `apps/web-hono` the real web product going forward, and a second,
  almost-identical Tailwind/web-ui/TanStack Start app serving one of ten total routes is
  duplicated setup (two `wrangler.jsonc`, two Tailwind configs, two CI build steps) for no
  product reason.
- **Merge the two apps by making `apps/web-hono` fully static too (drop its SSR Worker
  entirely).** Rejected: `apps/web-hono`'s auth and todos routes need a live session on every
  request (`getAuthSession()`'s cookie-based lookup), which a static site cannot do. The hybrid
  (prerender three routes, SSR the rest) is what this TanStack Start version is built for.
- **Give the landing its own subdomain/Worker but share the monorepo packages.** Rejected: this
  is operationally identical to today's two-Workers setup (two deploys, two `wrangler.jsonc`) and
  solves nothing the merge doesn't already solve more simply.

## Consequences

- `apps/web` is gone; its package name (`web`) no longer exists in the workspace. `bun run
dev:web` is removed from the root `package.json`; `bun run dev:web-hono` now also serves the
  landing.
- `apps/web-hono/src/routes/__root.tsx` no longer renders the template's `Header` or runs
  `getAuthSession()` for every route — both moved into `src/routes/_app.tsx`. The root's default
  `<title>` is "Yui", not "Monorepo Template"; landing routes override it via the ported
  `src/lib/seo.ts`. `<html lang>` follows the locale on landing routes and falls back to "en" on
  every other route, via the ported `src/lib/locale-routing.ts`.
- `apps/web-hono`'s build now emits three prerendered HTML files (`dist/client/index.html`,
  `dist/client/en/index.html`, `dist/client/es/index.html`) alongside the SSR Worker that still
  handles `auth/*`, `todos`, and `api/*`.
- `apps/web-hono/package.json` gains the landing's dependencies (`@invisible-assistant/i18n`, the
  Fontsource packages) and its `test`/`check-types` scripts; `apps/web-hono` now has its own
  Vitest suite (the locale-routing unit tests and the landing-page smoke test), where before it
  had none.
- [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#yui-landing-site-moves-into-appsweb-hono-appsweb-deleted-2026-10-01)'s landing entry, this repository's `CLAUDE.md`, and `docs/adr/0003`'s status
  line are updated to say `apps/web-hono` is no longer inert and now hosts the landing.

## Non-goals

- Deciding or implementing the database/Cloudflare-env work the owner is about to add to
  `apps/web-hono`. This ADR only makes room for it by retiring the duplicate app first.
- Unifying the Todo example's domain with anything the landing needs — the landing has no domain
  logic of its own and none is added here.
- Changing `apps/server-hono` or `apps/documentation` in any way.

## Reopen when

A real product need reappears for a landing site that must be fully static with zero Worker
runtime (for example, a CDN-only deployment target that cannot run an SSR Worker at all) — revisit
whether the landing should be split back out, this time weighed against the duplication cost this
ADR just removed.

## Amendments

- **2026-10-16 (PR #148).** The landing gains a Features page at `/features`, `/en/features`
  and `/es/features`, so the build prerenders six public pages, not three. Behaviour and copy
  come from `docs/specs/2026-10-15-yui-website-implementation-brief.md` and
  `docs/specs/2026-10-15-yui-website-copy.md`. `DOWNLOAD_URL` is `null` until a public build
  exists; every primary CTA then points at Home's use cases instead of a download. The decision
  of this ADR is unchanged.
- **2026-10-19 ([ADR-0055](0055-one-web-app-landing-and-dashboard-under-path.md)).** The
  signed-in account pages live in this same app under `/dashboard/*` (client-rendered,
  `ssr: false`), with `/login` at the root and `/account` redirecting to it. A split into a
  separate dashboard host and an Astro landing was considered and rejected. This ADR's decision is
  unchanged: `apps/web-hono` serves the landing, prerendered.
- **2026-10-20 ([ADR-0063](0063-apps-named-by-role-workers-named-yui.md)).** `apps/web-hono` is
  now `apps/web` (Worker `yui-web`) and `apps/server-hono` is `apps/api` (Worker `yui-api`). The
  `apps/web` this ADR retires is the earlier Astro landing, a different app. The decision of this
  ADR is unchanged.
