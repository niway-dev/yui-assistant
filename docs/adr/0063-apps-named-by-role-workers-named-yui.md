# ADR 0063 — Apps are named by role (`apps/web`, `apps/api`); their Workers carry the product name (`yui-web`, `yui-api`)

- **Status:** accepted (2026-10-20, owner request: "renómbralas para que sepamos qué hace cada una
  y que tenga el nombre del producto Yui assistant"). Implemented on `refactor/rename-apps-yui`;
  the renamed Workers have not been deployed yet.
- **Date:** 2026-10-20
- **Amends:** [ADR 0029](0029-web-hono-serves-the-landing.md) and
  [ADR 0057](0057-release-units-desktop-and-web-api.md) — the paths and Worker names they cite.
  Their decisions stand.

## Context

The web product's two apps were named after the framework they use, not what they do:
`apps/web-hono` (TanStack Start: the landing on askyui.app and the dashboard) and
`apps/server-hono` (Hono + oRPC: the API). Their Cloudflare Workers were `web-hono` and
`server-hono-api`. Nothing in those names says they belong to Yui, and the Cloudflare account also
hosts other projects (the Niway sender, ADR 0056).

## Decision

| Before                                 | After                  | What it is                                             |
| -------------------------------------- | ---------------------- | ------------------------------------------------------ |
| `apps/web-hono` (pkg `web-hono`)       | `apps/web` (pkg `web`) | Landing, `/login` and `/dashboard/*` on askyui.app     |
| `apps/server-hono` (pkg `server-hono`) | `apps/api` (pkg `api`) | Better Auth + oRPC API                                 |
| Worker `web-hono`                      | Worker `yui-web`       | Serves askyui.app                                      |
| Worker `server-hono-api`               | Worker `yui-api`       | Reached by `yui-web` through the `API_SERVICE` binding |

1. **Directories and workspace packages say the role.** The repository already belongs to the
   product, so a `yui-` prefix there would only repeat it.
2. **Workers carry the product name**, because the Cloudflare dashboard and the `workers.dev`
   address are seen next to other projects' Workers.
3. **Release identifiers do not change.** The release-please components stay `web-api` and `api`,
   so tags keep their sequence (`web-api-v*`, `api-v*`); only the package paths in
   `release-please-config.json` and `.release-please-manifest.json` move.
4. **`apps/desktop` and `apps/documentation` keep their names**: they already say their role.

## Alternatives rejected

- **`yui-` prefix on every directory** (`apps/yui-web`, `apps/yui-api`, `apps/yui-desktop`).
  Repeats the repository's own product and would move `apps/desktop`, whose signing and release
  pipeline has nothing to gain from it.
- **Rename only the Workers.** Smaller, but leaves the framework name in every path a reader meets
  first.
- **Renaming the release components** to match. Breaks the tag sequence release-please uses to find
  the previous release.

## Consequences

- `apps/web` was also the name of the old Astro landing that ADR 0029 retired. In ADRs dated before
  this one, `apps/web` means that retired app, `apps/web-hono` means today's `apps/web`, and
  `apps/server-hono` means `apps/api`. Their text is not rewritten.
- The first deploy after this creates two new Workers. `web-hono` and `server-hono-api` stay on the
  account until someone deletes them by hand, and their secrets are not copied; the deploy workflow
  uploads every secret again to the new Workers.
- If the old `web-hono` Worker still holds the `askyui.app` custom domain, the domain must be
  detached from it (Cloudflare dashboard → Workers → `web-hono` → Domains) before `yui-web` can claim
  it.
- The GitHub variable `VITE_SERVER_URL` (environment `production`) becomes
  `https://yui-api.<account>.workers.dev`. Calls go through the service binding, so the host is not
  used for routing, but the value must be an absolute URL: the proxy builds a `Request` from it.
- Root scripts are `dev:web` and `dev:api`; turbo filters use `web` and `api`.

## Non-goals

- Renaming the repository, the `@invisible-assistant/*` packages, or the release tags.
- Changing what either app does or how they are deployed.

## Reopen if

- The repository starts hosting a second product's web or API app, so `web` and `api` no longer
  identify one app each.

## Amendment (2026-10-27)

`yui-api` no longer has a public `workers.dev` or preview URL ([ADR 0084](0084-api-public-hardening-rate-limit-csrf-no-direct-url.md)). `VITE_SERVER_URL` is still an absolute URL the proxy builds a `Request` from, but its host does not resolve publicly and is not used for routing.
