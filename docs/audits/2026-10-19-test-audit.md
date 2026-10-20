# Test suite audit — unit pruning and e2e migration (2026-10-19)

**Status:** audit only. No test or production file changed. Per-file ledgers in
[`2026-10-19-test-ledgers/`](./2026-10-19-test-ledgers/); external research in
[`research.md`](./2026-10-19-test-ledgers/research.md).

## One-minute summary

- The suite holds **251 files, ~2,630 test declarations, ~49k lines** (`it.each` = 1). The
  desktop suite (2,079 tests) is **green and runs in 23.5 s wall** on an M5 Pro
  (`vitest run`, exit 0, 2 skipped). The slowest file is `setup-wizard.test.tsx` at 11 s.
- **Delete: 98 (~4 %). Migrate to e2e: 265 (~10 %). Consolidate: 383 → ~130 table cases.
  Fix: 35. Retain at unit level: 1,848 (~70 %).** Net result: about 2,000 unit tests plus
  ~8 e2e journeys, instead of 2,630 unit tests and 6 e2e specs.
- The migration does **not** make CI faster. It replaces cheap tests that only prove a
  hand-written `window.api` fake with slower tests that prove the real wiring. The speed win
  comes from deletion, consolidation, and parallelising the e2e suite.
- Most of the suite is pure logic (overlay-core formats, state machines, stores against a real
  filesystem, real child processes and local HTTP servers). That already is the right level and
  should stay.
- No e2e test of Ask is possible today: **nothing lets the built app point Gemini at a fake
  server.** That seam is the first prerequisite.

| Decision                                                                                | Why                                                                                                        | ADR         |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------- |
| Keep pure logic and real-boundary tests at unit level                                   | Precise failure location, ~0.5 % flake rate for small tests vs ~14 % for large (Google data, see research) | none        |
| Migrate renderer tests that run against `installFakeApi()`                              | They prove the fake, not main; a journey through the built app proves both sides of IPC                    | none        |
| Write each e2e journey first, delete absorbed rows after it fails against broken wiring | A deletion before its replacement exists leaves a gap                                                      | none        |
| Split e2e into Playwright projects `smoke` / `journeys` / `macos`                       | Linux journeys parallelise cheaply; macOS-only tests stay at the release gate (ADR 0021 cost model)        | reuses 0021 |

**Open questions** (owner):

1. Confirm the failure list below (it is assumed).
2. Pricing drift: is Cloud at $24 in domain/dashboard/server pending ADR 0053, or a bug?
3. Run phase 1 (delete + fix + consolidate) as one PR now?
4. Accept a `GEMINI_BASE_URL`-style env seam in `src/main` for e2e?

**Out of scope:** confidential-profile hardening (owner dropped it); `server-hono` integration
tests (need a live Neon branch, not audited for migration).

## Failures that matter (assumed)

1. A transcript, session, profile or thread is lost or corrupted on disk.
2. Ask sends the wrong context, or private notes/history reach the provider.
3. A credential is written in plaintext.
4. The overlay shows up in a screen capture or share.
5. The renderer reaches Node.
6. Settings migration on launch breaks or silently resets a choice.
7. Billing and plan limits shown to the person disagree with the server.
8. Sign-in, trial and update flows block the person.

## Totals by shard

| Shard     | Area                                               | Decls     | R         | F      | C       | E       | D      |
| --------- | -------------------------------------------------- | --------- | --------- | ------ | ------- | ------- | ------ |
| 1         | main/ai, scripts                                   | 248       | 217       | 3      | 25      | 2       | 1      |
| 2         | main/ai..ipc                                       | 322       | 218       | 3      | 77      | 22      | 2      |
| 3         | main/ipc..windows                                  | 377       | 344       | 3      | 23      | 4       | 3      |
| 4         | main/windows..renderer/home                        | 427       | 228       | 1      | 59      | 129     | 10     |
| 5         | renderer/home..widget-surface                      | 401       | 204       | 8      | 112     | 60      | 17     |
| 6         | renderer/widget-surface..overlay-core/payload, web | 555       | 425       | 14     | 37      | 48      | 31     |
| 7         | overlay-core rest, packages                        | 299       | 212       | 3      | 50      | 0       | 34     |
| **Total** |                                                    | **2,629** | **1,848** | **35** | **383** | **265** | **98** |

Approximate test lines: R ~31k, C ~5.5k, E ~4.4k, D ~1k, F ~0.6k. Shard boundaries are the
file lists in the ledger folder. Counts come from read-only review by seven agents; none was
re-run after marking.

## Surfaced, not caused

Confirmed by reading the code in this session:

- **Pricing drift.** ADR 0053 sets Cloud at USD 15/month. `landing-page.test.tsx:74` pins
  `$15/ month`; `packages/domain/.../accounts.test.ts:65`, `plan-tab.test.tsx:28` and
  `server-hono/src/test/account.test.ts:69` pin `$24`. Every test passes, so the suite
  enforces two prices at once.
- **Vacuous migration test.** `settings-store.test.ts:278` is named "reads a stored
  local-whisper…" but writes `local-parakeet`. It passes with the migration
  (`settings-store.ts:114`) deleted, so failure 6 has no owner. Fix: write `local-whisper`.

Reported by the ledgers, not re-verified here (all F rows; each is a gap for a failure above):

- `atomic-file` crash test and `event-log` boundary truncation cannot fail (failure 1).
- vad "two channels independent" passes with shared state; profile-migration "unknown lines"
  writes none; profile "stable ids" ignores ids.
