# Release readiness tracker

A working checklist for the first public release (the askyui.app web app plus the macOS desktop
build). Tick an item only when its PR is merged on `main`, and link that PR. The release PR deletes
this file.

Status on 2026-10-19: nothing below is ticked. Nothing here has been verified live.

## 1. Web: the dashboard lives under `askyui.app/dashboard`

The owner chose one TanStack Start app over two hosts (closing comment on #182). The landing stays
prerendered in `apps/web-hono`; the account dashboard moves under `/dashboard` as client-rendered
routes (`ssr: false`).

- [ ] The port PR is merged: the dashboard pages (`plan`, `macs`, `billing`, `how`, `settings`) and
      their tests from #181 live under `/dashboard`, `/login` works, and the landing keeps its
      Home v2 from #185. (Handled in another session; branch `feat/dashboard-under-path`.)
- [ ] That PR adds the ADR recording "one app, dashboard under a path" and updates ADR-0029's
      Status line. It cannot reuse number 0052, which is now Polar billing.
- [ ] #181 is closed after the port merges. It is the port's source, so do not close it earlier.
- [ ] #180 is closed. Its ADR (separate hosts) was reversed, and it conflicts with `main`.

## 2. Web: the desktop can sign in for real

- [ ] Device authorization is re-planned for `askyui.app/dashboard/activate`. The previous plan
      only exists in #180, which is being closed.
- [ ] better-auth is upgraded (≥ 1.6.11) and the `deviceAuthorization` plugin is enabled.
- [ ] The `/activate` page and "Sign in to Yui on this Mac?" (Authorize / Not me / Switch account)
      are merged.
- [ ] Desktop copy says `askyui.app`, not `yui.app` (Settings › Account, device-code panel,
      ADR-0054's `yui.app/auth/desktop`).
- [ ] The desktop's real account adapter replaces `SimulatedAccountAdapter`
      (`apps/desktop/src/main/index.ts`), or the release explicitly ships the simulated one hidden.
- [ ] A real email sender is wired. Today the sign-in code or link only prints to the server
      console.

## 3. Decisions that are still proposed

Each one needs a "ship in this release" or "not in this release" from the owner.

- [ ] ADR-0052, Polar billing behind a port: proposed, not implemented.
- [ ] ADR-0053, launch pricing and question allowance: proposed; the 500-question allowance is
      provisional. The landing on `main` already publishes prices (#185).
- [ ] ADR-0054, an account for every mode: proposed; onboarding v2 still lets Local and BYOC
      continue without signing in.

## 4. Desktop release hardening

- [ ] #167 (audits, release-hardening plan, backlog epics): answer its eight owner questions and
      merge or close it. Its base, `feat/home-v2-design`, is 12 commits ahead of `main` and is not
      merged; check whether threads v0 (#169–#172) superseded it before merging anything from it.
- [ ] The P0 items of that plan are merged, or explicitly deferred.

## 5. Old open PRs: merge, close or leave out

- [ ] #51, Infisical secrets migration and R2 distribution groundwork (last updated 2026-09-21).
- [ ] #45, opt-in PostHog telemetry (2026-09-13).
- [ ] #47, Flit latency analysis, draft (2026-09-16).
- [ ] #38, ignore the worktree directory (2026-09-10).

## 6. Deploy and final checks on `main`

- [ ] DNS and the Cloudflare custom domain for `askyui.app` point at the web Worker; the API
      Worker is reachable through the `API_SERVICE` binding.
- [ ] The web build has `VITE_SERVER_URL` set; without it the build fails its env validation.
- [ ] `bun run verify` exits 0 on `main`.
- [ ] The desktop package builds and is signed and notarised (`release-desktop.yml`, arm64).
- [ ] Smoke test in the running apps: landing in EN and ES, sign in on the web, the dashboard
      pages, desktop sign-in through the browser and the device code, one Local call, one Cloud
      call.
