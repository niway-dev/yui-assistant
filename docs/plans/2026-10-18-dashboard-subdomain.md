# Plan — landing on askyui.app, account dashboard on dashboard.askyui.app

- **Decision:** [ADR-0052](../adr/0052-landing-and-dashboard-on-separate-hosts.md).
  **Builds on:** ADR-0046 (accounts), ADR-0051 (desktop sign-in through the browser).
- **Design:** Claude Design project `b794d6a2-22f2-442a-850d-f9df797d9a7b`, `Web 4 Dashboard.dc.html`.
  The dashboard in that file is **already built** on `main` (`84ed211`,
  `apps/web-hono/src/components/dashboard/*`). This plan moves it onto its own host and gives
  each tab a URL. It does not redesign it.
- **Working document:** the PR that ships the last phase deletes this file.

## Summary

| Phase                                                    | Branch                      | Runs                    | Touches                                                                              |
| -------------------------------------------------------- | --------------------------- | ----------------------- | ------------------------------------------------------------------------------------ |
| 1 — Dashboard host and routes                            | `feat/dashboard-routes`     | wave 1, parallel with 2 | `apps/web-hono` only                                                                 |
| 2 — Astro landing                                        | `feat/landing-astro`        | wave 1, parallel with 1 | new `apps/landing` only, plus root workspace wiring                                  |
| 3 — Desktop sign-in on the server (device authorization) | `feat/device-authorization` | wave 2, after 1 merges  | `apps/server-hono`, `packages/infra-auth`, `apps/web-hono` `/activate`, desktop copy |

Phases 1 and 2 must not edit each other's files. Phase 1 deletes the landing from `web-hono`;
phase 2 **copies** the landing components into `apps/landing` (it never deletes from
`web-hono`).

## Not in this plan (open, needs the owner)

- **The offer.** The design and ADR-0046 say License $8 / Cloud $24 / 14-day trial / Paddle. The
  2026-10-18 business docs say 30 free questions, then $10 a month, Pro $39, Polar. The
  dashboard keeps ADR-0046's model and copy until a new ADR decides. Do not change prices,
  plan kinds or domain constants in any phase.
- Polar checkout, webhooks, entitlements, the question balance.
- The desktop's real account adapter (it stays simulated; phase 3 only builds the server
  endpoints and the web pages it will call).
- DNS and custom domains. The owner attaches `askyui.app` and `dashboard.askyui.app` in
  Cloudflare when deploying. Phases may add commented instructions, never a `vars` block
  (root `CLAUDE.md`, Wrangler rule).

---

## Phase 1 — Dashboard host and routes (`apps/web-hono`)

**Goal:** `apps/web-hono` becomes the account app that will be served at `dashboard.askyui.app`.
Every page has its own URL, and nothing of the landing remains.

### Routes

| Path                                          | Behaviour                                                                                                                                                                                                                                                                        |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                           | Signed in → redirect `/plan`; signed out → redirect `/login`.                                                                                                                                                                                                                    |
| `/login`                                      | The current `/account` page (sign in, with sign up via `?mode=signup`). Signed-in visitors redirect to `/plan`, or to a safe same-origin `?next=` path.                                                                                                                          |
| `/plan`, `/macs`, `/billing`, `/how`          | The dashboard tabs as routes sharing one layout route (`_dashboard`): header (logo, "Account", Download, email + initials) and side nav. Nav items are links, the active one is highlighted, and the back button works. Session required, else redirect to `/login?next=<path>`. |
| `/settings`                                   | New, in the same layout: name (editable through better-auth `updateUser`), email (read-only), "Sign out of this browser", and a line saying account deletion is by email for now. No new API contract.                                                                           |
| `/account`, `/dashboard`, `/dashboard?plan=…` | Permanent redirects to `/login`, `/plan`, `/plan?plan=…` so old links keep working.                                                                                                                                                                                              |

