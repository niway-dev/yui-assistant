# Research: fewer unit tests, parallel Electron e2e (2026-10-19)

Honesty note: web search returned many vendor blogs and secondary summaries. Items are tagged
[verified] (page fetched), [secondary] (search snippet only), [not verified], or [my knowledge].

## 1. Migrations from many unit tests to fewer, broader tests

- Sazabi, one PR deleting 811,883 lines of unit tests (+166/-811,883), founder Sherwood Callaway.
  [secondary, via TestMuAI article, fetched]. Reasons given: tests lock in sloppy code, slow agents and CI, cost tokens.
  No results reported yet; the article does not say what was kept. Counterpoint (Nate Berkopec): you then need far more
  acceptance/integration/e2e tests. Links: https://www.testmuai.com/blog/agentic-e2e-testing-pyramid/ ,
  https://x.com/shcallaway/status/2106142042405453879 , https://x.com/nateberkopec/status/2106202700853706835 (X links not opened).
- AI-era "mirror tests" argument: delete tests that retrace implementation, keep division of responsibilities.
  [secondary] https://smartscope.blog/en/blog/ai-generated-unit-tests-really-necessary-gpt-6-2026/ (blog, low authority).
- Kent C. Dodds, Static vs Unit vs Integration vs E2E [verified]: higher tests cost more, run slower, give more confidence.
  Unit level is right for pure functions, calculation edge cases, simple render logic. Types beat unit tests for type errors.
  Mock as little as possible (network, animation). The exact phrase "Write tests. Not too many. Mostly integration." is NOT on
  that page. https://kentcdodds.com/blog/static-vs-unit-vs-integration-vs-e2e-tests
  Note: the trophy favors INTEGRATION (component tests with real wiring), not browser/Electron e2e. Dodds keeps e2e thin.
- Spotify honeycomb: integration-heavy for services, few implementation-detail tests, thin e2e. [secondary only, original post not reached]
- Google test sizes [secondary]: weekly flaky rate 0.5% small, 1.6% medium, 14% large tests (Listfield, 2017).
  ~1.5% of runs flaky, <2% of 4.2M tests flaky in a week. https://testing.googleblog.com/2017/04/where-do-our-flaky-tests-come-from.html
  Not found: the 80/15/5 split (could not confirm).
- Not found / not verified: Excalidraw, Cal.com, Supabase, Shopify, Martin Fowler, "OpenClaw" test audit, VS Code
  migrating unit -> smoke. VS Code wiki home fetched only lists pages (Smoke Test, Dealing with Test Flakiness,
  Writing Tests): https://github.com/microsoft/vscode/wiki/Testing . I found no public example of a team that
  replaced thousands of unit tests with a small Electron e2e suite, and no documented reversal citing flakiness.
  Do not claim precedent for this.

## 2. Parallel Electron + Playwright

- Playwright sharding [verified]: `--shard=x/y`; with `fullyParallel: true` it shards per test (better balance), else per file;
  use `blob` reporter then `merge-reports`. https://playwright.dev/docs/test-sharding
- `_electron.launch` options [verified]: env, args, timeout (30s default), recordVideo. No userData option and no parallel
  guidance in the official docs. https://playwright.dev/docs/api/class-electron
- Community default is workers:1 because launches collide on the user-data dir [secondary, Tessl skill, unverified]:
  https://tessl.io/registry/testland/electron-playwright/files/references/electron-ci-and-api.md
  RedisInsight runs Electron serially because of a fixed embedded API port (5530) [secondary]:
  https://tessl.io/registry/skills/github/redis/RedisInsight/e2e-testing
  Lesson: collisions come from userData, single-instance lock, and fixed ports. Fix each per worker.
- Per-worker pattern [my knowledge + Playwright fixture docs, not confirmed by an Electron source]: worker-scoped fixture,
  `mkdtemp` dir keyed by `testInfo.parallelIndex`, passed as `--user-data-dir=<dir>` in args (or an app env var read before
  `app.getPath('userData')`), plus per-worker port via env. Electron's single-instance lock is scoped to the userData dir,
  so distinct dirs should not clash (verify). One app per worker, reset state per test (new window or clear store), not
  one app per test (cold start dominates). Delete dir on teardown. Use parallelIndex, not workerIndex (reused after restart).
- xvfb [secondary, Tessl]: Linux needs `xvfb-run --auto-servernum`; mac/Windows do not.
- Tagging/projects [my knowledge]: Playwright `projects` with `grep: /@smoke/`, `grep: /@macos/`, `testMatch`, and `--grep-invert`;
  run @macos project only on a macos runner (screen-capture permission cannot be granted headlessly on hosted runners
  [not verified]; fake the capture source in e2e and keep real capture as a manual/self-hosted check).
- Faking AI providers [no source found]: Playwright `page.route` covers renderer traffic only, not main-process fetch.
  Options: (a) env var for provider base URL, set via `_electron.launch({env})`, pointing at a local HTTP fake started in a
  worker-scoped fixture on port 0 (most robust, exercises real fetch/streaming code); (b) MSW `setupServer` inside main
  behind a test-only flag (in-process, but needs test code in the bundle); (c) `electronApp.evaluate` to patch globals (fragile).
  Source for evaluate/helpers: https://github.com/spaceagetv/electron-playwright-helpers
  The test-only env var must be inert in production builds.

## 3. Numbers (all vendor/secondary)

- FundGuard: e2e pipeline ~80 -> ~40 min via sharding + orchestration, ~70% lower CI cost (Currents case study)
  https://currents.dev/posts/currents-and-fundguard
- PayPay Card: web 30 min, miniapp 44 min before Cypress->Playwright: https://blog.paypay.ne.jp/en/modernising-e2e-testing-by-migrating-from-cypress-to-playwright/
- Vitalize Care 15 -> 5 min, Lovable halved (Endform vendor pages, marketing).
- Google flaky rates by size above. No before/after unit-to-e2e test counts found.