- `use-cutoff-requests` unmount/reject tests end in a `waitFor(... toEqual([]))` that passes on
  the first poll; two "starts no download" tests assert nothing after a 30 ms sleep.
- `llm-catalog` / `llm-models.ipc` tests throw at load once every catalog entry is verified.
- `createSessionContext` / `appendSessionEvent` appear to have no production caller.
- `resetTrialEndDialogForTests` and `data-render-count` are test-only seams in production code.
- Flake risks: real 5-60 ms timers in `ask-session`, `gemini-provider`, `ask.ipc`,
  `capture-engine` heartbeat, `sherpa-process`, `transcription-service`.

## Delete (98), by pattern

- Fixture and helper self-tests in overlay-core `testing/` (text/audio fixtures, 9) and the
  `session-context` suite whose code has no production caller (11).
- Stylesheet regexes, copied constants and export lists, rendered-text greps, `data-row-key`
  and icon `svg` checks (shard 5, 17).
- "Does not throw" probes (`provider-stream` abort, `unregisterAll` pass-through), a negative
  tautology in `panel.ipc`, stale whisper VAD handoff, web-ui Button render tests.
- Full list with the retention verdict per row is in each shard ledger.

## Consolidate (383 → ~130)

Mostly copy variants of one rule (shard 5: 112 rows into ~35-40 tables), `ask.ipc.test.ts`
boilerplate (~200 lines), reasoning-session routing (8), thread-view pass-through (12), model-id
default tables.

## E2E journeys (absorb the 265 E rows)

Each journey is one spec file with a few tests sharing a launched app. Row counts are the
ledgers' estimates.

| Journey                                                                                                       | Absorbs    | Needs                                                   | Runs on       |
| ------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------- | ------------- |
| J1 First launch: welcome, demo sign-in, wizard (incl. skip), Home, relaunch skips wizard, sign-out, trial-end | ~70        | simulated account flag, seeded/empty userData           | Linux         |
| J2 Ask: streamed answer, Stop, provider error/503, model fallback, saved row, Explain, status indicator       | ~60        | **Gemini base-URL seam + fake SSE server**              | Linux         |
| J3 Panel/rail/widget: tabs, collapse, checklist persists, display popover, widget resize, End confirm         | ~55        | multi-window helper, stub displays/devices              | Linux         |
| J4 History and threads: create, assign, rename, delete, restart; recap; digest fails then retries             | ~35        | fake Gemini, seeded sessions                            | Linux         |
| J5 Live session: fixture audio → THEM bubbles, engine crash recovers                                          | ~20        | **capture stub for Linux** (replay is macOS-only today) | Linux + macOS |
| J6 Settings and shortcuts persist across relaunch                                                             | ~15        | `globalShortcut.isRegistered` via `app.evaluate`        | Linux         |
| J7 Profiles CRUD on disk, external edit conflict, edit lock in session                                        | ~12        | seeded profiles                                         | Linux         |
| J8 Model download: progress, cancel, resume, low disk                                                         | complement | local catalog server                                    | Linux         |

Already macOS-only and kept: overlay acceptance, capture, safeStorage, transcription replay,
local reasoning.

## Prerequisites before any row moves

1. **Provider seam:** an env var read in `src/main` that overrides the Gemini base URL, plus a
   fake SSE server fixture started on port 0. `page.route` cannot see main-process fetch.
2. **Shared launch fixture:** `e2e/fixtures/app.ts`, worker-scoped, one temp `--user-data-dir`
   per worker (`testInfo.parallelIndex`), seeding helpers, per-test state reset. Replaces the
   copies in `app.spec.ts` and `overlay-acceptance/helpers.ts`.
3. **Linux capture stub** so J5 and the session part of J3 run outside macOS.
4. **Experiment:** confirm `app.requestSingleInstanceLock()` (`src/main/index.ts:147`) does not
   block a second instance with a different user-data dir. Until checked, workers stay at 1.

## Splitting e2e the way unit tests are split

Today: `workers: 1`, `fullyParallel: false`, one script per spec.

Proposed `playwright.config.ts` projects:

- `smoke` — `app.spec.ts` plus one happy path of J1 and J2. Every push to main, Linux.
- `journeys` — J1-J8, `fullyParallel: true`, `workers: 4` locally; in CI `--shard=i/n` with the
  blob reporter and `merge-reports`.
- `macos` — specs tagged `@macos` (grant-dependent capture, content protection, replay,
  safeStorage). Release gate only, per ADR 0021, because macOS minutes cost the most.

Rough cost estimate (not measured): ~40 e2e tests at ~8 s each is ~5 min serial, ~1.5 min on 4
workers. Measure after J1 lands.

## Migration order

1. Phase 1 PR: delete 98, fix 35, consolidate 383. No harness needed.
2. Phase 2 PR: provider seam, shared fixture, projects config, single-instance experiment.
3. One PR per journey: write it, break the wiring once to see it fail, then delete the rows it
   absorbs (listed per journey in the ledgers).

## Prior art (see research.md for links and verification status)

No public precedent was found for replacing thousands of unit tests with a small Electron e2e
suite, and no documented reversal. Closest: Sazabi deleting ~812k lines of unit tests (no
results reported), Kent C. Dodds keeping calculations at unit level and favouring integration
over browser e2e, Google's flake-by-size data, Playwright's sharding docs, and RedisInsight
running Electron e2e serially because of a fixed port.