- Keep the `planIntent` behaviour (`?plan=license|cloud` from the landing's pricing) on `/plan`.
- `/activate` is **not** built here (phase 3), but reserve the name: no route may claim it.
- Leave the template's `_app` routes (`/auth/*`, `/todos`) alone (ADR-0046 keeps them for the
  template's integration tests).

### Remove the landing

Delete `routes/index.tsx` (replaced by the new `/`), `en.tsx`, `es.tsx`, `features.tsx`,
`en_.features.tsx`, `es_.features.tsx`, `components/landing/**`, and any `lib/seo` /
`lib/locale-routing` code left unused. Remove the landing prerender config from
`vite.config.ts`. Set every dashboard page to `noindex`.

### Host configuration

- One `DASHBOARD_URL` / `LANDING_URL` pair in `apps/web-hono/src/config.ts` (defaults
  `https://dashboard.askyui.app` / `https://askyui.app`, overridable through the existing env
  mechanism). Use it for the "Yui" logo link and for Download (→ `LANDING_URL/#get-yui`).
- Document in `apps/server-hono/.env.example` (not wrangler) that `CORS_ORIGIN` and the
  better-auth base URL must be the dashboard origin, and that the OAuth redirect URIs are
  `https://dashboard.askyui.app/api/auth/callback/<provider>`.

### Tests and checks

- Route tests: `/` redirects both ways; `/plan` without a session redirects to
  `/login?next=/plan`; `?next=` rejects an absolute or protocol-relative URL; the three legacy
  redirects.
- Move the existing dashboard tests to the new routes. The tab state becomes the URL.
- `/settings`: name save calls `authClient.updateUser`.
- From the repo root: `bun run build --filter='@invisible-assistant/*'`, then in
  `apps/web-hono`: `bun run check-types`, `bun run test`, `bun run build`. All must exit 0.

### Docs

- `apps/documentation/src/content/docs/authentication*.mdx` (and quick-reference) where they
  name `/account`, `/dashboard` or the host.
- ADR-0052 Status: "accepted; dashboard host implemented (phase 1); landing pending" if phase 2
  has not merged. Update the `docs/adr/README.md` row to match.

---

## Phase 2 — Astro landing (`apps/landing`)

**Goal:** `askyui.app` is a static Astro site with the same pages and copy as today's landing,
shipping no React runtime unless a component needs it.

### Steps

1. Scaffold `apps/landing` (Astro, the version `apps/documentation` uses unless it is too old
   for `@astrojs/react`), with `@astrojs/react` and Tailwind. Use the same Tailwind setup and
   fonts as `web-hono`'s landing. Package name `landing`.
2. **Copy** (do not move) `apps/web-hono/src/components/landing/**` and what it imports
   (`lib/seo`, `lib/locale-routing`, the `config` constants it needs, the global styles) into
   `apps/landing/src`. Replace TanStack Router links with plain `<a href>`.
3. Pages: `/` (English home, canonical `/en`), `/en`, `/es`, `/en/features`, `/es/features`,
   rendering the React components **without** a `client:*` directive. If a component needs
   interaction (scenario switcher, mobile menu), either give that single island `client:visible`
   or rewrite it as a small inline script. List every island in the PR.
4. SEO parity: the same `<title>`, description, canonical, hreflang and OG tags `landingHead`
   produces today.
5. Account links point to the dashboard host: "Sign in" → `https://dashboard.askyui.app/login`,
   "Get started" → `/login?mode=signup`, pricing CTAs → `/login?mode=signup&next=/plan?plan=<kind>`
   (match what phase 1 accepts).
6. `public/_redirects`: `/activate` → `https://dashboard.askyui.app/activate` (301, keep the
   query string), `/login`, `/account` and `/dashboard` → the dashboard equivalents.
7. `wrangler.jsonc` for static assets only (`assets.directory: "dist"`, no `main`, no `vars`),
   with `compatibility_date` identical to the other `wrangler.jsonc` files.
8. Root wiring: workspace, turbo `build`, `dev:landing` script. Do not add it to the desktop's
   `verify` gate (the web products stay outside it, like `web-hono`).

### Checks

- `cd apps/landing && bun run build` exits 0. Output has the five pages. Grep `dist` to show
  that pages without islands contain no `react-dom` chunk.
- A small vitest or Astro check is optional. At minimum, a test that the redirects file
  contains the four rules.
- Report the JS bytes shipped per page against the current `web-hono` landing build, measured
  from both build outputs. ADR-0052's reopen condition depends on this.

### Docs

- A short `apps/landing/README.md` (what it is, how to run and deploy, the redirects).
- ADR-0052 Status / README row updated to the merged state (coordinate: whichever of phases 1
  and 2 merges second sets "implemented").

---

## Phase 3 — Device authorization (wave 2, after phase 1 merges)

**Goal:** the server side of ADR-0051. A Mac gets a device code, the person types it at
`askyui.app/activate` (redirected to `dashboard.askyui.app/activate`), confirms "Sign in to Yui
on this Mac?", and the Mac's polling receives a session. The desktop stays on its simulated
adapter. This phase makes the real one possible, and tests it with HTTP calls.

### Steps

1. **Upgrade better-auth** in the root catalog from `1.4.18` to the latest `1.6.x` (≥ 1.6.11,
   CVE-2026-45337 per `business/desktop-sign-in-and-entitlements.mdx`). Fix breaking changes
   in `packages/infra-auth`, `apps/server-hono`, `apps/web-hono`. Every existing auth test
   must still pass.
2. Enable the **`deviceAuthorization` plugin** in `apps/server-hono/src/lib/auth.ts`:
   `verificationUri` = `${DASHBOARD_URL}/activate`, a 10-minute code lifetime (matches the
   desktop copy), the polling interval from the plugin's default, and a client id allow-list
   containing only the desktop app's id (`yui-desktop`). Run `bun run db:push` locally only if
   the plugin adds tables. Add those tables to the Drizzle schema the repo already owns.
3. **`/activate`** in `apps/web-hono` (in the layout, but reachable signed out, which sends the
   visitor to `/login?next=/activate?user_code=…` first):
   - code entry (8 characters, formatted `XXXX-XXXX`, pasted or typed, prefilled from
     `?user_code=`);
   - confirmation "Sign in to Yui on this Mac?" showing the signed-in email, with Authorize /
     Not me (deny), and "Switch account";
   - result pages: signed in ("Return to Yui. This tab can be closed."), denied ("No
     problem…"), expired or invalid code ("This sign-in link expired…").
     Copy comes from `App 4 Sign-in and Billing.dc.html`, web side.
4. **Register the Mac** on approval: create or refresh its row in the existing `device` table
   (ADR-0046) as part of the approval. If the plugin cannot hook there, do it on the first
   authenticated call from the device session. Document which one.
5. **Desktop copy only:** change `yui.app` to `askyui.app` in `packages/i18n` and in the
   simulated adapter's `verificationUrl` (`askyui.app/activate`). No adapter logic changes.
6. Integration test against the Worker (the repo's existing server test setup): request a code,
   approve it as a signed-in user, poll, and get a token. Expired and denied codes return the
   plugin's errors.

### Docs

- ADR-0051 Status: server device authorization implemented; desktop real adapter and deep
  links still not built. Add a dated Amendment with the actual endpoints and client id.
- ADR-0046 dated Amendment: the better-auth version and the new plugin.
- `apps/documentation/.../business/desktop-sign-in-and-entitlements.mdx` is a notebook. Leave
  it, or add one status line.
- This plan file is deleted in this phase's PR.

---

## Rules for every phase

- Read the root `CLAUDE.md` first. Everything committed is in English. Use oxfmt, not
  prettier. Write conventional commits, each ending with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never claim a page works in a browser unless you opened it. The PR says "not verified live"
  otherwise.
- Report: commits, the exact check commands with exit codes and counts, deviations from this
  plan and why, and what was not verified.
