# Progress

Read this file alone to know where the desktop overlay build stands. One entry
per phase, appended when the phase's exit criteria are demonstrated (or when
work stops short of that, and why). See `docs/execution-plan.md` for the full
plan and `docs/adr/` for the decisions behind each choice.

---

## Phase 0 — Repository and provenance foundation

**Date:** 2026-09-03
**Status:** exit criteria demonstrated.

### What was built

- `docs/execution-plan.md` — the plan, copied in from
  `cheating-daddy-cris/documentation/10-execution-plan.md` per its own
  instruction, now the living checklist for this repository.
- `docs/adr/0002-clean-room-policy.md` — the six clean-room rules, transcribed
  from `09` §Licence.
- `docs/adr/0003-overlay-stack-and-electron-pin.md` — the stack table, the
  reason for an exact `44.1.1` pin, and where the template's existing
  `apps/desktop` Todo example goes (replaced in Phase 1, not kept alongside).
- `docs/adr/0004-locale-i18n-from-the-start.md` — **O5 closed.** i18n from the
  start, reusing the already-present `@invisible-assistant/i18n` (EN default,
  ES second locale).
- `docs/adr/0005-kaipu-reuse-approval.md` — **O7 closed.** Approved, scoped to
  exactly two Kaipu subsystems named in the spec: the permission subsystem
  (Phase 4) and the global-shortcut subsystem (Phase 3). Nothing else in Kaipu
  is approved by this ADR.
- `docs/adr/0006-no-data-import-start-clean.md` — **O2 closed.** No automatic
  import from the old app's config directory, ever; manual markdown-copy is
  the only path, and it needs no code.
- `docs/adr/0007-prompt-caching-verify-dont-assume.md` — **O6 closed as a
  policy**, not as an empirical fact (it cannot be — that needs Phase 8's
  payload assembler and a live provider call to exist first). The cost model
  will not assume caching works until a real call over the caching threshold
  confirms it; the fallback (move the stable block into the first `user`
  message) is written down now so Phase 8 does not have to rediscover it.
- `docs/provenance-ledger.md` — opened with the rows already known: the
  overlay product's own code, the two approved Kaipu subsystems, the two
  pre-existing repo packages this product reuses (`i18n`, `tokens`), and the
  vendor dependencies pinned so far (Electron, electron-vite, electron-builder,
  TanStack AI as a placeholder for Phase 8).
- `LICENSE` and `package.json#license` — proprietary, "All rights reserved" /
  `UNLICENSED`, replacing the template's MIT default. Scoped per ADR-0002 to
  what this product ships; `packages/web-ui` (used only by the inert
  `apps/web-hono`) keeps its own MIT declaration untouched.
- `package.json#scripts.verify` — `oxlint --deny-warnings && oxfmt --check . &&
bun run check-types && bun run test`. Wired into `.husky/pre-push` (replacing
  the previous lint-then-silently-reformat hook, which never ran type-checks or
  tests before a push at all). _Superseded by ADR-0020 (2026-09-24): `verify`
  is now lint + format check + package build + check-types with no tests,
  lefthook replaced husky, and pre-push adds `bun run test:affected`._
- `.github/workflows/ci-desktop.yml` — gained an OS matrix
  (`macos-latest`, `windows-latest`, `ubuntu-latest`) for exactly the reason
  Phase 2 exists: every risky behaviour in this product's spec is
  platform-specific.
- `release-please-config.json`, `.release-please-manifest.json`,
  `.github/workflows/release-please.yml` — scoped to `apps/desktop` (the
  component this product becomes from Phase 1). Tags land as
  `desktop-v<version>`, which the existing `release-desktop.yml` already
  listens for.
- Two pre-existing lint warnings removed so `--deny-warnings` could be adopted
  as a real gate without immediately tripping on unrelated template
  scaffolding: `packages/infra-db/src/enums/index.ts` deleted (genuinely
  unreferenced — not in that package's `exports` map); `packages/domain/src/
constants/index.ts` given a real placeholder export instead of being deleted,
  because `packages/domain`'s `exports` map declares `./constants` as public
  API.

### Evidence

- `bun run verify` — clean, exit 0 (oxlint 0 warnings/0 errors, oxfmt --check
  clean, `check-types` and `test` both green across all 14 workspace
  packages/apps).
- Deliberate lint error (`no-dupe-keys` in a scratch edit to
  `apps/desktop/src/shared/types/settings.ts`) → `bun run lint` exits 1.
  Before this phase's `--deny-warnings` change, the same violation exited 0 —
  oxlint's default config only warns, so the "a deliberate lint error fails
  the pipeline" exit criterion was **not actually true** until this phase
  fixed it. Reverted after the check.
- Deliberate type error (`number` assigned a `string` literal in the same
  file) → `tsc --noEmit` exits 2. Reverted after the check.
- `actionlint` (all workflows, including the two new ones) — 0 findings.
- `git log`: no commit in this branch touches
  `cheating-daddy-cris/{src,test,tools}` — only `documentation/*.md` was ever
  opened, via the `Read` tool, never copied.

### Not yet exercised

- `release-please`'s actual behaviour (opening a release PR) — it has no
  conventional-commit history to react to yet on `main`; first real run
  happens after this stack merges and Phase 1 commits land.
- "CI green on an empty app" — the literal empty/minimal shell does not exist
  yet; `apps/desktop` still holds the template's Todo CRUD example through the
  end of this phase. CI is green on _that_ app. Phase 1 replaces it and this
  criterion gets re-checked against the real minimal shell then.

### Decisions made this phase

ADR-0002 through ADR-0007 (see above). No phase-0-specific decision needed
outside the ADR set already required by the plan.

### Environment constraint (recorded once, applies to every phase from here)

This build runs from a single macOS (Darwin) development machine with no
Windows or Linux hardware available. Every phase's Windows/Linux behaviour is
implemented from the spec and gets an automated CI leg on those runners
(`ci-desktop.yml`'s matrix), but **hands-on verification — actually running
the app and watching it behave — only happens on macOS in this environment.**
This is stated plainly rather than silently treated as covered by "the CI
matrix is green": a green CI run proves the app builds and its unit/component
tests pass on that OS, not that (for example) content protection actually
excludes the window from a real screen capture there. Phase 2 is where this
stops being a footnote — see its entry once that phase starts.

---

## Phase 1 — Application shell

**Date:** 2026-09-03
**Status:** exit criteria demonstrated.

### What was built

`apps/desktop`'s template-generated Todo CRUD example is replaced by the overlay
product's shell, per ADR-0003. Removed: `src/main/infrastructure/{database,
sqlite-todo.repository}.ts` (+ its test), `src/main/ipc/todos.ipc.ts`,
`src/main/local-user.ts`, `src/renderer/src/features/todos/` — no consumer of
`@invisible-assistant/domain` or `@invisible-assistant/application` remains in
this app, so both left `package.json`'s `devDependencies`. Kept and adapted, per
the plan: `infrastructure/settings-store.ts` (unchanged — its locale/theme
shape was never Todo-specific), `tray.ts` (unchanged — no Todo-specific menu
items existed), `app/i18n-root.tsx` + `theme.tsx`, `ui/*`.

- `src/shared/types/ipc.ts` — `IPC_CHANNELS`, a flat const (`app:get-version`,
  `settings:get`, `settings:update`, `settings:changed`) and its `IpcChannel`
  union, replacing the previous nested `IPC` object — the single source of
  truth on both sides of the process boundary, per
  `general-knowledge/desktop/ipc-contract.md`.
- `src/shared/types/electron-api.ts` — `DesktopApi` now has two subsystems,
  `app` and `settings`; `todos` is gone. Settings collapsed from two calls
  (`setLocale`/`setTheme`) to one `update(patch)`, matching the documented
  pattern instead of the template's original shape.
- `src/main/ipc/app.ipc.ts` (new) and `src/main/ipc/settings.ipc.ts` (adapted)
  — one `register*` module per subsystem; `src/main/index.ts`'s `bootstrap()`
  calls both inside `app.whenReady()`, alongside `createWindow()` and
  `createTray()`. `contextIsolation: true` / `nodeIntegration: false` are now
  explicit in `webPreferences` (previously implicit defaults).
- `src/preload/index.ts` — rebuilt against the new `DesktopApi`/`IPC_CHANNELS`.
- `src/renderer/src/features/shell/` (new) — `ShellPage`, this phase's
  placeholder: renders `t("shell.title")`/`t("shell.description")` and the
  app version read through `window.api.app.getVersion()`, a visible,
  manually-checkable instance of the typed IPC round trip. Wired into
  `app.tsx` as the "Overlay" tab, replacing "Todos"; "Settings" stays.
- `packages/i18n/messages/{en,es}.json` — `todos`/`nav.todos` removed,
  `shell`/`nav.shell` added, `common.appName` → "Invisible Assistant". Safe:
  grep confirmed only `apps/desktop` imports `@invisible-assistant/i18n`.
- `apps/desktop/e2e/app.spec.ts` (new) + `playwright.config.ts` (new) —
  `@playwright/test`'s `_electron.launch()` drives `out/main/index.js` (the
  **built** app, not the dev server) with a throwaway `--user-data-dir`,
  asserting: the window exists and renders the real shell (`<h1>` text); the
  renderer cannot reach Node (`typeof window.require`/`window.process` are
  both `"undefined"`); a real `invoke` across the preload bridge returns the
  packaged app's version. `package.json` gained `test:e2e` (`bun run build &&
playwright test`); `.github/workflows/ci-desktop.yml` gained per-OS E2E
  steps (Linux: `xvfb-run` + `playwright install-deps chromium` +
  `--no-sandbox`, added only under `CI`), per
  `general-knowledge/monorepos/pr-checks.md`.
- `electron-builder.yml` — `electronFuses`: `runAsNode: false`,
  `enableNodeOptionsEnvironmentVariable: false`,
  `enableNodeCliInspectArguments: false`,
  `enableEmbeddedAsarIntegrityValidation: true`, `onlyLoadAppFromAsar: true`,
  plus `resetAdHocDarwinSignature: true` (needed only for the unsigned/ad-hoc
  local `package:dev` path on Apple Silicon — real releases are re-signed
  with a Developer ID after fuse-flipping either way). Also excluded the new
  `e2e/`, `playwright.config.ts`, `test-results/`, `playwright-report/` from
  the packaged app's `files`, matching the existing `vitest.config.*`
  exclusion.
- `apps/desktop/README.md` — rewritten: this app is now the overlay product,
  not the Todo example: what Phase 1 actually shipped, the IPC contract, and
  the E2E harness.

### Evidence

- `bun run check-types` (root) — clean across all 14 workspace packages/apps.
- `bun run lint` (root, `oxlint --deny-warnings`) — 0 warnings, 0 errors on
  174 files.
- `cd apps/desktop && bun run build` — `electron-vite build` succeeds: main
  (159.68 kB), preload (1.21 kB), renderer (0.73 kB HTML + 4.66 kB CSS +
  640.87 kB JS) all bundle with no errors.
- `cd apps/desktop && bun run test` — `vitest run`: 3 test files, 12 tests,
  all green (`settings-store.test.ts`, `settings-page.test.tsx`,
  `shell-page.test.tsx`).
- `cd apps/desktop && bun run test:e2e` — builds, then `playwright test`:
  **1 passed** — `e2e/app.spec.ts:21:5 › the built app opens a window whose
renderer cannot reach Node`. Run against the real `out/main/index.js`, not
  the dev server.
- `bun run verify` (root: `oxlint --deny-warnings && oxfmt --check . &&
bun run check-types && bun run test`) — clean, exit 0, across all 10
  type-checked and 6 tested workspace packages/apps.
- Fuses: not just configured — **read back from the actual signed packaged
  binary**. `bun run package:dev` (`electron-builder --dir`) produced
  `dist/mac-arm64/Desktop.app`, signed with a real local Developer ID
  identity found on this machine; `@electron/fuses`' own `getCurrentFuseWire`
  against that `.app` confirmed `RunAsNode`, `EnableNodeOptionsEnvironmentVariable`
  and `EnableNodeCliInspectArguments` read `'0'` (disabled) and
  `EnableEmbeddedAsarIntegrityValidation` / `OnlyLoadAppFromAsar` read `'1'`
  (enabled) — the exact spec'd values, in the real binary, not asserted from
  config alone.
- `git log` on `phase-1-app-shell`: no commit touches
  `cheating-daddy-cris/{src,test,tools}` — only `documentation/*.md` was
  opened (via `Read`), and only `09-reimplementation-reference.md`'s named
  sections, never copied.

### Judgment calls made this phase

- **Settings IPC shape**: collapsed the template's separate `setLocale`/
  `setTheme` calls into one `settings:update(patch)` + `settings:get` +
  `settings:changed`, matching `general-knowledge/desktop/ipc-contract.md`'s
  documented pattern exactly (the doc this phase was told to implement) over
  preserving the pre-existing template shape.
- **`register*` composition style**: kept the existing template's explicit
  composition-root (`bootstrap()` constructs `SettingsStore`, passes it into
  `registerSettingsIpc(store, …)`) rather than switching to Kaipu's
  module-level-singleton style (`registerSettings()` owning its own store
  internally). Both satisfy "one `register*` call per subsystem inside
  `app.whenReady()`"; the composition-root style keeps `SettingsStore`
  dependency-injected and unit-testable, which the kept
  `settings-store.test.ts` already relies on.
- **Todo domain packages**: `@invisible-assistant/domain` and
  `@invisible-assistant/application` were listed in `apps/desktop`'s
  `devDependencies` only for the Todo example; with the Todo code removed,
  nothing in this app imports them, so they were dropped from
  `package.json` too — a direct consequence of "remove the Todo wiring," not
  a separate decision.
- **E2E CI placement**: added the Playwright job to the existing per-OS
  `ci-desktop.yml` matrix rather than a second `e2e-desktop.yml` workflow
  (the split `general-knowledge/monorepos/pr-checks.md` documents for a
  larger, more mature E2E suite). One workflow is simpler and sufficient for
  a single smoke test; revisit the split once the E2E suite grows enough to
  want an independent required-status and its own heavier setup cost kept
  off the default gate.
- **Fuse mechanism**: electron-builder 26 (the pinned major) supports fuses
  natively via an `electronFuses` config key (wrapping `@electron/fuses`
  internally) rather than needing a custom `afterPack` hook calling
  `flipFuses` by hand — confirmed by reading `app-builder-lib`'s own
  shipped `.d.ts`, then verified against the real packaged binary (see
  Evidence).

### Not yet exercised

- Windows/Linux E2E in CI — written per `general-knowledge/monorepos/
pr-checks.md`'s documented pattern, but this environment has no Windows or
  Linux hardware to run it on directly (per the environment constraint
  recorded in Phase 0). It will run for real the next time this branch's CI
  executes.
- `bun run package:mac`'s signed + notarized path and `package:win`/
  `package:linux` — out of scope for Phase 1 (Phase 10). `package:dev`
  (unsigned `--dir` build) was run once, specifically to read back the fuse
  wire.

---

## Phase 2 — Protected overlay ⚠ highest risk

**Date:** 2026-09-03
**Status:** **exit criteria demonstrated — verified by the product owner from
their own real interactive session on 2026-09-03.** The automated agent
environment could only get partial automated evidence (see "The headline
finding" below) and explicitly stopped to ask for a human run. That run
happened; see "Human verification (2026-09-03)" below for the evidence.
**Phase 3 is unblocked.** The rest of this entry is kept exactly as it was
written before that verification — it is the honest record of what this
environment could and could not prove on its own, which stays true and
useful even now that a human has closed the gap.

### The headline finding, first

This phase's spec (`09` §1) anticipates exactly one blocker worth stopping
for: the macOS Screen Recording permission not being granted, which would
make `desktopCapturer.getSources()` fail outright. **That permission was
granted** in this environment (`systemPreferences.getMediaAccessStatus('screen')`
returned `"granted"` for this repository's local Electron binary — verified
directly before writing any test code). But a **second, unanticipated**
constraint of the same severity was found empirically, specific to the
automated agent environment this phase was built in (a Bash-tool-driven
process tree, not a human's own interactive Terminal session):

1. **Windows spawned by this process tree are never composited onto the
   real, physically-captured display**, regardless of `setContentProtection`.
   Proven by launching a completely ordinary, non-transparent,
   content-protection-free `BrowserWindow` with a bright magenta background
   covering the full work area of the display `desktopCapturer` was about to
   capture — Electron reported it `isVisible() === true` with correct
   bounds, and a Playwright CDP screenshot of its own renderer showed the
   correct colour — yet a real, separate-process `desktopCapturer` capture of
   that same display showed a clean, empty wallpaper with **no window, no
   menu bar, no Dock**, anywhere. This was cross-checked three ways: (a) the
   "protected" overlay case (marker absent — looked like a pass), (b) the
   "control build, protection disabled" case (marker **also** absent — this
   is what exposed the problem: a genuine negative case must show the
   marker), and (c) a plain window wholly unrelated to any overlay code
   (also absent). All three point at the same cause, not a bug in
   `setContentProtection`'s wiring.
2. **No window spawned by this process tree can obtain real OS focus**,
   regardless of method tried: `BrowserWindow.focus()`, `app.focus({steal:
true})` (the strongest activation request Electron exposes), and even an
   _external_ `osascript`/System Events "set frontmost" command aimed at the
   Electron process from outside it — all three left `isFocused()` reading
   `false`. This is a real, active, logged-in macOS session (confirmed via
   `who`/`loginwindow`/`WindowServer` process checks, and the real frontmost
   application at the time was the terminal app driving this build) — the
   restriction is specific to windows this automated process tree spawns,
   not a headless machine.

Both were diagnosed with real, saved evidence (see "Evidence" below), not
assumed. Neither is a code defect: `setContentProtection`'s call ordering,
the per-platform action lists, and the content-protection gate are all
correct (and unit-tested exhaustively where they're pure logic) — the
_window itself_ never reaches the real screen or real focus in this specific
execution context, so no assertion about _whether it's excluded from_ or
_whether it steals_ either one can be trusted here. This is the same class of
"cannot demonstrate a criterion, so stop and report rather than fabricate or
route around it" the task's own instructions named for the permission case —
extended, on discovery, to this second, deeper constraint.

**What this means concretely:** this repository's own agent-driven build of
Phase 2 could not itself produce trustworthy pass/fail evidence for the
core capture-exclusion claim (N4) or the focus-preservation claim. A human
running the same suite from their own interactive session is expected to see
both preflight checks pass and all six test cases run for real — that run
has not yet happened and is required before this phase is actually done.

**Independently corroborated** by the orchestrating session before accepting
this report: this machine has three real, physically-connected displays
(confirmed via `system_profiler SPDisplaysDataType` — a built-in Retina
panel plus two external 1920×1080 monitors, one of them macOS's reported
"Main Display"). A throwaway diagnostic captured **all three** via
`desktopCapturer.getSources()` (not just the primary one, ruling out "wrong
monitor picked" as a simpler explanation) — all three came back as plain
desktop wallpaper, with **no menu bar and no Dock on any of them**, which
macOS always renders on a real interactive session regardless of what
windows are open. That rules out both "the window just isn't on the display
this test happened to check" and "the physical monitor genuinely has nothing
on it" — a real login session's menu bar is not optional. This is the
strongest evidence available from within this environment that the
constraint is what it's diagnosed as: the compositor these captures read
from is not the one a human at this machine is actually looking at. The
diagnostic script was scratch (never committed); this paragraph is the
record of it.

### What was built

- `apps/desktop/src/main/overlay/overlay-window-state.ts` +
  `overlay-window-state.test.ts` — persisted size/position with a
  `MIN_WINDOW_SIZE` floor (320×240) enforced field-by-field on read, mirroring
  `SettingsStore`'s write-then-rename/corrupt-file-falls-back-to-defaults
  shape exactly. `x`/`y` are omitted (not defaulted to `0,0`) until the
  window has actually moved once, so a first-ever launch still centers via
  Electron's own default placement.
- `apps/desktop/src/main/overlay/content-protection-gate.ts` +
  `.test.ts` — `shouldEnableContentProtection({ isPackaged, env })`, the
  dev-only control-build gate. Takes `isPackaged` as a parameter (never reads
  `app.isPackaged` itself) specifically so this — the single most
  safety-critical piece of logic in the whole phase — is unit-testable
  without a live Electron process. Six tests pin every combination,
  including the one that matters most: **cannot be disabled in a packaged
  build even if the override env var is set.**
- `apps/desktop/src/main/overlay/platform-overlay-actions.ts` + `.test.ts` —
  `platformOverlayActions(platform)` returns the exact Windows/macOS/Linux
  call lists as data (never calling `BrowserWindow` methods itself), so the
  "which calls, in which order, with which exact arguments, per platform"
  decision is unit-tested exhaustively against the spec's own wording,
  independent of a live window. Windows:
  `setVisibleOnAllWorkspaces(true, {visibleOnFullScreen:true})` →
  `setAlwaysOnTop(true, 'screen-saver', 1)` → `setSkipTaskbar(true)`. macOS:
  `setAlwaysOnTop(true)` → `setVisibleOnAllWorkspaces(true,
{visibleOnFullScreen:true})` → `setHiddenInMissionControl(true)`. Linux: no
  call list is named by the spec; Electron's own docs (consulted directly,
  never the old repository) scope `setContentProtection`,
  `setSkipTaskbar` and `setHiddenInMissionControl` to macOS/Windows only, so
  Linux gets `setAlwaysOnTop` + `setVisibleOnAllWorkspaces` as the best
  available parity and the capture-exclusion gap is recorded here and in the
  manual checklist rather than assumed away.
- `apps/desktop/src/main/overlay/overlay-window.ts` — `registerOverlayWindow(...)`,
  the `register*` subsystem itself. Constructs a frameless (`frame: false`),
  transparent (`transparent: true`), shadowless (`hasShadow: false`),
  never-fullscreenable (`fullscreenable: false`) `BrowserWindow`; calls
  `setContentProtection(shouldEnableContentProtection(...))` as the very
  first thing done to it after construction; applies
  `platformOverlayActions(process.platform)`; persists bounds on
  `resize`/`move` with a 300ms trailing debounce (unthrottled writes on every
  tick of a drag would be wasteful); shows via `showInactive()` on
  `ready-to-show` (never `show()`, matching the "never steal focus" policy
  from its very first appearance, not just on restore); exposes
  `hide()`/`restore()` where `restore` is `showInactive()`, never
  `show()`/`focus()`, by construction (there is no other code path).
- `apps/desktop/src/main/index.ts` — `bootstrap()` now calls
  `registerOverlayWindow(...)` in place of Phase 1's plain `createWindow()`;
  see "Judgment calls" below for why this replaces rather than supplements
  it. `loadOverlayRenderer(window)` is the one new test-only branch in
  production code: when `OVERLAY_ACCEPTANCE_MARKER_COLOR` is set (never in
  any normal run, dev or packaged), it loads a `data:` URL painting the
  window edge-to-edge with that colour instead of the real UI — a fixture
  for the acceptance test's marker-presence check, not a feature.
- `apps/desktop/e2e/overlay-acceptance/` (new directory) — the acceptance
  test:
  - `capture-probe.cjs` — the separate-process capture. Plain CommonJS (no
    build step), launched as its own Electron main process, never creates a
    `BrowserWindow`. Checks `systemPreferences.getMediaAccessStatus('screen')`
    on macOS before attempting anything; on `granted`, captures
    `desktopCapturer.getSources({types:['screen'], thumbnailSize: <real
display resolution>})`, saves the primary display's thumbnail as a PNG,
    and writes a JSON status report. Communicates with the test only via env
    vars and a result file (never argv — Playwright/Chromium can prepend
    debugging flags to `process.argv`, making positional parsing unreliable).
  - `stand-in-window.cjs` — a plain window standing in for "the meeting app"
    / "whatever else has OS focus," per the spec's own "you do not need a
    real meeting app" allowance. Attempts `show()` + `focus()` +
    `app.focus({steal:true})` and, when asked, `setFullScreen(true)`.
  - `helpers.ts` — shared plumbing: launching the real app / stand-in /
    capture-probe as separate processes with a throwaway `--user-data-dir`;
    `pngContainsColor()` (decodes the saved PNG with `pngjs` — chosen
    specifically because PNG's byte layout is unambiguous, unlike Electron's
    undocumented raw-bitmap channel order, so decoding the saved file is more
    trustworthy than trusting an in-process buffer); and the two preflight
    sanity checks this phase's investigation produced,
    `checkCapturePipelineSanity()` and `checkWindowActivationAvailable()`
    (see "The headline finding" above for what they exist to catch).
  - `overlay-acceptance.spec.ts` — six test cases (`describe.serial`, one
    shared `beforeAll` running all three preflight checks): **1a** overlay
    visible + always-on-top (no fullscreen dependency); **1b** the same,
    while a stand-in is genuinely OS-fullscreen (skipped without
    `windowActivationAvailable`); **2** protected capture excludes the
    marker (skipped without `screenRecordingGranted` AND
    `capturePipelineSane`); **3** the control-build negative case includes
    the marker (same gate); **4a** `hide()`/`showInactive()` correctly
    toggle `isVisible()`, and the restored window reads `isFocused() ===
false` (always runs — this specific assertion is meaningful regardless
    of `windowActivationAvailable`, since `showInactive()` is documented to
    never request focus in the first place); **4b** the comparative
    "the other app never loses focus" claim, including during a real capture
    (skipped without `windowActivationAvailable`).
- `apps/desktop/docs/overlay-acceptance-checklist.md` (new) — the manual
  checklist the spec requires regardless of automation ("Steps 1-4 are not
  unit-testable... a documented manual checklist per OS"). Explicit
  instruction to run it from a real interactive session, and an explicit
  statement that this repository's own automated run could not yet
  demonstrate the exit criteria — see "The headline finding."
- `apps/desktop/package.json` — `test:e2e` narrowed to `e2e/app.spec.ts`
  explicitly (previously implicit "everything under e2e/"); new
  `test:e2e:overlay` script; `pngjs` + `@types/pngjs` added as
  devDependencies (test-only; never imported from app source).
- `apps/desktop/.gitignore` — `e2e/overlay-acceptance/output/` (the suite's
  generated PNGs/JSON) added, matching the existing
  `test-results`/`playwright-report` pattern: real run output, never source,
  regenerated every run.
- `apps/desktop/README.md` — Phase 2 section replacing Phase 1's, the new
  `docs/overlay-acceptance-checklist.md` linked prominently, layout diagram
  updated.

### Evidence

- `bun run check-types` (root) — clean across all 14 workspace
  packages/apps.
- `bun run lint` (root, `oxlint --deny-warnings`) — 0 warnings, 0 errors, 185
  files.
- `bunx oxfmt --check .` — clean.
- `cd apps/desktop && bun run build` — `electron-vite build` succeeds: main
  164.44 kB, preload 1.21 kB, renderer unchanged from Phase 1.
- `cd apps/desktop && bun run test` (`vitest run`) — **30 tests, 6 files, all
  green**, including the three new overlay unit-test files (18 new tests:
  4 for `platformOverlayActions`, 6 for `shouldEnableContentProtection`, 8
  for `OverlayWindowStateStore`).
- `bun run verify` (root) — clean, exit 0.
- `cd apps/desktop && bun run test:e2e` — the Phase 1 smoke test still
  passes against the now-protected, frameless, transparent primary window:
  **1 passed**.
- `cd apps/desktop && bun run test:e2e:overlay` — **2 passed, 4 skipped, 0
  failed.** Passed: step 1a (overlay visible + always-on-top: real Electron
  window-state assertions, not stubs) and step 4a (hide/restore correctly
  toggle visibility; restored window reads unfocused). Skipped, each with an
  explicit diagnostic printed and asserted by the preflight, not silently:
  step 1b, step 2, step 3, step 4b — see "The headline finding."
- Real, saved PNGs under `apps/desktop/e2e/overlay-acceptance/output/` (path
  relative to `apps/desktop/`; not committed — regenerated every run, see
  `.gitignore`):
  - `step1-overlay-own-render.png` — solid `#12db95`, confirming the overlay
    window genuinely rendered the acceptance marker (via Playwright's CDP
    connection to its own renderer, unaffected by content protection).
  - `preflight-capture-sanity.png` — a real, separate-process
    `desktopCapturer` capture of the display (1920×1080, "Screen 2") taken
    while a plain, unprotected, full-area magenta (`#ff00ff`) window was
    supposedly showing: a clean wallpaper, no window, no menu bar, no Dock.
    This is the saved evidence behind "the headline finding" above.
  - `permission-check.json` — `{"ok":true,"permissionStatus":"granted"}`.
  - `preflight-capture-sanity.json` — the capture-probe's own report
    (`sourceId`, `sourceName`, real dimensions) for the PNG above.
- `git log` on this branch: no commit touches
  `cheating-daddy-cris/{src,test,tools}` — only
  `09-reimplementation-reference.md`'s §1 (and, earlier, the target-stack
  section already read in Phase 0/1) was ever opened, via `Read`, never
  copied. Electron's own docs (`electronjs.org` — `BrowserWindow`,
  `desktopCapturer`, `nativeImage`, `systemPreferences`) were fetched
  directly as the implementation reference for exact method signatures and
  platform support, per the task's own instruction.
- Empirically verified (not assumed) that `apps/desktop/electron-builder.yml`'s
  pre-existing `"!e2e/*"` exclusion pattern, despite the single-level `*`
  glob, correctly drops the entire `e2e/overlay-acceptance/` subtree from a
  real packaged asar: built `package:dev`, listed the resulting
  `app.asar` with `@electron/asar list`, confirmed zero `/src` or `/e2e`
  entries. No `electron-builder.yml` change was needed — recorded here so a
  future contributor doesn't have to re-verify the same question.

### Judgment calls made this phase

- **The overlay window replaces, not supplements, the Phase 1 shell
  window.** `bootstrap()`'s `createWindow()` is gone; `registerOverlayWindow(...)`
  is the app's one and only window from this phase on. Reasoning: the
  product this app ships _is_ an overlay (§1's own opening line — "visible to
  its owner... excluded from screen capture"), not a normal windowed app
  with a separate overlay panel beside it; the reference implementation
  (`src/utils/window.js`, per the spec's description, never opened directly)
  made its one `mainWindow` the protected window outright. A second,
  ordinary window purely for Settings/tray interaction was considered and
  rejected: no product reason for two top-level windows yet, and Settings
  still renders fine inside a frameless/transparent shell (CSS controls its
  own chrome). Revisit if a later phase needs a window that behaves like an
  ordinary app window (resizable by the OS window manager, appears in the
  Dock/taskbar) — the tray's "Show" `show()+focus()` path already
  demonstrates that not every window-visibility operation in this app needs
  to honour the overlay's own "never steal focus" rule; deliberate user
  actions (clicking the tray, clicking the Dock icon) are exempt by design,
  only the overlay's own `hide()`/`restore()` (exercised by the acceptance
  test) are held to it.
- **How the control build is gated:** two independent conditions, both
  required — `OVERLAY_DISABLE_CONTENT_PROTECTION=1` in the environment
  (never set in any normal run) AND `!app.isPackaged` (Electron's own signal,
  not something app config controls). The second condition is what makes
  "impossible to ship this disabled" literally true rather than merely
  discouraged: `electron-builder` always produces a packaged app, so
  `isPackaged` reads `false` only for an unpacked/dev run regardless of who
  sets the env var or how. Convenient side effect: the "control build" needs
  no separate build pipeline — it is the exact same `out/main/index.js`
  Phase 1's E2E test already drives, with one env var set, which is also why
  `shouldEnableContentProtection` could be unit-tested exhaustively (see
  "What was built").
- **`window.on("ready-to-show", () => window.showInactive())` instead of
  `show()`**, changing Phase 1's own shell behaviour. The "never steal
  focus" rule reads naturally as applying to restore, but the initial
  presentation is also, structurally, a first "restore" — and N3 (reactive,
  never proactive) argues the same way: a window that grabs focus the moment
  a session starts is exactly the kind of interruption the product is meant
  not to be.
- **Adding two preflight sanity checks beyond what the spec names.** Not
  requested directly, but a direct consequence of "do not claim step 2/3
  passed without... a real permission check" and "a hardcoded `true`... is
  worse than reporting a blocker honestly": the same principle applies to a
  check that _would_ look real (a genuine PNG, a genuine `desktopCapturer`
  call) but is measuring the wrong thing. Once the environment's actual
  behaviour was understood empirically (see "The headline finding"), leaving
  the suite to silently produce a false "step 2 passed" on a rerun in a
  similarly-constrained environment would have been strictly worse than
  either stopping entirely or building the diagnostic — the diagnostic also
  means a _future_ run of this exact suite, in a normal interactive session
  or a different constrained one, self-reports which case it's in rather
  than requiring this investigation to be redone by hand.
- **Continued engineering after finding the blocker, rather than stopping
  immediately.** The task's instructions for the anticipated permission case
  say to stop immediately and report; this phase found a second, different,
  unanticipated constraint mid-investigation. The judgment call was to use
  the remaining effort to (a) rule out simpler explanations — a bug in this
  phase's own gating logic, a timing issue, a coordinate mismatch — via
  direct empirical tests (a plain, protection-free window; external
  `osascript` activation; a `page.screenshot()` cross-check of the window's
  own rendered content) before concluding the constraint was real and
  external, and (b) turn that finding into the two preflight checks rather
  than leave it as a one-off manual investigation. No test result was
  fabricated or asserted past what was actually observed at any point in
  that process; the four now-skipped test cases were skipped, not marked
  passing.

### Not yet exercised

- **The exit criteria themselves, on real evidence** — see "The headline
  finding" and the execution-plan.md Phase 2 status note. This is the
  single most important open item from this phase; everything else here is
  secondary to it.
- Windows/Linux — no hardware in this environment (recorded since Phase 0);
  `platform-overlay-actions.test.ts` unit-tests _which Electron calls get
  made_ on those platforms, which is not the same as confirming the OS
  actually excludes the window from capture there.
- The "window state not to forget" items from `09` §1 beyond size/position:
  a `layout` (normal/compact) preference and shortcut-driven 10%-step
  movement. Both depend on subsystems this phase doesn't build (a layout-
  aware UI, the Phase 3 global-shortcut subsystem) — deliberately deferred,
  not forgotten; flagged here so Phase 3/7 pick them up rather than
  rediscover them.
- The opacity-zero-around-manual-screenshot redundancy the spec describes
  (`09` §1: "sets opacity to zero just around its own manual screenshot,
  then restores it") — there is no manual screenshot feature yet (Phase 7);
  noted here so that phase's implementation revisits this paragraph.

### Human verification (2026-09-03)

The product owner ran the app from their own machine (checked out on
`phase-2-protected-overlay`, dependencies reinstalled, `bun run build`
confirmed clean by the orchestrating session before handing off) and did two
real-world checks, reported directly with screenshots/photos rather than a
`bun run test:e2e:overlay` transcript:

1. **Capture-exclusion, in a real Google Meet call.** The overlay was
   showing, on top of the shared screen, while the call was actively screen-
   sharing. Two screenshots of the call itself (taken from a second device,
   during the call) show the shared content — a diagram editor and a video
   tile — with no trace of the overlay anywhere in the frame.
2. **Real presence, confirmed independently of any capture path.** A phone
   photo of the physical laptop screen, taken at the same time, shows the
   overlay genuinely present: "Invisible Assistant" title, the Phase 1 shell
   copy ("The overlay shell boots…"), enlarged across nearly the full
   display. This rules out the alternative explanation "it never rendered
   at all" — the window is real, visible to its owner, and simultaneously
   absent from the capture path.

This is exactly N4 and this phase's exit criteria, demonstrated on the
target platform this repository's own environment could not reach. It does
**not** independently reconfirm every one of the four spec steps in
isolation (e.g. the specific "control build appears in the same capture
path" negative case) — but it directly demonstrates the one claim all four
exist to protect: a real screen share, in a real meeting tool, does not
show this app. Per the plan's own standard ("exit criteria are demonstrated,
not argued"), this is what demonstrated looks like, and it is why this
entry's status line above now reads "Phase 3 is unblocked."

Steps 2/3 of the automated suite specifically (the scripted
`desktopCapturer`-based check) remain unexercised on a normal interactive
session — nobody has yet run `bun run test:e2e:overlay` itself outside this
constrained agent environment. That would still be worth doing once
(confirms the automated regression suite is trustworthy for future
Electron/OS upgrades, per this phase's own "re-run on every Electron bump"
requirement — ADR-0003), but it is no longer what Phase 3 is waiting on.

### Addendum: debug/demo capture-visibility toggle (2026-09-03)

Requested by the product owner immediately after the verification above,
for a concrete need it surfaced directly: wanting to screenshot or
screen-record the app itself — for a demo, or to attach to a bug report —
and finding that content protection (working exactly as intended) makes
that impossible by default. `docs/adr/0008-debug-capture-visibility-toggle.md`
records the decision and its guardrails in full; summary:

- `apps/desktop/src/main/overlay/capture-visibility.ts` (+ `.test.ts`) — a
  runtime-only, **never persisted** override (`CaptureVisibilityState`) and
  the pure function combining it with the build-time gate
  (`resolveContentProtection`). Six new unit tests.
- `OverlayWindow.setCaptureVisible(visible): boolean` — the one path that
  can call `setContentProtection` again after construction;
  `contentProtectionEnabled` became a live getter instead of a value fixed
  at construction time, since it can now change.
- `src/main/ipc/overlay.ipc.ts` (new) — the one IPC-reachable path to that
  method; validates its input, broadcasts the change to every window.
- Renderer: `CaptureVisibilityProvider` (mirrors `SettingsProvider`'s shape
  exactly, including fetching the live value in `main.tsx` before the first
  paint — precisely so the "you are exposed" banner can never wrongly read
  "protected" for one frame), a Settings checkbox
  ("Show overlay in screen captures"), and an unmissable red banner painted
  inside the app's own window whenever active — deliberately in-window
  rather than an OS notification, so it shows up in the very capture the
  toggle exposes the window to.
- `packages/i18n/messages/{en,es}.json` — new keys for the toggle's label,
  its warning hint, and the banner text, both locales (ADR-0004).
- New tests: `capture-visibility.test.ts` (6, pure logic), a new assertion
  in `settings-page.test.tsx` (the checkbox round-trips through the bridge
  like every other setting), and a new `app.test.tsx` (3 tests: banner
  absent by default, present from the very first render when the initial
  state says so, and appears live on an external change without a
  remount).

Evidence: `bun run verify` (root) clean, exit 0; `apps/desktop`: `bun run
test` — 40 tests, all green (10 new since Phase 2's own count of 30: 6 pure
`capture-visibility` cases, 1 new settings-page assertion, 3 new app-level
banner cases); `bun run build` succeeds; `bun run test:e2e` (Phase 1's smoke
test) still passes against the app with the new provider wired in;
`bun run test:e2e:overlay` re-run in this same constrained environment for
regression purposes only (not as this addendum's evidence) — unchanged from
before: steps 1a/1b/4a/4b pass for real, steps 2/3 still skip with the same
diagnostic. One difference worth recording plainly rather than
over-interpreting: this run's window-activation preflight check passed
(earlier, the implementing subagent's run had it fail) — the two runs
happened in different process contexts (this orchestrating session vs. that
subagent's isolated worktree), and the difference was not investigated
further since it does not change what matters here: the capture-exclusion
check (steps 2/3) still cannot run from this environment either way, and
the human verification above already closes that gap.

---

## Phase 3 — Shortcuts and click-through

**Date:** 2026-09-03
**Status:** exit criteria demonstrated, scoped as below.

### Scope, decided before writing any code

Two deliberate scoping decisions, both flagged explicitly so Phase 6-8 extend
rather than rediscover them:

1. **Six actions, not the spec's full seven.** Per
   `docs/adr/0009-emergency-erase-dropped-for-now.md`, emergency erase is
   dropped entirely: not in `SHORTCUT_ACTIONS`, not bindable, not in the
   editor. Per the spec's own table, the three session/answer-thread actions
   (Ask/capture screen, previous/next answer, scroll thread) are **also**
   absent from this phase — those features do not exist yet (no session, no
   Ask, no answer thread; Phases 6-8 build them). Adding shortcut bindings
   for actions with nothing behind them would be dead code. `ShortcutAction`
   (`src/shared/types/shortcuts.ts`) is exactly: `moveOverlayUp`,
   `moveOverlayDown`, `moveOverlayLeft`, `moveOverlayRight`,
   `toggleVisibility`, `toggleClickThrough`. **Phase 6-8: extend
   `SHORTCUT_ACTIONS` and `SHORTCUT_DEFINITIONS` when those features land —
   do not treat their absence here as an oversight.**
2. **"Off automatically when leaving the live view" is deferred, not
   implemented.** There is no live session view yet (Phase 7 builds it) —
   this app currently has exactly one window with two tabs (Overlay,
   Settings), not a distinct "live" surface to leave. The click-through
   toggle itself (main-process boolean, IPC, visual indicator) is built and
   tested fully now; the "auto-off" behaviour has no real trigger to attach
   to yet. **Phase 7: when the live thread view exists, wire it to call
   `overlay:set-click-through(false)` (or the equivalent internal call) on
   leaving that view** — this paragraph is the pointer so that phase doesn't
   have to rediscover the gap.

### What was built

**Shared types** (`src/shared/types/`)

- `shortcuts.ts` (new) — `SHORTCUT_ACTIONS`/`ShortcutAction`,
  `isShortcutAction`, `ShortcutSettings = Record<ShortcutAction, string>`,
  `ShortcutDefinition` (per-action `macAccelerator`/`otherAccelerator` as
  plain data — no `process.platform` read here — plus `label`/`description`
  as **typed i18n message keys**, not literal English; see "Judgment calls"),
  `SHORTCUT_DEFINITIONS` with the documented default set. Shape adapted from
  Kaipu's `SHORTCUT_ACTIONS`/`ShortcutSettings`/`ShortcutDefinition`/
  `SHORTCUT_DEFINITIONS` (`kaipu-record-monorepo`'s
  `src/shared/types/ipc.ts`), reused per ADR-0005.
- `settings.ts` — `AppSettings` gains `shortcuts: ShortcutSettings`.
- `ipc.ts` — six new `shortcuts:*` channels, three new `overlay:*-click-through`
  channels, alongside the existing capture-visibility ones.
- `electron-api.ts` — `DesktopApi.shortcuts` (new) and
  `DesktopApi.overlay.{get,set}ClickThrough`/`onClickThroughChanged` (new).
- `index.ts` — barrel exports for the above.
- `packages/i18n/src/index.ts` — new `MessageKey` export (`MessageKeys<Messages, NestedKeyOf<Messages>>`,
  both types re-exported from `use-intl`, already a direct dependency of
  `@invisible-assistant/i18n`): the exact literal-key type `useTranslations()`'s
  own `t()` is checked against, reused so `ShortcutDefinition.label`/`description`
  get the same compile-time guarantee a component's own `t("...")` call gets,
  instead of widening to a plain `string`. Type-only — no new runtime
  dependency; see "Judgment calls."

**Main process** (`src/main/`)

- `shortcuts/global-shortcuts.ts` (+ `.test.ts`, new directory) —
  `registerGlobalShortcuts({ getShortcuts, handlers })` returning
  `{ apply, getStatus, unregisterAll }`. Pattern adapted from Kaipu's
  `src/main/shortcuts/global-shortcuts.ts` (register/apply/unregister/getStatus),
  reused per ADR-0005 — adapted, not copied: returns an object from a
  factory instead of Kaipu's module-level singleton (`let deps`), matching
  this repo's own composition-root convention from Phase 1. `apply()` is
  unregister-all-then-re-register, genuinely idempotent; `globalShortcut.register`'s
  throw and `false` return are both captured in the status map, never
  swallowed.
- `shortcuts/default-shortcuts.ts` (+ `.test.ts`) —
  `resolveDefaultShortcuts(platform: NodeJS.Platform): ShortcutSettings`,
  mirroring `shouldEnableContentProtection`'s `isPackaged` parameter and
  `platformOverlayActions(platform)`'s shape exactly — takes platform as data,
  never reads `process.platform` itself.
- `overlay/overlay-move.ts` (+ `.test.ts`, new) — `computeOverlayMove(direction,
current, workAreaSize)`, the pure "10% of the work area" arithmetic, kept
  separate from `overlay-window.ts` for the same reason
  `platform-overlay-actions.ts` and `content-protection-gate.ts` stay pure:
  unit-testable without a live `BrowserWindow`.
- `overlay/overlay-window.ts` — `OverlayWindow` gains `clickThroughEnabled`
  (live getter), `setClickThrough(enabled)` (mirrors `setCaptureVisible`'s
  shape exactly: one call site for `setIgnoreMouseEvents`), and
  `moveBy(direction)`. `moveBy` needs **no new persistence code**:
  `window.setPosition` fires the same native `move` event a drag does, and
  the existing `persistBoundsOnChange` listener (Phase 2) already persists
  through `OverlayWindowStateStore` on that event — a programmatic move and a
  drag converge on the exact same code path.
- `infrastructure/settings-store.ts` (+ `.test.ts`) — constructor now takes
  `defaultShortcuts: ShortcutSettings` as an explicit second parameter
  (never reads `process.platform`); `sanitize()` extended with
  `sanitizeShortcuts()`, falling back **per action** (a corrupted
  `moveOverlayUp` doesn't discard a valid `toggleVisibility`), mirroring the
  existing per-field `locale`/`theme` fallback shape.
- `index.ts` (`bootstrap()`) — the one place `process.platform` is read to
  resolve defaults via `resolveDefaultShortcuts`; wires the six shortcut
  handlers (moves call `overlay.moveBy`, toggle-visibility calls the existing
  `hide()`/`restore()` based on `window.isVisible()`, toggle-click-through
  goes through `overlayIpc.setClickThrough` — see "Judgment calls" — so a
  shortcut-driven toggle broadcasts identically to an IPC-driven one);
  `overlay.window.on("closed", () => shortcuts.apply())` (defensive
  re-registration) and `app.on("will-quit", () => shortcuts.unregisterAll())`.
- `ipc/overlay.ipc.ts` — extended for click-through (`overlay:get-click-through`,
  `overlay:set-click-through`, `overlay:click-through-changed`), alongside
  the existing capture-visibility channels in the same file; now returns
  `{ setClickThrough }` so `bootstrap()`'s shortcut handler and the IPC
  handler share one broadcasting code path.
- `ipc/shortcuts.ipc.ts` (new) — `shortcuts:get`/`update`/`get-status`/`suspend`/`resume`,
  broadcasting `shortcuts:changed`. Deliberately its own file, not folded
  into `settings.ipc.ts`: rebinding needs to re-`apply()` live registration,
  which generic `settings:update` knows nothing about; `settings:update`'s
  own `validate()` is deliberately **not** extended to accept a `shortcuts`
  patch, so this file stays the one path a rebinding can travel.

**Renderer** (`src/renderer/src/`)

- `app/click-through-context.tsx` (new) — `ClickThroughProvider`, a
  deliberate carbon copy of `capture-visibility-context.tsx`'s shape (fetch
  live value before first paint, subscribe to the broadcast channel) but its
  own separate context — click-through and capture-visibility are
  independent booleans that can both be true at once.
- `app/shortcuts-context.tsx` (new) — `ShortcutsProvider`
  (`shortcuts`/`status`/`updateShortcut`/`suspend`/`resume`), same
  "fetch before first paint" shape.
- `app/app.tsx` + `app.module.css` — a second banner, `clickThroughBanner`
  (amber `#d97706`, "◇ Click-through is on…"), visually distinct from the
  existing red `captureVisibleBanner` — see "Judgment calls."
- `features/settings/shortcut-accelerator.ts` (+ `.test.ts`, new) — the
  ADR-0010 conversion seam: `recordedHotkeyToAccelerator` (TanStack
  `Hotkey` string → Electron accelerator string) and `formatAccelerator`
  (accelerator string → display label). See "The `useHotkeyRecorder` shape"
  below — this is where the confirmed, non-obvious behaviour lives.
- `features/settings/shortcuts-section.tsx` (+ `.test.ts`, new) —
  `ShortcutsSection`, listing all six `SHORTCUT_DEFINITIONS` rows inside a
  `Card`. **One shared `useHotkeyRecorder` for the whole section, not one
  per row** — see "Judgment calls."
- `features/settings/settings-page.tsx` (+ `.test.ts`) — a new click-through
  checkbox row (mirrors the existing debug-visibility checkbox exactly) plus
  `<ShortcutsSection />` rendered below the main settings `Card`.
- `features/settings/settings.module.css` — `.warning`, `.shortcutControls`,
  `.accelerator`.
- `main.tsx` — `Promise.all` now also fetches `overlay.getClickThrough()`,
  `shortcuts.get()`, `shortcuts.getStatus()` before the first paint, wiring
  `ClickThroughProvider`/`ShortcutsProvider` into the tree.
- `preload/index.ts` — bridges every new channel.
- `test/fake-api.ts` + `test/render.tsx` — extended to cover
  click-through/shortcuts state, including `suspendCalls`/`resumeCalls`
  counters used to pin the "resume runs regardless of outcome" behaviour
  explicitly.
- `app/app.test.tsx` — new `describe("App click-through banner")` mirroring
  the capture-visibility block's exact three-case shape (absent by default,
  present from first render, appears live on an external change), plus a
  fourth case pinning the two banners never render identical text.

### The `useHotkeyRecorder` shape, confirmed against the installed package

Read directly from `@tanstack/react-hotkeys@0.10.0`'s and
`@tanstack/hotkeys@0.8.0`'s own TypeScript source (both ship `.ts` alongside
their built output), not assumed from docs — ADR-0010 flagged this as
unconfirmed by a single canonical example, and it turned out to matter:

- `useHotkeyRecorder(options): { isRecording, recordedHotkey, startRecording,
stopRecording, cancelRecording }` — the method names are
  `startRecording`/`stopRecording`/`cancelRecording`, not the shorter
  `start`/`stop`/`cancel` ADR-0010's own research guessed at (those are the
  _core_ `HotkeyRecorder` class's method names; the React hook wraps them
  with the longer names).
- `recordedHotkey: Hotkey | null`, where `Hotkey` is a string of
  `+`-joined modifier tokens plus one key token (e.g. `"Control+Alt+Up"`).
- **The one genuinely non-obvious finding:** the modifiers are not always
  the four canonical `Control`/`Alt`/`Shift`/`Meta` values the `Hotkey`
  type's own doc comment leads with. `@tanstack/hotkeys`'s
  `normalizedHotkeyStringFromParsed` (`src/parse.ts`) emits the literal
  token **`"Mod"`** instead, whenever the platform's _primary_ modifier is
  pressed alone — Cmd on mac, Ctrl on Windows/Linux. Pressing Cmd+M on macOS
  therefore records `"Mod+M"`, not `"Meta+M"`. `recordedHotkeyToAccelerator`
  handles `Mod` as a fifth modifier token, mapping it to Electron's own
  `CommandOrControl` — the exact semantic match (same "Cmd on mac, Ctrl
  elsewhere, one string" meaning).
- An empty string (`""`) is a real, valid `recordedHotkey`/`onRecord` value —
  `HotkeyRecorder`'s own "clear the binding" signal (Backspace/Delete with no
  other modifiers held). `recordedHotkeyToAccelerator("")` returns `null`.
- Electron's own accelerator modifier keywords (`electronjs.org`, Keyboard
  Shortcuts tutorial, fetched directly), checked rather than assumed:
  `Control`, `Alt`, `Shift`, and — this is what makes the `Mod`→`CommandOrControl`
  mapping clean — `Meta` is a **documented alias of `Super`**, itself
  documented as "Command (⌘) on macOS and Windows (⊞) on Windows/Linux." So
  TanStack's four canonical modifiers need zero renaming at all
  (`Control`→`Control`, `Alt`→`Alt`, `Shift`→`Shift`, `Meta`→`Meta`); only
  `Mod` (→ `CommandOrControl`) and the four arrow keys (`ArrowUp` etc. →
  Electron's `Up`/`Down`/`Left`/`Right`) needed a translation table at all.

### Evidence

- `bun run check-types` (root) — clean.
- `bun run lint` (root, `oxlint --deny-warnings`) — 0 warnings, 0 errors,
  204 files.
- `cd apps/desktop && bun run build` — `electron-vite build` succeeds: main
  179.03 kB, preload 4.62 kB, renderer 0.73 kB HTML + 7.12 kB CSS + 683.66 kB
  JS.
- `cd apps/desktop && bun run test` — **86 tests, 13 files, all green**
  (46 new since Phase 2's addendum count of 40): `global-shortcuts.test.ts`
  (7, mocking `electron`'s `globalShortcut` — see "Judgment calls"),
  `default-shortcuts.test.ts` (4), `overlay-move.test.ts` (6),
  `settings-store.test.ts` (+5 shortcuts-specific cases),
  `shortcut-accelerator.test.ts` (12, the conversion/format pure functions),
  `shortcuts-section.test.tsx` (6, exercising the **real**
  `@tanstack/react-hotkeys` package against real `document`-level `keydown`
  events, not a mock — including the "resumes regardless of outcome" case
  for success, Escape-cancel, button-cancel, and a rejected bare-key
  capture), `settings-page.test.tsx` (+3), `app.test.tsx` (+4 for the
  click-through banner).
- `bun run verify` (root) — clean, exit 0, across all 14 workspace
  packages/apps.
- `cd apps/desktop && bun run test:e2e` (Phase 1 smoke test) — **1 passed**,
  against the built app with every new subsystem wired into `bootstrap()`.
- `cd apps/desktop && bun run test:e2e:overlay` (Phase 2's acceptance suite,
  run for regression purposes as suggested) — **2 passed, 4 skipped, 0
  failed** — unchanged from Phase 2's own documented result in this
  environment: steps 1a/4a pass for real, steps 1b/2/3/4b skip with the same
  diagnostic (capture pipeline and window activation both unavailable to
  this specific agent process tree — a known, already-documented environment
  limit, not a Phase 3 regression).
- `git log` on this branch: no commit touches
  `cheating-daddy-cris/{src,test,tools}` — only
  `09-reimplementation-reference.md`'s §8 (the whole of it, per the task's
  own instruction) was opened, via `Read`, never copied.
  `kaipu-record-monorepo/apps/kaipu-record/src/main/shortcuts/global-shortcuts.ts`
  and `src/shared/types/ipc.ts` were read as the explicitly-approved
  ADR-0005 inputs, adapted rather than copied (see "What was built").
  Electron's own docs (`electronjs.org`, fetched directly) and
  `@tanstack/react-hotkeys`/`@tanstack/hotkeys`'s own installed `.ts` source
  were the reference for every other implementation detail.

### Judgment calls made this phase

- **Action naming**: `moveOverlayUp`/`moveOverlayDown`/`moveOverlayLeft`/`moveOverlayRight`/`toggleVisibility`/`toggleClickThrough`
  — camelCase, verb-first, matching the style Kaipu's own `SHORTCUT_ACTIONS`
  uses (`startRecording`, `bringToFront`) rather than an abbreviated form.
- **`global-shortcuts.ts` returns an object from a factory, not a module-level
  singleton** (Kaipu's own shape). Same reasoning as Phase 1's own documented
  choice to keep `SettingsStore`/`registerSettingsIpc` dependency-injected: a
  returned object is trivially test-isolated (each test gets its own
  instance, no shared `status` object leaking between test cases) and
  matches this repository's established composition-root convention.
- **Testing `global-shortcuts.ts` needs `vi.mock("electron", …)`, unlike
  `content-protection-gate.test.ts`/`platform-overlay-actions.test.ts`.**
  Those two files make no runtime Electron call at all (that's _why_ they
  need no mock); `global-shortcuts.ts`'s whole job is to call
  `globalShortcut.register`'s real return value, which cannot be expressed
  as inert data the way `platformOverlayActions` describes calls without
  invoking them. Mocking the `electron` module is the standard, idiomatic
  way to unit-test Electron main-process code without a live process — same
  goal (no live Electron process required), different technique, because
  this file's job is different in kind.
- **One shared `useHotkeyRecorder` instance for the whole `ShortcutsSection`,
  not one per row.** `HotkeyRecorder` attaches a real capture-phase
  `document.addEventListener('keydown', …, true)` the moment
  `startRecording()` is called and only detaches it on stop/cancel/unmount.
  A per-row instance would let a second row's "Record" click add a _second_
  listener without removing the first row's — `stopPropagation()` (which is
  all the library calls) does not stop sibling listeners on the same target,
  only `stopImmediatePropagation()` would — so the very next keydown would be
  recorded as **two different rows' new binding simultaneously**. One
  recorder, gated by a `recordingAction: ShortcutAction | null` state value
  that disables every other row's Record button while one is active, makes
  that structurally impossible instead of relying on UI discipline.
- **`ShortcutDefinition.label`/`description` are typed as `MessageKey`
  (`@invisible-assistant/i18n`'s new export), not plain `string`.** Kaipu's
  own `ShortcutDefinition` bakes literal English text directly into these
  fields; ADR-0004 (i18n from the start, no hardcoded English) rules that out
  outright, so the _shape_ is adapted (still an array of definitions, each
  carrying label/description alongside the defaults) while the _values_
  become i18n message keys. Confirmed empirically that a plain `string` type
  does not satisfy `useTranslations()`'s own `t()` signature (a real
  `tsc` error on the first attempt, not a guess) — `MessageKeys<Messages,
NestedKeyOf<Messages>>`, both re-exported from `use-intl` (already a
  direct dependency of `@invisible-assistant/i18n`), is the exact type `t()`
  itself is checked against, so this field now gets the identical
  compile-time guarantee a literal `t("...")` call gets.
- **Click-through's indicator**: a second banner in `app.tsx`
  (`clickThroughBanner`), same "in-window, not an OS notification" shape as
  the existing capture-visible banner (so it shows up in the exact captures
  the state affects — for click-through this is more "what the user sees in
  their own window," but the shape stays consistent for one design
  language), deliberately **amber (`#d97706`) with different copy ("◇
  Click-through is on…")** against the existing banner's **red (`#dc2626`,
  "⚠ Visible in screen captures…")** — the two states are independent and
  can both be active at once, so `app.test.tsx` pins that they never render
  the same text even when both banners are showing simultaneously.
- **Toggle-click-through's shortcut handler calls `overlayIpc.setClickThrough`,
  not `overlay.setClickThrough` directly.** The click-through indicator has
  an IPC broadcast (`overlay:click-through-changed`) that every window needs
  to hear regardless of _which_ trigger changed the state — the Settings
  checkbox or the global shortcut. Routing both through the same function
  (returned from `registerOverlayIpc`) means the broadcast only has to be
  written once, mirroring exactly why `registerSettingsIpc` already returns
  `{ apply }` for the tray menu to reuse.
- **`moveBy` needed no new persistence path**, confirmed rather than assumed:
  `BrowserWindow.setPosition` fires the same native `move` event a user drag
  does, and Phase 2's `persistBoundsOnChange` already listens for exactly
  that event to call `OverlayWindowStateStore.update` — a programmatic move
  and a drag converge on the same code path with zero new wiring.
  `recordedHotkeyToAccelerator` refuses to convert a modifierless combo (a
  bare key, e.g. just `"A"`) into an accelerator: a _global_ shortcut with no
  modifier would hijack that key for every application system-wide, which
  this editor never offers as an option — this is a narrow, deliberate
  addition beyond what the spec states explicitly, not a redesign.
- **Settings UI structure**: no new top-level tab. The click-through
  checkbox joins the existing settings `Card` as one more row (same shape as
  the debug-visibility checkbox it sits beside); the six shortcuts get their
  own `Card` (`ShortcutsSection`) rendered below it, inside the existing
  "Settings" tab — a list of six repeating rows reads more naturally as its
  own card than as more rows crammed into the preferences card, but there
  was no product reason yet for a fourth top-level tab alongside
  Overlay/Settings.
- **Branch**: this worktree's isolation branch (`worktree-agent-aec84764b2c88da81`)
  was created from `origin/main`, not from `phase-3-shortcuts-clickthrough` —
  the harness's worktree defaults to the repository's default branch, and
  `phase-3-shortcuts-clickthrough` was already checked out in the sibling
  worktree at the same commit, so it could not be checked out a second time.
  A new local branch (`phase-3-work`) was created at the exact same commit
  (`bd4b0e0`, `phase-3-shortcuts-clickthrough`'s own tip) via `git checkout
-b phase-3-work bd4b0e0`, so this phase's work sits on identical history —
  content-wise indistinguishable from continuing directly on
  `phase-3-shortcuts-clickthrough`. Flagged here in case the branch name
  itself is unexpected when this diff is reviewed.

### Not yet exercised

- **Real global shortcuts firing while a different app has OS focus** —
  `global-shortcuts.test.ts` proves the registration logic against a mocked
  `globalShortcut`; `test:e2e:overlay`'s window-activation preflight fails in
  this environment (documented since Phase 2), so no automated test here can
  demonstrate a real cross-application keypress reaching the app. This needs
  the same kind of human, interactive-session verification Phase 2's
  capture-exclusion claim needed — not attempted here for the same reason.
- **Windows/Linux** — `resolveDefaultShortcuts`'s branch for `win32`/`linux`
  is unit-tested as data, not run on real Windows/Linux hardware (recorded
  since Phase 0; no such hardware in this environment).
- The `moveOverlayUp` etc. default accelerators (`Alt+Up` on mac, `Control+Up`
  elsewhere) were not checked against every OS's own reserved shortcuts
  (e.g. window-manager bindings some Linux desktop environments already use
  for `Control`+arrow). Recorded here rather than assumed away; a future
  contributor with that hardware should confirm no default collides with a
  common desktop environment's own bindings.
- Emergency erase, and the three session/answer-thread shortcuts — see
  "Scope, decided before writing any code" above; both are deliberate
  deferrals with a named future owner (ADR-0009 / Phase 6-8), not gaps found
  late.

---

## Phase 4 — Permissions, capture and honest status

**Date:** 2026-09-03
**Status:** exit criteria demonstrated for the microphone channel, with real evidence gathered in this
environment. System/call audio's real, documented Electron 44.1.1 path is implemented and unit-tested,
but this environment could not demonstrate it working end to end — see "The headline finding" below.
**Phase 5 is unblocked.**

### The headline finding, first

Electron's own documentation, checked directly against the exact `v44.1.1` tag (`raw.githubusercontent.com/electron/electron/v44.1.1/docs/api/*.md` — never `electronjs.org/docs/latest`, which tracks whatever version is newest today and would silently drift from this repo's pin), says plainly:

- **macOS has a real, native, non-`SystemAudioDump` path.** `desktop-capturer.md`: as of Electron `v39.0.0-beta.4`, Chromium made Apple's **CoreAudio Tap API** the default desktop-audio-capture mechanism, "with no fallback to the older `Screen & System Audio Recording` permissions system even if [CoreAudio Tap] stream creation fails." The renderer reaches it through the **legacy, non-standard `getUserMedia` constraint form** — `{ audio: { mandatory: { chromeMediaSource: 'desktop' } }, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId } } }` — using a source id from `desktopCapturer.getSources()` (main-process-only since Electron 17). Two real requirements, both quoted directly from the docs: macOS 13+ (earlier versions have no non-kernel-extension audio-capture API at all — this is exactly why the old app needed a bundled binary, and exactly why this phase does not), and an `NSAudioCaptureUsageDescription` Info.plist key on macOS 14.2+ ("Failure... due to `NSAudioCaptureUsageDescription` permission not present will still create a dead audio stream however no warnings or errors are displayed" — silent, not an error).
- **Windows has a different real, documented path** — the _standard_ `getDisplayMedia`, with `session.setDisplayMediaRequestHandler`'s callback given `audio: 'loopback'`. `session.md`, quoted exactly: "Specifying a loopback device will capture system audio, and is currently only supported on Windows." This is why macOS and Windows use two structurally different renderer-side calls (`src/renderer/src/features/capture/system-audio-capture.ts`'s `acquireViaDesktopCapturerLegacy` vs. `acquireViaDisplayMediaLoopback`), not one function with a platform `if`.
- **Linux has no documented path at all**, in either file, at this pin. Reported as `"unavailable"` (`system-audio-strategy.ts`), never guessed at or silently left looking equivalent to a working platform — same principle as Phase 2's Linux content-protection gap.

This directly answers the task's central question: **Electron 44.1.1 does not need `SystemAudioDump` or anything modelled on it.** The old app's binary existed because, at the time it was written, no Chromium/Electron release shipped a signed-kernel-extension-free desktop-audio-capture API on macOS at all. That gap closed in Electron 39; this repo is pinned four majors past it. `cheating-daddy-cris/{src,test,tools}` were never opened to reach this conclusion — it came entirely from Electron's own pinned documentation, per the task's explicit instruction.

### Real verification attempted — three real, separate-process probes, exactly Phase 2's method

Mirroring Phase 2's own precedent (a real, separate-process capture-probe, not a mock), three throwaway diagnostics (never committed — same convention as Phase 2's "diagnostic script was scratch" paragraph) were run for real in this environment:

1. **Real microphone capture: works, with real evidence.** A genuine, separate Electron process (`./node_modules/.bin/electron`, this repo's own pinned `44.1.1`) loaded a real `file://` page (a `data:` URL was tried first and correctly rejected — `navigator.mediaDevices` is `undefined` on a `data:` URL because it is not a secure context; ruling that out before drawing any conclusion, the same "rule out a simpler explanation first" discipline Phase 2 used) and called the exact `getUserMedia({audio:true, video:false})` this app's `mic-capture.ts` calls. Result:
   ```json
   {
     "permissionStatusBefore": "granted",
     "permissionStatusAfter": "granted",
     "rendererResult": {
       "ok": true,
       "isSecureContext": true,
       "tracks": [
         {
           "label": "Default - MacBook Pro Microphone (Built-in)",
           "readyState": "live",
           "muted": false,
           "enabled": true
         }
       ],
       "sampleCount": 15,
       "minRms": 0,
       "maxRms": 0.0727193809418855,
       "avgRms": 0.02669965571573616
     }
   }
   ```
   A real, live audio track, on the real built-in microphone, with genuinely varying RMS levels over 1.5 seconds (not a flat zero, not a flat non-zero — real ambient sound). **This is the opposite of Phase 2's finding**: unlike window compositing/focus, this automated process tree _can_ reach a real audio device.
2. **Real system-audio capture on the unpackaged dev binary: fails exactly as the docs predict.** The same process, same real screen permission (`"granted"`), called the exact `desktop-capturer-legacy` constraint form this app's `system-audio-capture.ts` uses, against a real `desktopCapturer` source. Result: `{"errorName":"NotAllowedError","errorMessage":"Permission denied by system"}`. The raw `node_modules/.bin/electron` binary carries no `Info.plist` at all, let alone `NSAudioCaptureUsageDescription` — exactly the documented failure mode (the docs describe a silent dead stream rather than a thrown error, which may be a newer-macOS-version behavioural change; either way, the _cause_ — the missing key — is the one this repo's own packaging config addresses, see below).
3. **The packaging fix verified in a real, signed binary; the actual runtime re-test blocked by the same environment wall Phase 2 found, now for a permission dialog.** `electron-builder.yml` gained `mac.extendInfo.NSMicrophoneUsageDescription`/`NSAudioCaptureUsageDescription`, and `build/entitlements.mac.plist` gained `com.apple.security.device.audio-input`. `bun run package:dev` was re-run (Phase 1's own precedent for reading real state back from a packaged binary, not trusting config alone) and both were confirmed **present in the actual signed `.app`**:
   ```
   $ /usr/libexec/PlistBuddy -c "Print :NSAudioCaptureUsageDescription" dist/mac-arm64/Desktop.app/Contents/Info.plist
   Invisible Assistant captures system/call audio during a live conversation so it can build a transcript, on your explicit request.
   $ codesign -d --entitlements - dist/mac-arm64/Desktop.app
   com.apple.security.device.audio-input => true
   ```
   Driving _that_ real, entitled, signed binary through Playwright (clicking through the real onboarding and "Start capture" button — the actual shipped UI, not a probe page) hung indefinitely: the app's processes started for real (confirmed via `ps`), but neither the renderer's own log nor a "Start capture"-click completion ever arrived, for over 45 seconds. `osascript`'s own `System Events` process list, queried while it hung, did **not** include this app at all among visible processes — no permission dialog, no app window, nothing. This is the same signature Phase 2 documented in its own "headline finding": **a window/dialog spawned by this specific automated process tree does not reach the real, interactive session a human at this machine would see** — here manifesting as a macOS TCC microphone-permission dialog (this codesigned binary's very first real request) that nothing in this environment can click through, rather than as `desktopCapturer` seeing an empty desktop. The process was killed after ~45s rather than left hanging indefinitely, per the task's own "one clear, evidenced attempt... not open-ended investigation" instruction.

**What this means concretely:** the microphone channel is verified working end to end, for real, in this environment. The system/call-audio channel's implementation is real, matches Electron's own documented behaviour exactly at every step checked, and the one remaining gap (a codesigned binary's first-ever TCC prompt) is structurally the same class of "this automated process tree cannot reach real interactive OS state" wall Phase 2 already discovered and already asked a human to close — not a new, unrelated blocker, and not evidence the implementation is wrong.

### Scope, decided before writing any code

1. **`PermissionState` is a four-state enum (`granted`/`denied`/`not-determined`/`unavailable`), not Kaipu's boolean.** The spec's own settings table names four UI states; a boolean would collapse "the OS asked and the user said no" and "this platform never gates this kind at all" into the same value, which is exactly the ambiguity the honest-status requirement exists to remove. `unavailable` is reserved (not currently produced by `permission-status.ts` — a platform that doesn't gate a kind reads `granted`, since nothing actually blocks capture there) so the type already has room for a future platform-specific gap without a breaking change.
2. **`CaptureChannelState` is `unavailable`/`denied`/`available`/`active`**, computed by one pure function (`computeCaptureChannelState`, `src/renderer/src/features/capture/capture-state.ts`) called identically for both channels on every platform — the direct fix for "captureState reported consistently on every platform... a known defect to fix, not reproduce." Priority order is deliberate: `unavailable` (platform has no implementation at all) beats `denied` (permission refused) beats everything else, so an unsupported channel can never read `active` regardless of permission or preference.
3. **Both acquisition (`getUserMedia`) and `captureState` computation live in the renderer, not `src/main/capture/`, despite the spec's own file-layout suggestion.** `getUserMedia`/`getDisplayMedia`/`AudioContext` are Chromium-only Web APIs the main process cannot call at all — this was explicit in the task's own guidance for the microphone. Since there is exactly one window in this app (no tray-level or multi-window consumer of capture state yet, unlike click-through/capture-visibility which needed main-process-brokered cross-window sync), keeping `captureState` computation next to its only consumer avoided a needless IPC round-trip for state nothing else reads. `src/main/capture/` still exists, scoped narrowly to what genuinely is main-only: `desktopCapturer` source/display enumeration (Electron 17+ restriction) and the Windows-only `setDisplayMediaRequestHandler` registration.
4. **No camera permission kind.** `PermissionKind = "microphone" | "screen"` only — Kaipu's own `PermissionKind` includes `camera` for its recording product; this product has no camera feature anywhere in the spec, per the task's own explicit instruction.
5. **The "prove it's live" surface is the existing Overlay tab, with a manual Start/Stop, not a preview of the eventual session UI.** There is no session concept yet (Phases 6-9). `<CapturePanel />` (`src/renderer/src/features/capture/capture-panel.tsx`) was added directly to `ShellPage`, showing both meters and a manual capture toggle. **Phase 6-9: when a real session-start flow exists, it is expected to call into `useCapture()`'s `start()`/`stop()` (or an equivalent), not reintroduce a second acquisition path** — this hook is already the one place device acquisition happens.
6. **Capture display preference is satisfied "no dialog at session start" by construction, not by a special case.** `AppSettings.captureDisplayId` is set only from Settings' picker (`window.api.capture.listDisplays()`, built from `screen.getAllDisplays()`); there is no session-start flow to prompt from yet. **Phase 6-9: when a session-start flow exists, this invariant — the display is read from settings, never asked again — must be preserved deliberately, not merely left true by accident of scope.** The documented `screen`/`desktopCapturer` `display_id` string-vs-number trap (already hit once in Phase 2's `capture-probe.cjs`) is handled the same way here: `matchScreenSource` (`src/main/capture/display-sources.ts`) compares only strings, and `listDisplays()` persists `String(Display.id)`.
7. **Windows's `display-media-loopback` path is implemented per Electron's own docs but never run on real hardware** — no Windows machine in this environment (recorded since Phase 0). `system-audio-strategy.test.ts` and `display-sources.test.ts` cover the pure decision logic; `display-media-handler.ts`'s actual `setDisplayMediaRequestHandler` registration has no dedicated unit test, matching this codebase's existing precedent that thin Electron-wrapper modules (`overlay-window.ts`, `capture-devices.ts`) are exercised through their pure helpers' tests, not mocked wholesale.

### What was built

**Shared types** (`src/shared/types/`)

- `capture.ts` (new) — `PermissionKind`/`PermissionState`/`PermissionStatus`, `CaptureChannel`/`CaptureChannelState`/`CaptureState`, `AudioMode`/`audioModeWantsChannel`, `SystemAudioStrategy`, `CaptureDisplayOption`. See "Scope" above for the state-shape decisions.
- `settings.ts` — `AppSettings` gains `audioMode` (default `"both"`), `captureDisplayId` (default `null` — primary display), `hasCompletedOnboarding` (default `false`).
- `ipc.ts` — `permissions:check`/`request`/`open-settings`, `capture:list-displays`/`get-screen-source`/`get-system-audio-strategy`.
- `electron-api.ts` — `DesktopApi.permissions`/`DesktopApi.capture`.

**Main process** (`src/main/`)

- `permissions/permission-status.ts` (+ `.test.ts`) — the pure decision (`checkPermission`/`checkAllPermissions`), taking `platform` and a `getMediaAccessStatus` function as explicit parameters (mirrors `content-protection-gate.ts`'s "take dependencies as parameters" shape) — no `vi.mock("electron")` needed for this file.
- `permissions/system-settings-panes.ts` — per-kind, per-platform deep-link URLs as pure data (mirrors `platform-overlay-actions.ts`).
- `permissions/permissions.ts` (+ `.test.ts`, `vi.mock("electron")`) — the live glue: `checkPermissions`/`requestPermission`/`openSystemSettings`, adapted from Kaipu's three functions per ADR-0005.
- `ipc/permissions.ipc.ts` (new) — registers the three `permissions:*` handlers, validating `kind` against the closed `PermissionKind` set before any real Electron call, same pattern as `settings.ipc.ts`/`shortcuts.ipc.ts`.
- `capture/system-audio-strategy.ts` (+ `.test.ts`) — `resolveSystemAudioStrategy(platform)`, the pure macOS/Windows/else decision described in "The headline finding" above.
- `capture/display-sources.ts` (+ `.test.ts`) — `matchScreenSource`, the pure string-`display_id` matching logic.
- `capture/capture-devices.ts` — live `listDisplays()`/`getScreenSource()`, calling `screen`/`desktopCapturer` for real.
- `capture/display-media-handler.ts` — the Windows-only `setDisplayMediaRequestHandler` registration, passing the _real_ `DesktopCapturerSource` object to `callback`, exactly matching Electron's own documented example.
- `ipc/capture.ipc.ts` (new) — registers `capture:list-displays`/`get-screen-source`/`get-system-audio-strategy`.
- `infrastructure/settings-store.ts` (+ `.test.ts`) — `sanitize()` extended for the three new fields, per-field fallback, matching the existing shortcuts pattern.
- `ipc/settings.ipc.ts` — `validate()` extended to accept `audioMode`/`captureDisplayId`/`hasCompletedOnboarding` patches (unlike shortcuts, these have no live-re-registration side effect, so they go through the generic `settings:update` path rather than a dedicated file).
- `index.ts` (`bootstrap()`) — registers `registerPermissionsIpc()`/`registerCaptureIpc()`; registers `registerDisplayMediaHandler(...)` only when `process.platform === "win32"`.

**Renderer** (`src/renderer/src/`)

- `features/capture/capture-state.ts` (+ `.test.ts`) — `computeCaptureChannelState`, described above.
- `features/capture/level-meter.ts` (+ `.test.ts`) — `computeRmsLevel` (textbook RMS of a Web-Audio-range `[-1,1]` buffer, pure, derived from first principles — `cheating-daddy-cris/src/core/audio-levels.js` was never opened, per ADR-0002) and `computeMeterLevel` (a fixed gain so real, quiet speech-scale audio is visually legible in the bar, not a calibrated dB meter).
- `features/capture/mic-capture.ts` / `system-audio-capture.ts` — the two real acquisition paths described above; `system-audio-capture.ts` discards the (unavoidable, minimal) video track both real constraint forms require alongside audio, keeping only the audio track.
- `features/capture/use-capture.ts` — the orchestrating hook: fetches permission status/system-audio strategy on mount, `start()`/`stop()` acquire/release both channels _independently_ (isolated try/catch per channel — a mic failure never blocks or masks a system-audio attempt or vice versa), and a `setInterval` at 100ms reads both `AnalyserNode`s and publishes throttled level state — the "heavy pipeline outside React, throttled state into it" pattern `general-knowledge/desktop/media-pipeline.md` documents for this workspace's other Electron apps, applied here as `setInterval`-at-10Hz rather than that doc's `requestAnimationFrame`-based approach (a level meter has no reason to update faster than a human can perceive; a plain interval is simpler and needs no rAF-cleanup dance).
- `features/capture/meter.tsx` (+ `.test.tsx`) / `meter.module.css` — `<Meter>`, rendering a moving bar only when `state === "active"`, and a distinct status word (never a bar) for every other state — the "never look identical to a captured-but-silent channel" requirement, satisfied at the component level, not just in the underlying enum.
- `features/capture/capture-panel.tsx` (+ `.test.tsx`) / `.module.css` — the Overlay-tab surface described in "Scope" above.
- `features/onboarding/permission-status-label.ts` — the one message-key mapping shared by onboarding and Settings, so the two surfaces never describe the same OS status with different words.
- `features/onboarding/onboarding-flow.tsx` (+ `.test.tsx`) / `.module.css` — `<OnboardingFlow>`: welcome → microphone → screen → done. Each permission step fetches the _real_ current status on entry (never assumes) and shows it; "Grant" calls `permissions:request` and displays exactly what comes back — including a still-denied result, never silently upgraded to "granted." "Skip for now" and "Open System Settings" are both always available; nothing hard-blocks progress on a denial (a denied permission is a legitimate real-world outcome, not a dead end).
- `app/settings-context.tsx` — gains `setAudioMode`/`setCaptureDisplayId`/`setHasCompletedOnboarding`, same shape as the existing `setLocale`/`setTheme`.
- `app/app.tsx` — renders `<OnboardingFlow>` when `!settings.hasCompletedOnboarding`, or when Settings' "Set up permissions again" button sets a local `replayOnboarding` flag (never touches the persisted flag itself — only finishing does, and only if it wasn't already `true`).
- `features/settings/settings-page.tsx` (+ `.test.tsx`) — gains an audio-mode `<Select>`, a capture-display `<Select>` (populated from `capture:list-displays`, `""` sentinel for "primary display" since `<select>` values are always strings and `captureDisplayId` can be `null`), a permissions-status card (real status per kind, fetched on mount), and the "Set up permissions again" button.
- `features/shell/shell-page.tsx` — renders `<CapturePanel />` below the existing placeholder card.
- `test/fake-api.ts` / `test/render.tsx` — extended with `permissions`/`capture` fakes (never silently auto-grants on `request()` — returns whatever `state.permissionStatus` currently is, matching the real IPC contract's "always the re-read state" guarantee) and the three new `AppSettings` fields.

**Packaging**

- `electron-builder.yml` — `mac.extendInfo.NSMicrophoneUsageDescription`/`NSAudioCaptureUsageDescription`.
- `build/entitlements.mac.plist` — `com.apple.security.device.audio-input`.

**i18n** (`packages/i18n/messages/{en,es}.json`) — new `permissions.*`, `onboarding.*`, `capture.*` keys, plus `settings.audioMode*`/`captureDisplay*`/`permissionsSection*`/`redoOnboarding*` — every string this phase's UI shows goes through the message catalog, per ADR-0004; no literal English in component code.

### Evidence

- `bun run check-types` (root) — clean across all 10 type-checked workspace packages/apps.
- `bun run lint` (root, `oxlint --deny-warnings`) — 0 warnings, 0 errors, 232 files.
- `bunx oxfmt --check .` — clean, 363 files.
- `cd apps/desktop && bun run build` — `electron-vite build` succeeds: main 191.90 kB, preload 6.31 kB,
  renderer 0.73 kB HTML + 9.31 kB CSS + 708.79 kB JS.
- `cd apps/desktop && bun run test` (`vitest run`) — **171 tests, 22 files, all green.** New this phase:
  `permission-status.test.ts` (11), `permissions.test.ts` (11, `vi.mock("electron")`),
  `system-audio-strategy.test.ts` (5), `display-sources.test.ts` (4), `capture-state.test.ts` (8),
  `level-meter.test.ts` (9), `meter.test.tsx` (5), `capture-panel.test.tsx` (7),
  `onboarding-flow.test.tsx` (6), plus new cases inside `settings-store.test.ts`, `settings-page.test.tsx`,
  `app.test.tsx` for the three new settings fields and onboarding gating.
- `bun run verify` (root) — clean, exit 0.
- `cd apps/desktop && bun run test:e2e` (Phase 1 smoke test) — **1 passed**, against the built app with
  every new subsystem wired into `bootstrap()`.
- `cd apps/desktop && bun run test:e2e:overlay` (Phase 2's suite, regression) — **4 passed, 2 skipped** this
  run (steps 1a/1b/4a/4b passed for real, including window-activation — steps 2/3 still skip on the same
  capture-pipeline-sanity diagnostic Phase 2/3 documented; this run's window-activation preflight happening
  to pass rather than fail is the exact same non-deterministic-by-process-context variation Phase 2's own
  addendum already recorded, not a new regression).
- Real live-capture verification — see "Real verification attempted" above for the full, evidenced account
  (real mic capture with genuine RMS levels; real system-audio failure matching the documented entitlement
  requirement; a real signed binary's TCC dialog hanging in this environment, structurally identical to
  Phase 2's own finding).
- `git log` on this branch: no commit touches `cheating-daddy-cris/{src,test,tools}` — only
  `09-reimplementation-reference.md`'s §2 (the whole of it, per the task's own instruction) was opened, via
  `Read`, never copied. Electron's own docs, pinned to the exact `v44.1.1` tag via
  `raw.githubusercontent.com`, were the implementation reference for every capture-related detail.
  `kaipu-record-monorepo/apps/kaipu-record/src/main/permissions.ts` was read as the explicitly-approved
  ADR-0005 input, adapted (four-state enum, no camera kind) rather than copied.

### Not yet exercised

- **System/call audio capture actually succeeding end to end, in a real interactive session on this
  machine.** Everything short of that is verified (the documented mechanism is real and current; this
  app's implementation matches it exactly at every step tested; the packaging config that unlocks it on
  macOS is confirmed present in a real signed binary). The remaining gap is the same class the product
  owner already closed once for Phase 2 — a human running the packaged app from their own interactive
  session, clicking through the real, first-ever TCC microphone/system-audio prompts. **This is the
  natural next verification step for a human with this hardware**, not a code change.
- **Windows's `display-media-loopback` path** — implemented per Electron's own docs, unit-tested as pure
  decision logic, never run on real Windows hardware (recorded since Phase 0).
- **Linux system audio** — honestly `"unavailable"` by design; no Electron-documented path exists at this
  pin. Revisit only if Electron's own docs add one, per `system-audio-strategy.ts`'s own comment.
- **A calibrated level meter.** `computeMeterLevel`'s fixed gain (`×4`) is a "does this visibly move for
  real speech" heuristic, not a calibrated dB scale — reasonable for this phase's exit criterion, worth
  revisiting once Phase 5's VAD/level-metering-with-decay work exists and has its own benchmark fixtures.
- **`bun run test` under `turbo` (not direct `vitest run`) prints React "not wrapped in act()" console
  warnings for a handful of `CapturePanel`/`ShellPage`-mounting tests that turbo's own concurrency model
  exposes but a direct `bun run test`/`bunx vitest run` inside `apps/desktop` does not** (confirmed by
  running the exact same suite both ways, repeatedly). All 171 tests pass either way, and `bun run
verify`'s exit code is 0 either way — this is noise in stderr, not a failing assertion — but it is flagged
  here rather than silently ignored, since it was not fully root-caused. A future contributor chasing test
  suite polish, not correctness, could look at whether turbo's task runner sets an env var (e.g. a
  different `NODE_ENV`) that changes Vitest/React's own act-environment detection.

### Addendum: permissions audit (2026-09-04) — the third macOS permission, dev-mode TCC attribution, and what changed

**Trigger.** Product owner report, from `bun run dev:capture-visible` on macOS 26.5.1: Settings and
the replayed onboarding read **Granted** for both kinds, the manual screenshot works, yet "Start
capture" shows `System audio: Permission denied by system` — and asked whether there are really only
two permissions. The answer is: under Electron 44's default macOS backend, no; under the backend this
app now uses, yes. Decision recorded in `docs/adr/0011-macos-system-audio-under-screen-recording.md`.

**Two corrections to this entry's own record, first.**

- "The raw `node_modules/.bin/electron` binary carries no `Info.plist` at all" — wrong. The `.bin`
  shim was inspected, not the bundle it launches: `node_modules/.bun/electron@44.1.1/…/Electron.app/
Contents/Info.plist` **does** carry `NSAudioCaptureUsageDescription` (and `NSMicrophoneUsageDescription`).
  The missing-key hypothesis for the dev failure was therefore false; the failure has a different cause
  (below).
- The failure mode is a thrown `NotAllowedError: Permission denied by system`, not the "dead/silent
  stream, no error" Electron's docs describe — consistently, on this macOS/Chromium (152.0.7977.65).

**Findings, with the evidence behind each.**

1. **In `bun run dev`, the permissions are the terminal's.** Process ancestry of the running dev app:
   `Electron ← node (electron-vite) ← bun ← zsh ← login ← /Applications/cmux.app`. macOS attributes TCC
   to the responsible (parent) app, exactly as Electron's own `desktop-capturer.md` warns ("that parent
   program must contain the Info.plist key"). That is why "Electron" never appears in System Settings,
   why Microphone/Screen Recording read Granted (cmux has both), and why screenshots work. cmux's
   `Info.plist` has no `NSAudioCaptureUsageDescription`.
2. **There is a third permission behind the default backend, and Electron 44.1.1 cannot see it.**
   Since `v39.0.0-beta.4` the loopback behind the legacy constraint form is CoreAudio Tap, gated by
   macOS's _System Audio Recording_ TCC service — distinct from Screen Recording. `systemPreferences.getMediaAccessStatus`
   accepts only `microphone`/`camera`/`screen` (pinned `system-preferences.md`, verified), and there is
   no request API. Under cmux it cannot even prompt (no usage key on the responsible process), so it
   is refused silently while both checkable kinds read Granted — the exact discrepancy reported.
3. **The differential probe** (separate Electron process, this repo's pinned `44.1.1`, the app's exact
   constraint forms, same responsible process, same grants — throwaway, never committed, per this
   phase's own convention):

   | Run                                                                    | `getMediaAccessStatus` mic / screen | Result                                                                                                                            |
   | ---------------------------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
   | system audio, Electron default (CoreAudio Tap)                         | granted / granted                   | `NotAllowedError: Permission denied by system`                                                                                    |
   | microphone                                                             | granted / granted                   | live built-in mic track, real varying RMS                                                                                         |
   | system audio, `--disable-features=MacCatapLoopbackAudioForScreenShare` | granted / granted                   | live `System Audio` loopback track (48 kHz, 2 ch); RMS `0` in silence, `0.0012` with a system chime, **`0.20` with `say` speech** |

   Same identity, same grants, one flag: the Screen Recording grant covers ScreenCaptureKit audio and
   does not cover CoreAudio Tap.

4. **Renderer-side staleness** (fixed earlier the same day): `use-capture.ts` read permission status
   once on mount while `OnboardingFlow` sits on top of the same window, so a grant made there — or
   in System Settings — never reached the meter until Start was pressed. Cross-checked against
   Kaipu's shipped `use-permissions.ts`, which re-checks on the identical `window` `focus` signal.
5. **Two honesty gaps in the capture panel.** A refused acquisition left the meter reading "Off" plus
   an error line (the pre-check's "granted" overrode the real refusal), and a start in which _nothing_
   was acquired still flipped to "Stop capture" — no retry, and a claim to be running.

**What changed.**

- `src/main/capture/system-audio-strategy.ts` — `resolveDisabledChromiumFeatures(platform)` (macOS:
  `MacCatapLoopbackAudioForScreenShare`) and `mergeDisableFeaturesSwitch(existing, features)` (never
  clobbers an existing `--disable-features`), both pure and unit-tested; `src/main/index.ts` applies
  them at module load, before `app.whenReady()`. "System/call audio piggybacks on Screen Recording" is
  now true by construction, in dev and packaged alike — two permissions, one `permissions:check`.
- `src/renderer/src/features/capture/capture-state.ts` — `isPermissionRefusal` (spec'd `NotAllowedError`,
  matched by name across realms) and `describeAcquisitionError` (a `DOMException` is not `instanceof
Error` in every realm; the message is what the platform said, never `Name: message`).
- `use-capture.ts` — a refusal from the real attempt marks that channel `denied` (re-tested on the
  next Start, never remembered); if no wanted channel was acquired, the panel stays stopped with the
  errors visible — Start is the retry. Plus the refocus re-check from earlier in the day.
- `onboarding-flow.tsx` — re-checks the current step on refocus (the "Open System Settings" path has
  no in-app click to hang a re-check off); "Grant" is shown only while there is something to grant.
- Identity: `electron-builder.yml` `appId: com.invisibleassistant.desktop` / `productName: Invisible
Assistant` (+ `APP_ID`), replacing the template placeholders, and a real icon (`build/icon.{icns,ico,png}`,
  `resources/icon.png`, source in `build/icon-source.svg`) — so the packaged app is recognisable in
  System Settings' privacy lists. `bun run dev:capture-visible` wires the existing dev-only
  `OVERLAY_DISABLE_CONTENT_PROTECTION=1` gate for screenshots of the overlay itself.
- `e2e/capture.spec.ts` (`bun run test:e2e:capture`) — drives the **built** app: skips onboarding,
  Start capture, asserts both meters `active`, no per-channel error, no `denied`, the feature really
  off in `app.commandLine`, then Stop. Self-skips (honestly, with the reason) unless Microphone and
  Screen Recording both read `granted` for the responsible process — CI runners skip; this machine
  runs it.
- `apps/desktop/README.md` — the dev-mode attribution rule and the packaged-app identity.
- `src/main/thread/screenshot-store.test.ts` — a Phase 7 assertion was inverted on Windows
  (`not.toContain(sep === "/" ? "\\" : "/")` against a scheme that is forward-slash on every
  platform); caught by this PR's Windows CI leg, fixed to "never a backslash".
- `.github/workflows/ci-desktop.yml` — **matrix narrowed to macOS for now** (product-owner
  decision, same day): the repo is private, each PR push was paying ~29 billed minutes for
  Windows/Linux legs nobody can act on yet, and macOS is the one platform tested by hand. The
  other two legs are commented out, not deleted; the workflow header says when to restore them.
  Phase 0's "OS matrix from day one" stands as the intent; this is a cost pause, not a reversal.

**Evidence.**

- `cd apps/desktop && bun run test` — **274 tests, 38 files, all green** (14 new this audit: 7 for the
  Chromium-feature decision, 4 for the refusal/description helpers, 3 capture-panel cases — attempt
  marks Denied, total failure returns to Start, denial re-tested — plus the refocus and Grant cases).
- `cd apps/desktop && bun run test:e2e:capture` — **1 passed (1.9 s)**, in the real built app, from
  this environment: both channels captured, no error. This is the end-to-end system-audio success this
  entry's "Not yet exercised" asked a human for — obtained here because the responsible process (cmux)
  holds both grants and the backend is now the one those grants cover.
- `bun run check-types`, `oxlint --deny-warnings` (0/0), `oxfmt --check` — clean on every touched file.
- `bun run package:dev` → `dist/mac-arm64/Invisible Assistant.app`: `CFBundleIdentifier`
  `com.invisibleassistant.desktop`, `CFBundleDisplayName` `Invisible Assistant`, both usage keys present,
  `icon.icns` embedded, signed with the local Developer ID — read back from the built bundle.

**Still not exercised.** The packaged app's own first-run TCC prompts (Microphone, Screen Recording)
on a human interactive session — same wall as before, now easier to close because the entry is
labelled "Invisible Assistant" with its own icon. Windows/Linux, unchanged since Phase 0.

---

## Phase 5 — The core package

**Date:** 2026-09-03
**Status:** exit criteria demonstrated. **Phase 6 is unblocked.**

### The headline finding, first: the freshly-derived VAD thresholds

Per `docs/adr/0002-clean-room-policy.md` rule 4, this phase's one piece of genuinely new
engineering judgment — more important than any test count — is choosing fresh VAD threshold
numbers rather than carrying over the prior implementation's `VAD_MODES` values. The prior app's
`NORMAL` mode (D5) used RMS thresholds 0.02 → 0.01 and a silence-frame count 15 → 30; both "before"
and "after" numbers in that sentence are named explicitly in ADR-0002 as off-limits to copy. Every
number below was derived independently, from first principles, then validated against this
phase's own synthetic fixtures/benchmark — not from the old repository, which stayed unopened.

`packages/overlay-core/src/vad.ts`'s `DEFAULT_VAD_CONFIG`:

| Parameter                   | Value | Reasoning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frameDurationMs`           | 20    | A standard VAD analysis window (10/20/30ms are the conventional options): short enough to not average away voice-onset attack transients (~5-20ms), long enough to give a stable per-frame RMS estimate rather than one dominated by a single pitch period's noise. 50 evaluations/second is well above what a responsive state-machine transition needs.                                                                                                                                                                                                                                                                             |
| `onsetRmsThreshold`         | 0.016 | Reasoned in dBFS (-35.9 dBFS), not picked as a round decimal. A quiet room through a typical laptop/headset mic+preamp commonly has a noise floor around -50 to -45 dBFS RMS; conversational speech — including the quiet, hesitant, poorly-mic'd speech D5's own reasoning is actually about — commonly runs -40 to -18 dBFS RMS. -35.9 dBFS sits with >9dB headroom above a -45dBFS floor while still catching quiet speech, deliberately favouring sensitivity over rejection: a false accept costs a little wasted (future) transcription compute; a false reject silently drops words, which is exactly D5's documented failure. |
| `offsetRmsThreshold`        | 0.009 | -40.9 dBFS — a deliberate ~5dB hysteresis gap below onset, so a signal hovering near the boundary doesn't flicker the state machine on and off every frame. Not itself picked from a "correct" acoustic value; picked as a fixed offset below onset, a standard hysteresis-band technique.                                                                                                                                                                                                                                                                                                                                            |
| `onsetConfirmFrames`        | 2     | 40ms of sustained signal required before declaring speech started — rejects a single-frame transient click/pop. This is genuinely new: the prior VAD_MODES design (as far as its own decision record documents) had no onset debounce at all.                                                                                                                                                                                                                                                                                                                                                                                         |
| `silenceFramesToEndSegment` | 28    | 560ms. Conversational "thinking pause" duration is commonly documented in the 200-750ms range; a genuine turn-completion pause runs longer still. 560ms sits above typical hesitation pauses — so D5's actual complaint ("pauses to think... constant in interviews... gets cut off") survives — while staying well short of a full turn-taking pause. **This is explicitly the number needing the most real-speech validation of anything in this file** — see "Not yet exercised" below.                                                                                                                                            |
| `preRollMs`                 | 250   | Independently reasoned, not reused from the prior design's own "~300ms" figure (ADR-0002's "do not copy either the before or after numbers" instruction names the RMS/frame-count pair specifically, but the same discipline was deliberately applied here too, since the point is fresh derivation, not finding the narrowest technically-permitted loophole). Common pre-roll/lookback buffers in push-to-talk and VAD UIs run roughly 200-500ms, trading attack-completeness against added per-segment latency; 250ms sits at the responsive end of that range.                                                                    |
| `maxSegmentSeconds` (D22)   | 12    | **Carried, not derived** — D22's own documented default, a permitted input (see below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

None of the freshly-derived numbers equal the prior implementation's 0.02, 0.01, 15, or 30 — pinned
by an explicit unit test (`vad.test.ts`'s "VAD threshold configuration" block) so a future edit
can't silently drift back onto a forbidden value without a red test.

**Validated so far:** the _mechanics_ of the state machine — does pre-roll capture the right amount
of audio before onset, does the length-cut fire at the configured boundary, does silence correctly
end a segment — against synthetic sine-tone-burst fixtures with known ground truth, both in
`vad.test.ts` (exhaustive, exact-frame-offset assertions) and `bench/vad-bench.ts` (measured,
printed numbers with generous tolerances). **Not yet validated:** whether these specific RMS
cutoffs correctly segment a real human voice — pauses, accented speech, a quiet talker, a bad mic —
which is the actual concern D5's reasoning was about. No real speech corpus exists in this
environment to test against. This needs a real recording, which does not exist yet in this build
(Phase 7+ captures real audio; the exit criterion for _that_ work is a natural point to re-run this
phase's benchmark against something real and retune from there). This is the same "implement
soundly, attempt what real verification is possible, flag the rest honestly" discipline Phase 2's
capture-exclusion finding and Phase 4's system-audio finding already established, applied here to a
different kind of gap (no real-speech corpus available, rather than no reachable hardware/OS state).

### Scoping note: no transcription model exists yet

Per the task's own framing: Phase 11 (local Whisper) is blocked on the unresolved O1 binary-hosting
decision and Phase 8 (cloud reasoning) hasn't started. This package's VAD/echo/hallucination-filter
logic operates on **audio segmentation and text strings as inputs** — none of it calls a
transcription engine. `bench/run.ts` is therefore scoped to what this package actually contains:
VAD segmentation timing against synthetic fixtures, echo-detection accuracy against synthetic
transcript pairs, hallucination-filter accuracy against synthetic junk/real strings — not
`09-reimplementation-reference.md` §12's Whisper-throughput table, which needs a real model to
exist first. `bench/run.ts`'s own printed output says this explicitly ("NOT measured here...") so a
future reader of the benchmark's own output, not just this document, sees the scoping. **Phase 11
needs to build the actual transcription-latency benchmark once a real model exists** — this phase
does not attempt to fake or approximate that number.

### What was built

New workspace package: `packages/overlay-core` (`@invisible-assistant/overlay-core`). No `electron`
import anywhere, no `process.platform` read anywhere — both asserted by a real test
(`no-electron-dependency.test.ts`) that scans the actual `src/` tree and the real `package.json`,
not just claimed in a comment.

- `src/session-context.ts` (+ `.test.ts`) — the event union (`SpeechEvent`/`ScreenEvent`/
  `AskEvent`/`ChecklistEvent`) as a TypeScript discriminated union, matching `09` §4's shapes
  exactly (`{ t, kind, ... }`, `speaker: 'them'|'me'`), plus type guards and a minimal immutable
  `SessionContext` aggregate (`createSessionContext`/`appendSessionEvent`).
- `src/event-log.ts` (+ `.test.ts`) — `createEventLogWriter(filePath)`/`readEventLog(filePath)`,
  append-only JSONL, filesystem root always a caller-supplied `filePath` argument (never resolved
  internally — no `app.getPath`, checked by test). `parseEventLog` is the pure recovery logic:
  only the _final_ line, and only when the file doesn't end with a newline, is treated as possibly
  torn (an append-only writer can only ever leave its last write incomplete); a malformed line
  anywhere else throws, since that is deeper corruption, not an in-progress write. The required
  crash-mid-write test (`"a crash mid-write costs at most the last line"`) writes four real events
  to a real temp file, truncates it with `fs.promises.open(...).truncate()` at a byte offset that
  deliberately falls **mid-line, not on a line boundary**, then asserts every earlier event survives
  and the torn tail is reported via `discardedTrailingBytes`.
- `src/thread-view.ts` (+ `.test.ts`) — `projectThread(events, options?)`: merges adjacent
  same-speaker speech fragments (8s window, `09` §4's own documented default — used as-is),
  attaches a recent screenshot to the next `ask` (30s window, same status), sorts input
  defensively by `t` first. Merging tracks the last _speech_ row specifically (skips past
  intervening `screen`/`checklist` rows without losing the merge boundary) and never merges across
  an echo-status change, even for the same speaker within the window.
- `src/audio-math.ts` (+ `.test.ts`) — `computeRms`, the one RMS implementation `vad.ts` and
  `level-meter.ts` both import, derived from the textbook formula, never opened from any prior
  implementation.
- `src/vad.ts` (+ `.test.ts`, 17 tests) — see "The headline finding" above for the numbers.
  `vadStep` is a pure reducer (`VadState` in, one `VadFrame` in, next `VadState` + at most one
  completed `VadSegment` out) — the testable core, mirroring this codebase's established
  pure-function-plus-thin-wrapper style (`content-protection-gate.ts`/`overlay-window.ts`,
  `computeOverlayMove`/`moveBy`). `createVadChannel(channel, config)` is the thin stateful wrapper —
  one call per audio channel gives that channel fully independent state (closure-scoped, no shared
  module-level state — asserted directly by a dedicated "keeps two channels' state fully
  independent" test and a "reset() clears both the state machine mode AND the pre-roll ring" test
  that would catch a bug where `reset()` cleared only `mode`/`segment` but forgot the ring).
  Implements D22's length-based cut (quietest frame within the last second, `maxSegmentSeconds`
  configurable, default 12) with a dedicated test proving the cut correctly ignores a deliberately
  quieter dip _outside_ the trailing-1-second search window and correctly picks one _inside_ it —
  a test that would fail if the search window were implemented as "quietest frame in the whole
  segment" instead of "quietest frame in the last second." Also includes `chunkIntoFrames`, real
  production functionality (not just test scaffolding) any future real-audio caller needs to turn a
  continuous PCM stream into fixed-duration frames.
- `src/level-meter.ts` (+ `.test.ts`) — metering with decay, new to this phase (Phase 4's
  renderer-side meter reads a live `AnalyserNode` continuously and has no "stopped" concept at all).
  `pushLevelSample` records a real reading as ground truth; `readLevel(state, nowMs)` decays
  linearly to exactly 0 over a configurable `decayToZeroMs` (default 400ms — long enough not to
  flicker between Phase 4's own 100ms/10Hz polling interval, short enough to read as "stopped," not
  "frozen") purely from elapsed wall-clock time, with no timer or polling loop owned by this
  module. A dedicated test drives six successive `readLevel` queries with no new sample and asserts
  the sequence is monotonically non-increasing and reaches exactly 0 — "a stopped channel genuinely
  falls to zero, not just to some smaller frozen value."
- `src/echo-filter.ts` (+ `.test.ts`, 27 tests) — D23: Dice coefficient over word multisets
  (`2 * |intersection| / (|a| + |b|)`), similarity threshold 0.85, 15s trailing window (checked
  strictly backward in time — a system-channel turn that happens _after_ the mic turn never
  counts, however close), 5-word minimum floor on both sides of the comparison. `flagEcho` returns
  a new `SpeechEvent` with `echo: true` set (or the exact same reference, unchanged, when not an
  echo — never mutates); `excludeFlaggedEcho` is the small projection that keeps a flagged turn out
  of "what the model reads" while leaving it in the raw array untouched (N7). The Dice-vs-subset
  distinction D23 itself argues for is directly tested with real, hand-computed numbers, not just
  trusted: a genuine "repeat the question back" case (`"and how was your day"` against `"so tell me
about your day, how was your day at work today"`) scores 0.4444 (well below threshold, correctly
  not flagged), while a near-identical one-word-differing echo scores 0.875 (correctly flagged).
- `src/transcript-filter.ts` (+ `.test.ts`, 38 tests) — D25: drops on `no_speech_prob >= 0.6`
  (checked first, before any text-based rule), a whole-segment bracketed/parenthesised/asterisked
  tag (`[BLANK_AUDIO]`, `(music)`, `*sniff*` — the exact three documented examples from `09` §3's
  own table, each with a dedicated test — anchored so a sentence that merely _contains_ a
  parenthetical aside, e.g. `"He said (I think) that's fine"`, is never caught), and a short,
  self-authored, extendable junk-phrase list in the documented category ("Thank you for watching"
  — `09`'s own quoted example — plus a few self-authored siblings like "please subscribe," in the
  same observed-Whisper-hallucination category), case-insensitive with trailing punctuation
  stripped.
- `src/testing/` (new, mirrors `packages/domain`'s own `./testing` subpath convention) —
  `audio-fixtures.ts` (+ `.test.ts`): a real, from-scratch 16-bit-mono-PCM WAV encoder/decoder
  (round-trip tested) and `generateBurstFixture(...)`, which produces sine-tone bursts at known
  onset/offset millisecond offsets over an optional seeded-noise floor — the exact "synthetic WAV
  files you generate programmatically... with known onset/offset timestamps" the task names as
  sufficient for VAD mechanical correctness. `text-fixtures.ts` (+ `.test.ts`): six hand-authored
  echo transcript-pairs and ten hand-authored hallucination junk/real strings, each with an
  expected label — the one canonical source both the exhaustive unit tests
  (`echo-filter.test.ts`/`transcript-filter.test.ts`, via a shared `it.each` cross-check block) and
  `bench/echo-bench.ts`/`bench/hallucination-bench.ts` consume, so the unit-test suite and the
  benchmark can never silently drift apart on what counts as a correct answer.
- `bench/` — the benchmark tool (`bun run bench`, `bench/run.ts`'s entry point):
  `vad-bench.ts` (pre-roll capture accuracy, D22 length-cut boundary accuracy, silence-end timing
  and the segmentation-latency number that timing implies), `echo-bench.ts` (accuracy over
  `ECHO_FIXTURES`), `hallucination-bench.ts` (accuracy over `HALLUCINATION_FIXTURES`), `run.ts`
  (orchestrates all three, prints the configuration and every measured number, exits 1 if anything
  regresses). See "Evidence" below for a full real run's output.
- `package.json`/`tsconfig.json`/`vitest.config.ts`/`tsdown.config.ts`/`README.md` — modelled
  directly on `packages/tokens`'s shape (the closest existing leaf package with no `zod`
  dependency), adapted: `exports` map has one subpath per concern (`./event-log`, `./vad`, etc.,
  matching `packages/domain`'s own subpath-per-concern convention) plus `./testing`, no top-level
  `"."` export (nothing in this package needs one yet); `"license": "UNLICENSED"` set explicitly
  rather than inherited, since ADR-0002 is deliberately stricter than the template's other
  ISC/MIT-licensed packages and this package is unambiguously part of the overlay product.

No dependency on `zod`, `electron`, or any other workspace package — genuinely a standalone leaf,
confirmed by the standalone run below needing nothing else present.

### Evidence

All commands below were run for real, output pasted verbatim (trimmed only where noted).

1. **`bun run check-types` (root)** — clean across all 11 type-checked workspace packages/apps,
   including a real (non-cached) run of `@invisible-assistant/overlay-core:check-types`.
2. **`bun run lint` (root, `--deny-warnings`)** — `Found 0 warnings and 0 errors. ... on 260 files`.
3. **Standalone**: `cd packages/overlay-core && bun run test` run by itself —
   `Test Files  11 passed (11)` / `Tests  190 passed (190)`. No other package, no Electron process,
   nothing else running.
4. **`bun run test` (root)** — `Tasks: 7 successful, 7 total`, including
   `@invisible-assistant/overlay-core:test` — `Test Files 11 passed (11)` / `Tests 190 passed
(190)` — the exact same 190 as the standalone run, run as part of the monorepo this time.
5. **`bun run verify` (root)** — real exit code `0` (checked via `$?` after a non-piped run, not
   assumed from a piped `tail`): `Tasks: 11 successful, 11 total`, `Cached: 11 cached, 11 total`,
   `>>> FULL TURBO`.
6. **The benchmark tool, actually run** (`cd packages/overlay-core && bun run bench`), real output:

   ```
   Phase 5 benchmark — packages/overlay-core
   No transcription model exists in this build yet (Phase 8/11 not started) — this benchmarks audio segmentation (VAD) and text filtering (echo/hallucination) only.

   ======================================================================
   1. VAD threshold configuration (freshly derived, see docs/progress.md)
   ======================================================================
     frameDurationMs:            20
     onsetRmsThreshold:          0.016
     offsetRmsThreshold:         0.009
     onsetConfirmFrames:         2
     silenceFramesToEndSegment:  28
     preRollMs:                  250
     maxSegmentSeconds (D22):    12

   ======================================================================
   2. VAD segmentation — synthetic fixtures
   ======================================================================
     [PASS] pre-roll capture (target ~250ms before onset)
            burst starts at 2000ms; expected segment start ~1750ms; measured 1780ms (delta 30ms, tolerance ±60ms)
     [PASS] length-based cut (D22, configured maxSegmentSeconds=3s)
            emitted segment content duration 2460ms against a 3000ms target (must fall within the trailing 1000ms search window)
     [PASS] silence correctly ends a segment
            speech ends ~1500ms; measured segment content end 1500ms (delta 0ms, tolerance ±60ms). Segmentation (detection) latency = 560ms — the hangover window itself, i.e. the number "end of sentence -> segment closed" latency is made of, before any transcription model even sees the audio (09 §12: "the bottleneck is segmentation, not Whisper").

   ======================================================================
   3. Echo detection (D23) — synthetic transcript-pair fixtures
   ======================================================================
     [PASS] exact duplicate leaking through an open mic — expected=true actual=true similarity=1.000
     [PASS] near duplicate — one word differs, realistic cross-channel transcription noise — expected=true actual=true similarity=0.875
     [PASS] repeated question back — the case D23 exists to protect from a false positive — expected=false actual=false similarity=0.444
     [PASS] moderately different sentence, same topic — expected=false actual=false similarity=0.750
     [PASS] unrelated sentences — expected=false actual=false similarity=0.250
     [PASS] identical but under the 5-word floor — never flagged regardless of similarity — expected=false actual=false similarity=0.000
     accuracy: 100.0% (6 cases)

   ======================================================================
   4. Hallucination filtering (D25) — synthetic junk/real-string fixtures
   ======================================================================
     [PASS] documented bracketed tag — expectedKeep=false actualKeep=false reason=bracketed-tag
     [PASS] documented parenthetical tag — expectedKeep=false actualKeep=false reason=bracketed-tag
     [PASS] documented asterisk tag — expectedKeep=false actualKeep=false reason=bracketed-tag
     [PASS] documented junk phrase — expectedKeep=false actualKeep=false reason=junk-phrase
     [PASS] junk phrase, different case and punctuation — expectedKeep=false actualKeep=false reason=junk-phrase
     [PASS] high no_speech_prob overrides otherwise real-looking text — expectedKeep=false actualKeep=false reason=no-speech-prob
     [PASS] ordinary real sentence — expectedKeep=true actualKeep=true
     [PASS] real sentence with a parenthetical aside, not a bracketed tag — expectedKeep=true actualKeep=true
     [PASS] real sentence with low no_speech_prob — expectedKeep=true actualKeep=true
     [PASS] genuine short reply, not junk — expectedKeep=true actualKeep=true
     accuracy: 100.0% (10 cases)

   ======================================================================
   Summary
   ======================================================================
     VAD segmentation (silence-hangover) detection latency: 560ms
     VAD pre-roll capture window: 250ms
     Echo-detection accuracy on fixtures: 100.0%
     Hallucination-filter accuracy on fixtures: 100.0%
     NOT measured here (no transcription engine exists yet — Phase 11 blocked on O1, Phase 8 not started): Whisper throughput, end-of-sentence-to-answer latency, session digest latency (09 §12's own table). Re-run this scope's equivalent once a real model exists.

     Overall: ALL CHECKS PASSED
   ```

7. **`cd apps/desktop && bun run test:e2e` (Phase 1's smoke test)** — `1 passed`, against the
   built app, completely untouched by this phase: `git diff --stat HEAD -- apps/desktop` and
   `git status --short -- apps/desktop` both report nothing changed. The only files this phase
   touched outside the new package are `bun.lock` (12 insertions — the new workspace member being
   registered) and this document/the execution plan.

### Judgment calls made this phase

- **Package name and location: `packages/overlay-core`.** Not `packages/domain` (that backs the
  unrelated Hono/Todo pattern per ADR-0003, and its `zod`-based schema-validation shape doesn't fit
  a package the design guidance explicitly calls "a standalone leaf"). Considered
  `packages/overlay-domain` and `packages/session-core`; settled on `overlay-core` as the name that
  reads as "the pure logic behind the overlay product" without implying a narrower scope (e.g.
  `session-core` undersells that VAD/level-metering are audio-signal concerns, not session-state
  concerns) or a wider one (`overlay-domain` reads as if it might one day include Electron-facing
  code, which it structurally never will).
- **`exports` map: one subpath per concern, no top-level `"."` export.** Matches `packages/domain`'s
  own convention (`./constants`, `./schemas`, etc., no bare `.`) rather than `packages/tokens`'s
  single `"."` export — this package has eight genuinely independent concerns a consumer will want
  to import selectively (Phase 6+ will not want VAD's dependency surface just to use
  `session-context`'s types), so the multi-subpath shape is the better fit of the two established
  local precedents.
- **No `zod` dependency.** `event-log.ts`'s `isValidSessionEvent` is a hand-rolled runtime type
  guard instead. The design guidance explicitly named this ("no zod-from-domain relationship
  needed, this is a standalone leaf") — kept the package's only runtime dependency surface to Node
  built-ins (`node:fs/promises`, `node:path`), nothing else, which is also part of why "no Electron
  present" is trivially true: there's nothing in the dependency graph that could pull it in.
- **Thread-projection windows: 8s (speech merge) and 30s (screenshot attach) — both taken as `09`
  §4 documents them, not re-derived.** The task's own framing is explicit these are "documented
  product behaviour, not upstream-copied numbers" (unlike VAD's thresholds, which the same section
  explicitly _does_ ask to be re-derived) — no reason found to differ from the documented defaults,
  and both are exposed as `ThreadProjectionOptions` overrides so a future phase can tune them from
  real usage without a code change.
- **`vad.ts`'s `chunkIntoFrames` is exported as real production API, not kept as test-only
  scaffolding.** Any real future caller (Phase 7's live capture) needs to turn a continuous
  microphone/system-audio PCM stream into fixed-duration frames before it can call `pushFrame` at
  all — this is a genuine missing piece of the segmentation pipeline, not incidental to testing.
- **`echo-filter.ts`'s `flagEcho`/`excludeFlaggedEcho` operate on `SpeechEvent` directly, not a
  generic `<T extends {echo?: true}>`.** The generic version was tried first (to avoid
  `echo-filter.ts` depending on `session-context.ts`'s concrete type) and hit a real TypeScript
  weak-type-detection error (TS2559: passing an object literal with no properties in common with an
  all-optional-fields constraint) — a genuine language limitation, not a design mistake to route
  around cleverly. Since `echo-filter.ts` already imports `Speaker` from `session-context.ts` for
  `EchoCandidateTurn`, importing `SpeechEvent` too adds no new dependency direction, and the
  concrete type is more honest about what this module is actually for.
- **Audio fixtures are generated in-memory at test/bench run time, never committed as binary `.wav`
  files.** The task's own wording ("synthetic WAV files you generate programmatically") reads
  naturally either way; generating them fresh each run keeps the repository free of binary blobs,
  keeps the fixtures fully reviewable as code, and is exactly as reproducible (a seeded PRNG makes
  the noise-floor fixtures deterministic across runs, verified by a dedicated "is fully
  deterministic for the same seed" test).
- **Shared fixtures (`testing/text-fixtures.ts`) consumed by both the exhaustive unit tests and the
  benchmark, via a cross-check `it.each` block appended to each of `echo-filter.test.ts`/
  `transcript-filter.test.ts`**, rather than either duplicating the same examples by hand in two
  places or making the bench itself the sole place they're asserted against. This means the unit
  suite and the benchmark can never silently drift apart on what the "correct" answer for a given
  fixture is — a change to `ECHO_FIXTURES` that breaks an assumption shows up as a failing unit
  test, not just a bench number nobody is watching.
- **`bench/`'s own tolerances are generous (multiple frames, not single-sample-exact) and its
  numbers are printed, not just pass/failed silently.** A benchmark's job here is to produce real
  measured numbers a human can read and judge, not to be a second, stricter copy of the exhaustive
  unit tests (`vad.test.ts` already pins exact frame offsets) — `bench/run.ts` does still exit 1 on
  a genuine regression (so it is not purely decorative), but its role is measurement and reporting
  first.
- **Branch**: this worktree's isolation branch (`worktree-agent-aaa5248028a0178f5`) was created from
  `main`'s tip (`9fe62f0`), not from `phase-4-permissions-capture` — the same
  worktree/branch-name conflict Phases 3 and 4 both hit, since `phase-4-permissions-capture` and
  `phase-5-core-package` were already checked out (at the same commit, `a836c0a`) in the sibling
  main checkout. A new local branch, `phase-5-work`, was created at that exact commit
  (`git checkout -b phase-5-work a836c0a`) — content-wise indistinguishable from continuing
  directly on `phase-5-core-package`, following the exact precedent Phase 3's own entry already
  recorded for this same situation.

### Not yet exercised

- **Real-speech VAD validation — the single most important open item from this phase.** Every
  number in `DEFAULT_VAD_CONFIG` is reasoned from first principles and validated mechanically
  against synthetic sine-tone fixtures; none of it has been run against an actual human voice with
  pauses, accent, or a quiet/bad microphone — the concern D5's own reasoning was actually about.
  This environment has no real speech corpus to test against. **Phase 7+ will produce real captured
  audio** (Phase 4 already demonstrated real microphone capture with genuine varying RMS levels);
  the natural next step once that exists is to re-run `bench/vad-bench.ts`'s equivalent against a
  real recording and retune `onsetRmsThreshold`/`offsetRmsThreshold`/`silenceFramesToEndSegment`
  from what that shows, not to treat this phase's numbers as final.
- **The Whisper-throughput / end-to-end latency benchmark `09` §12 actually specifies.** Explicitly
  out of scope here (see "Scoping note" above) — Phase 11 needs to build it once a real
  transcription engine exists to measure.
- **Windows/Linux** — nothing in this package reads `process.platform` at all (asserted by test),
  so there is no platform-specific code path to leave unverified here, unlike every prior phase.
  This is the first phase where the "no hardware in this environment" constraint genuinely does not
  apply.
- **This package consumed by `apps/desktop`.** Not part of this phase's deliverables — Phase 6+
  wires it in (the profile/payload work, and eventually the live session thread). `apps/desktop` was
  deliberately not touched at all this phase (confirmed by `git status`/`git diff --stat`).

### Clean-room confirmation

`cheating-daddy-cris/{src,test,tools}` were never opened at any point in this phase — not read,
listed, grepped, or searched, including git history. The only files opened from
`cheating-daddy-cris` were `documentation/09-reimplementation-reference.md` (its "## 3. Transcription
quality layer," "## 4. Conversation bubbles and event model," and "## 12. Performance budgets"
sections specifically) and `documentation/03-decisions.md` (D5, D22, D23, D25 specifically), both
via `Read`, never copied verbatim — every module above is freshly authored TypeScript, and every
docstring paraphrases rather than quotes except where `09`'s own table is itself quoting a
documented example (`[BLANK_AUDIO]`, `(music)`, `*sniff*`, "Thank you for watching" — text
explicitly named in "## Decision inheritance" as permitted, not upstream expression).

**What was carried from `03-decisions.md`'s prose, verbatim as documented parameters (permitted
input, per ADR-0002 rule 2 and the task's own explicit scoping):**

- D22 — `maxSegmentSeconds` default of 12, and the "cut at the quietest frame within the last
  second" rule.
- D23 — Dice-coefficient similarity measure, 0.85 threshold, 15s window, 5-word minimum floor.
- D25 — `no_speech_prob >= 0.6` threshold, and the _category_ of junk patterns (bracketed
  non-speech tags; common hallucinated phrases), with `09`'s own four quoted examples used
  directly and a few additional self-authored phrases in the same documented category.

**What was derived fresh, specifically because ADR-0002 rule 4 requires it (never taken from the
old app, "before" or "after"):** `frameDurationMs` (20ms), `onsetRmsThreshold` (0.016),
`offsetRmsThreshold` (0.009), `onsetConfirmFrames` (2), `silenceFramesToEndSegment` (28), and
`preRollMs` (250) — see "The headline finding" above for the full first-principles reasoning behind
each. This is exactly where the clean-room boundary was drawn for this phase: the _parameters of
D22/D23/D25_ are this project's own decision record and a legitimate input; the _VAD_MODES
numbers_ are the one piece of upstream expression named in ADR-0002, and nothing in this phase's
`vad.ts` touches them.

---

## Phase 6 — Profiles and the payload contract

**Date:** 2026-09-03
**Status:** exit criteria demonstrated. **Phase 7 is unblocked.**

### What was built

**`packages/overlay-core`** (extends the pure package Phase 5 opened):

- `src/frontmatter.ts` (+ `.test.ts`) — a hand-written frontmatter parser/serializer, no YAML
  dependency (`09` §5's own explicit requirement). Recognises exactly three managed keys
  (`name`, `confidential`, `model`); every other `key: value` line, blank line, or comment inside
  the `---`/`---` block is preserved verbatim as an "unknown line," reordered to a canonical layout
  (managed keys first, then unknown lines) but never dropped. See "Judgment calls" for the exact
  grammar and why layout, not byte-identical line order, is what's preserved.
- `src/checklist.ts` (+ `.test.ts`) — `checklist.md`'s shape: plain markdown bullets, one item per
  line (`- text`, a GitHub-style `- [ ]`/`- [x]` checkbox marker accepted on read and stripped —
  v1 has no ticked state to preserve, D16). Ids are deterministic and content-derived (first 10 hex
  characters of a SHA-256 digest of the normalised text, with `-2`/`-3`... suffixes for duplicate
  text within one file) rather than stored state — see "Judgment calls" for why.
- `src/atomic-file.ts` (+ `.test.ts`) — `computeRevision`/`readRevisioned`/`writeAtomicRevisioned`:
  the revisioned write-then-rename primitive every profile document write goes through. Revision
  fingerprint = SHA-256 content hash, truncated to 16 hex characters — see "The revision-fingerprint
  mechanism" below for the full reasoning. `writeAtomicRevisioned(path, content, expectedRevision)`
  throws `RevisionMismatchError` (carrying the file's current content/revision) on a mismatch,
  `expectedRevision: null` meaning "must not already exist." A dedicated test reproduces the exact
  "crash between the temp write and the rename" scenario (a real orphaned `.tmp-*` sibling, never
  renamed) and asserts the original file is untouched — this phase's own version of the crash-
  mid-write discipline `event-log.test.ts` established in Phase 5.
- `src/base-instructions.ts` (+ `.test.ts`) — `BASE_INSTRUCTIONS`, authored fresh from `09` §5's own
  one-sentence description (there was no prior text to carry over even in spirit — see "The
  BASE_INSTRUCTIONS content" below for the full text and the reasoning behind its wording).
- `src/profile.ts` (+ `.test.ts`) — the profile-folder API: `readProfileDocument`/
  `writeProfileDocument` (`profile.md`), `readChecklist`/`writeChecklist`, `readHistory`/
  `writeHistory` (`history.md` — Phase 9 builds the actual digest-append/trim logic on top of this
  read/write primitive), `listNotes`/`readNote`/`writeNote`/`deleteNote` (`context/*.md`),
  `createProfile` (builds the whole folder in a temp sibling, then a single `rename()` into place —
  D30's own words, "construct a complete temporary folder before its single rename into place"),
  `deleteProfile` (throws unless called with `confirmed: true`), `listProfiles`/`profileExists`.
  **Slug immutability (D30):** `deriveProfileSlug` runs once, at `createProfile` time; every other
  function takes `slug` as an opaque parameter and never re-derives or changes it —
  `writeProfileDocument` can change `name` freely without touching the folder, pinned by a dedicated
  test ("renaming a profile ... never touches the slug or folder path"). Also dedicated tests:
  create rejects an empty/colliding slug rather than disambiguating one (D30); a leftover
  `.tmp-create-*` from a simulated interrupted create is invisible to `listProfiles`; a hand-written
  profile folder (built with plain `fs` calls, bypassing `createProfile` entirely) reads back
  identically through the same API the editor uses, and an app-driven edit through that same API is
  then visible on disk unchanged in every other field — the literal "editing a profile by hand on
  disk and in the editor converge" exit criterion, exercised as a unit test per the task's own
  framing of what counts as sufficient evidence for this specific check.
- `src/bootstrap.ts` (+ `.test.ts`) — `bootstrapDefaultProfiles(profilesRoot)`, idempotent, seeding
  exactly `interview` and `meeting` (D7 / `09` §5's own named slugs) via `createProfile`. A dedicated
  test asserts a second call creates nothing more, and that a profile already customised by the user
  survives a repeated bootstrap call untouched.
- `src/payload.ts` (+ `.test.ts`) — `assembleStablePrefix`/`assembleVolatileSuffix`/`assemblePayload`.
  **This phase's single most load-bearing test** (N8, non-negotiable) lives in `payload.test.ts`'s
  "N8 pinning test" `describe` block: the same stable input assembled twice with two genuinely
  different volatile inputs (different transcripts, different timestamps baked into an image ref,
  different questions — including one pair generated from two real, different `Date.now()` calls 5ms
  apart) produces a byte-identical `stablePrefix` both times, and a companion test proves the pin is
  real by running the identical "assemble twice, compare" methodology against a small,
  deliberately-broken local stand-in that folds the volatile transcript into its own output — that
  broken version's two outputs are asserted **not** equal, which is what makes the real pin
  trustworthy rather than vacuous. The volatile suffix (transcript → image → question) accepts these
  as plain typed parameters (`PayloadVolatileInput`) with no live producer required, per the task's
  own explicit scope note — Phase 7/8 supply real values, this phase only needs the assembler itself
  to be correct and demonstrably stable.
- `package.json`/`tsdown.config.ts` — seven new exported subpaths (`./frontmatter`, `./checklist`,
  `./atomic-file`, `./base-instructions`, `./profile`, `./bootstrap`, `./payload`), matching the
  existing one-subpath-per-concern convention. Still zero runtime dependencies beyond Node builtins
  (`node:fs/promises`, `node:path`, `node:crypto`) — no `zod`, no YAML library, no `electron`.

**`apps/desktop`** (the UI and Electron-specific wiring):

- `src/shared/types/profiles.ts` (new) — the IPC-facing DTOs, deliberately distinct from the pure
  package's own types (a small transport boundary, matching every other `DesktopApi` surface in this
  app). `ProfileOperationResult<T>` is the key shape: every mutating call returns
  `{ok:true, value:T} | {ok:false, error, current?:T}` instead of throwing on a revision conflict, so
  `current` (the on-disk value) reaches the renderer with full type safety rather than depending on
  Electron's IPC error-serialization fidelity for custom `Error` subclass properties (see "Judgment
  calls" for why this was chosen over letting `RevisionMismatchError` cross the boundary as a thrown
  error). The checklist is transported as one bullet-line string (`ProfileChecklistDto.text`), not a
  structured item array — see "Judgment calls."
- `src/shared/types/ipc.ts` / `electron-api.ts` / `index.ts` — nine new `profiles:*` channels and the
  `DesktopApi.profiles` surface (`list`/`get`/`create`/`updateDocument`/`updateChecklist`/
  `updateNote`/`deleteNote`/`delete`/`isLocked`).
- `src/main/ipc/profiles.ipc.ts` (new, + `.test.ts`) — `registerProfilesIpc({ profilesRoot,
isSessionActive })`. Every handler validates its input (`isValidProfileSlug`/`isValidNoteFilename` —
  the exact same regexes `profile.ts` itself enforces, checked a second, independent time before any
  filesystem call) before touching `@invisible-assistant/overlay-core/profile` at all — ids only,
  never raw paths, matching every prior phase's validate-before-touching-Electron convention.
  `RevisionMismatchError` is caught here and converted into the `revision-conflict` result shape
  (never left to cross the IPC boundary as a thrown error). `isSessionActive` is the named Phase 8/9
  seam — see "Where the 'lock the editor' seam lives" below. `profiles.ipc.test.ts` mocks
  `ipcMain.handle` (the same pattern `permissions.test.ts`/`global-shortcuts.test.ts` already
  established for a file that has to call live Electron APIs) and exercises: path-traversal-shaped
  slugs/filenames rejected before any disk access; a full create → list → get → update-document →
  update-checklist → update-note → delete-note → delete round trip through the actually-registered
  handlers; a revision conflict returning `current` rather than throwing, with the stale write
  proven never to have applied; `create` returning a `collision` result (not a thrown error) for an
  already-taken slug; `delete`/`delete-note` refusing without `confirmed: true`; and the lock seam
  itself — every mutating call rejected with a `locked` result while `isSessionActive()` reports
  `true`, while `list`/`get` are proven to stay unaffected.
- `src/main/index.ts` (`bootstrap()`) — now `async`; awaits `bootstrapDefaultProfiles(join(userData,
"profiles"))` before registering `registerProfilesIpc({ profilesRoot, isSessionActive: () => false
})`. The two call sites that invoke `bootstrap()` (`app.whenReady()` and the macOS `activate`
  re-launch path) both now `void` it, since neither needs to block on its completion.
- `src/preload/index.ts` — bridges the nine new channels; no logic, matching this file's existing
  "thin `invoke` wrapper only" convention.
- `src/renderer/src/features/profiles/` (new directory) — the editor:
  - `use-autosave-region.ts` (+ `.test.ts`, 9 tests) — the generic autosave primitive every region
    (the whole `profile.md` document, the checklist, each note) is built from. See "How autosave-
    per-region serialises against the single-document constraint" below for the full mechanism.
  - `save-status.tsx` — "Saving… / Saved HH:MM / Save failed," one shared presentational component.
  - `confirm-dialog.tsx` — an in-app, testable confirmation step (never a bare button, D30) used by
    both profile deletion and note deletion.
  - `use-profiles.ts` — the profile list (`list`/`create`/`refresh`), used by the top-level page.
  - `note-editor.tsx` — one note's own autosave region, its own conflict banner, its own guarded
    delete.
  - `profile-editor.tsx` — `ProfileEditor` (loads the snapshot for a slug) hands off to
    `ProfileEditorForm` (`key={slug}`-remounted, so every autosave region starts fresh whenever the
    selected profile changes) — name/model/confidential/instructions on one shared autosave region,
    the checklist as a plain multi-line textarea on its own region, notes each with their own
    `<NoteEditor>`, guarded profile deletion.
  - `profiles-page.tsx` — the list, a "New profile" form, and the selected profile's editor, all
    visible **at once, side by side** — not a modal over the list (D30's own rejected alternative:
    "a modal editor over a profile list... hides the other profiles while you work").
  - `profiles.module.css` — new CSS module, reusing the existing design-token variables
    (`--border`/`--muted-foreground`/`--destructive`/etc.) every other feature already draws from.
  - `profiles-page.test.tsx` (7 tests) — the end-to-end renderer evidence: empty state → create;
    selecting a seeded profile shows real values; editing the name field autosaves as **one**
    document write (`state.updateDocumentCalls === 1`, pinning D30's "not four independent ones
    racing each other"); a revision conflict (simulated by mutating the fake API's store directly,
    as if another window/hand-edit changed the file) surfaces the on-disk value and "Reload from
    disk" adopts it without ever silently discarding the local draft first; delete-with-confirm,
    including the Cancel path leaving the profile untouched; add-note/delete-note, each behind its
    own control.
  - `src/renderer/src/test/fake-api.ts` — extended with a `profiles` fake surface (an in-memory
    store, `deriveProfileSlug` imported from the real pure package for realistic slugs, a
    `updateDocumentCalls` counter, and direct `state.profiles[slug]` mutation as the test-side way to
    simulate a concurrent external edit for conflict tests) and `src/renderer/src/app/app.tsx` — a
    third tab, "Profiles," alongside Overlay/Settings.
- `packages/i18n/messages/{en,es}.json` — a new `profiles.*` namespace (every string this UI shows)
  plus `nav.profiles`, both locales, per ADR-0004 — no literal English in any component.

### The revision-fingerprint mechanism, and why

**A SHA-256 content hash, truncated to 16 hex characters** (`atomic-file.ts`'s `computeRevision`) —
not mtime+size, the other option the task named as reasonable. Reasoning, in full:

- The actual question this mechanism exists to answer is "is the file I last read still the file
  that's there now?" — a content hash answers that directly, with no filesystem-metadata semantics
  (mtime granularity, clock skew, timezone/DST edge cases) to reason about at all.
- mtime resolution is coarse on some filesystems (often whole-second). A read immediately followed
  by a write within that same window — autosave firing quickly, or a test — could see an _unchanged_
  mtime+size pair on content that genuinely changed underneath it, or the reverse: a spurious
  mismatch from a clock/filesystem quirk on content that never actually changed. Either failure mode
  is exactly the kind of bug this mechanism exists to prevent, not merely a style preference.
- Profile documents are small (markdown, realistically well under a few dozen KB) — hashing the full
  content on every read/write is negligible cost, so there is no real efficiency argument left for
  the cheaper metadata-based check.

The one race this does **not** close, by design: a concurrent writer can still change the file in
the window between `writeAtomicRevisioned`'s own revision check and its rename. D30 is explicit that
this is "optimistic concurrency, not file watching or bidirectional sync" — accepted, not
overlooked; a single local desktop user's own app and their own text editor are the only expected
writers.

### The frontmatter parser's exact grammar and limits

Documented in full in `frontmatter.ts`'s own doc comment; summarised here since the task asks for it
explicitly:

- A frontmatter block exists only when the file's first line is exactly `---`; the next line that is
  exactly `---` closes it. No closing fence found → the whole file is treated as plain body, never
  throws (a plain-text or malformed `profile.md` cannot crash the app).
- Inside the block, each line is either a managed line (`name:`/`model:` — any string, including
  empty; `confidential:` — only when the value case-insensitively parses as `true`/`false`) or an
  _unknown_ line, preserved byte-for-byte: a differently-cased key, an unrecognised key, a
  `confidential:` line with a non-boolean value (e.g. hand-written `confidential: yes` — preserved
  verbatim rather than silently discarded or coerced), a blank line, a comment.
- `\r\n` is tolerated on read (a trailing `\r` is stripped before matching); every write always uses
  `\n`, matching every other writer in this codebase.
- **The one real judgment call:** on serialize, managed keys are written first (in the fixed order
  `name`, `confidential`, `model`), then unknown lines, in their own original relative order — this
  _canonicalises_ layout rather than preserving the exact interleaved position a person may have
  hand-written a key in. A completely untouched read-then-immediate-write is therefore not
  guaranteed byte-identical if the original hand-written order interleaved managed and unmanaged
  keys unusually — but every value, managed or not, is guaranteed to survive. Nothing in this phase's
  exit criteria depends on byte-identical line order, only on no value being lost across a
  read-then-write, which is what the round-trip tests in `frontmatter.test.ts` actually assert.

### The `BASE_INSTRUCTIONS` content, and the reasoning behind its wording

The full text lives in `base-instructions.ts`; reproduced here since the task asks for it explicitly:

> You are a memory assistant for a live conversation — a meeting or an interview — not a
> teleprompter. You do not feed the user lines to read aloud, and you never speak on your own. You
> listen quietly in the background, accumulate what you hear and see, and answer only when the user
> explicitly asks you something.
>
> When you are asked, ground your answer in what you actually have: this profile's notes and context
> files, the checklist below, and the transcript of this conversation so far. Prefer what was
> actually said or written over anything you might otherwise assume.
>
> If the answer to a question is not in the notes, the checklist, or the transcript, say so plainly
> — for example, "that's not in your notes" — rather than inventing a name, a number, a date, or a
> decision nobody actually gave you. A confident-sounding guess is worse than an honest "I don't have
> that."
>
> You may connect and summarize what is genuinely present — noticing, for instance, that a note
> already answers a question someone in the conversation just asked — but never present a guess or
> an inference as something you were told. Keep answers short and direct: they are read in the
> middle of a live conversation, not afterwards.

Authored fresh from `09` §5's own one-sentence description — there was no prior text to carry over
even in spirit, per the task's own explicit framing (finding H6: this content _replaced_ the old
app's hardcoded teleprompter prompt; `cheating-daddy-cris`'s actual prompt string was never opened).
Four things the wording is doing deliberately: (1) opens by naming what it is _not_ (a teleprompter)
before what it is, directly answering N3/D1's reactive-not-proactive framing in the same voice the
model will actually read; (2) names its three grounding sources explicitly (notes, checklist,
transcript) so "ground your answer" isn't left abstract, and so a future contributor can see exactly
which of `payload.ts`'s three stable-prefix sections this sentence is pointing at; (3) gives the
refusal-to-invent instruction a concrete example phrase ("that's not in your notes") rather than
leaving "say so" to the model's own judgment of what that should sound like; (4) explicitly permits
_connecting_ existing material (so the assistant isn't forced into total passivity even when it does
have grounding) while drawing the line precisely at presenting an inference as a fact — the
distinction D30/`09` §5's own reasoning is actually about.

### How autosave-per-region serialises against the single-document constraint

D30's own warning: "the visible name, model, confidential flag and instructions are separately
editable, but all live in `profile.md`; their writes must be serialized as one document or an old
debounce can erase a newer field." The mechanism (`use-autosave-region.ts`):

- `ProfileEditorForm` holds **one** `useAutosaveRegion<ProfileDocumentDto>` for all four visible
  document fields. Every field's `onChange` calls the _same_ region's `update(patch)` with just that
  field's change; `update()` merges the patch into one shared `draft` object and (re)starts one
  shared debounce timer.
- Because there is exactly one timer and one `draft`, editing the name and then the model within the
  debounce window collapses into **one** `save(draft)` call carrying both edits — never two calls
  racing to write the same file, and never a scenario where an in-flight write for one field could
  be overwritten by a stale value for a different field. A dedicated test ("collapses several rapid
  updates into exactly one save") proves this directly, and `profiles-page.test.tsx`'s renderer-level
  test independently confirms it end to end (`state.updateDocumentCalls === 1` after one edit).
- The checklist and each note get their _own_, separate `useAutosaveRegion` instances — independent
  saves, independent "Saving…/Saved/Save failed" state, matching D30's "each region... carries its
  own" language exactly.
- **Manual edits do not lose to autosave (D30):** on a `revision-conflict` result, the region
  _freezes_ — `update()` becomes a no-op and no further save is attempted — until
  `reloadFromDisk()` is called. This was a deliberate design choice over "retry with the same stale
  revision" (which would just conflict again, forever) or "silently adopt the disk value" (exactly
  what D30 forbids): freezing is what makes "silently overwriting an external edit" structurally
  impossible rather than merely unlikely, and the editor's conflict banner offers exactly D30's own
  two named options — reload (adopt the disk value, shown live in `profiles-page.test.tsx`'s
  conflict test) or copy (a "Copy my draft" button that puts the local draft's text on the
  clipboard, so the user can paste it somewhere safe before reloading).

### Where the "lock the editor during a live session" seam lives (for Phase 8/9)

Per the task's own scope note: there is no session concept in this build, so nothing here invents a
fake "session running" state. The seam is `registerProfilesIpc`'s `isSessionActive: () => boolean`
parameter (`src/main/ipc/profiles.ipc.ts`) — every mutating handler (`create`, `update-document`,
`update-checklist`, `update-note`, `delete-note`, `delete`) checks it first and returns the `locked`
result shape unchanged if it reports `true`; `list`/`get` are deliberately never gated (reads should
stay available even "read-only"). `bootstrap()` (`src/main/index.ts`) currently wires this to
`() => false` — a single line. **Phase 8/9: whichever phase starts a real live session should
replace that one line with a real check (e.g. reading whether a session is currently open) — nothing
in `profiles.ipc.ts` itself, or in the renderer, needs to change.** This deliberately puts the
authority in the main process, not the renderer (D30: "The main process enforces the live-session
lock too; a disabled renderer is not an authority boundary") — the renderer never independently
decides whether editing is allowed; it only ever finds out by a mutating call coming back `locked`
(`profiles.ipc.test.ts`'s own dedicated test block proves exactly this: every mutating call rejected
while `isSessionActive()` reports `true`, reads unaffected).

### Evidence

All commands below were run for real, output pasted verbatim (trimmed only where noted).

1. **`bun run check-types` (root)** — clean, `11 successful, 11 total` (`@invisible-assistant/overlay-core`
   and `desktop` both real, non-cached runs).
2. **`bun run lint` (root, `--deny-warnings`)** — `Found 0 warnings and 0 errors` on 286 files.
3. **Standalone**: `cd packages/overlay-core && bun run test` alone — `Test Files 18 passed (18)` /
   `Tests 297 passed (297)` (107 new tests since Phase 5's own count of 190). Nothing else running.
4. **`cd apps/desktop && bun run build`** — `electron-vite build` succeeds: main 222.98 kB, preload
   8.22 kB, renderer 0.73 kB HTML + 14.10 kB CSS + 738.51 kB JS.
5. **`bun run test` (root)** — `Tasks: 7 successful, 7 total`; `desktop:test` — `Test Files 25 passed
(25)` / `Tests 199 passed (199)` (28 new since Phase 4's own count of 171: 9 for
   `use-autosave-region.ts`, 12 for `profiles.ipc.ts`, 7 for `profiles-page.tsx`).
6. **`bun run verify` (root)** — real exit code `0` (checked via `$?`, not assumed from piped
   output): `Tasks: 7 successful, 7 total`.
7. **The N8 stable-prefix pinning test, in isolation**
   (`cd packages/overlay-core && bunx vitest run src/payload.test.ts --reporter=verbose`) — all 11
   tests pass, five of them under the `"N8 pinning test — the stable prefix never depends on the
clock or the conversation"` describe block specifically: the byte-identical-prefix-across-two-
   different-volatile-calls pin; a check that the prefix contains none of the volatile call's own
   content; the same pin re-run against content derived from two real, 5ms-apart `Date.now()` calls;
   and the negative control (the deliberately-broken local stand-in) proving the pin's own two
   outputs correctly differ, i.e. the methodology can catch a real leak.
8. **`cd apps/desktop && bun run test:e2e`** (Phase 1's smoke test) — `1 passed`, against the real
   built app with `registerProfilesIpc`/the new "Profiles" tab wired into `bootstrap()`/`app.tsx`.
9. **The manual-convergence check** — `profile.test.ts`'s `"hand-edit / app-edit convergence (Phase 6
exit criterion)"` block: a profile folder built entirely with plain `fs` calls (no `createProfile`
   involved) is read back through `readProfileDocument`/`readChecklist` — the same functions the
   editor's IPC layer calls — and every field matches what was hand-written; the same profile is then
   edited through `writeProfileDocument` (as the editor would), and the disk file reflects exactly
   that one change with every untouched field intact. `profiles.ipc.test.ts`'s full round trip
   (create → list → get → update-document → update-checklist → update-note → delete-note → delete,
   through the actually-registered IPC handlers) is corroborating evidence at the next layer up.

Also run, for regression purposes (not new evidence for this phase specifically, since this phase
never touched the overlay window or click-through):
`cd apps/desktop && bun run test:e2e:overlay` — **4 passed, 2 skipped** this run (steps 1a/1b/4a/4b
passed for real this time — this environment's window-activation availability varies run to run, as
already documented in Phase 2/3's own entries; steps 2/3 still skip on the same documented capture-
pipeline constraint). Not a regression: this suite exercises code this phase never touched.

### Judgment calls made this phase

- **"Notes" in the payload's stable prefix covers both `context/*.md` files and `history.md`'s
  content, not just the former.** `09` §5's payload-ordering sentence names three sections
  (instructions → my notes → session checklist); the Profile deliverable list separately names
  `history.md` as part of the folder contract. Since Phase 9's own exit criterion ("the second
  session with a profile visibly knows about the first") only makes sense if a prior session's digest
  actually reaches the model, and the only documented slot for non-instruction, non-checklist,
  profile-derived material is "notes," `payload.ts`'s `PayloadStableInput.notes` is typed to accept
  both context files and history content under one caller-assembled list — documented explicitly in
  `payload.ts`'s own doc comment so this isn't rediscovered as an oversight later.
- **The checklist crosses the IPC boundary as one bullet-line string (`ProfileChecklistDto.text`),
  not a structured `{id, text}[]` array**, even though the pure package's stable, content-derived ids
  are real and exhaustively tested at that layer (`checklist.test.ts`). The editor's own UI need is
  simply "one item per line," which a `<textarea>` bound to raw text satisfies exactly and mirrors
  `checklist.md`'s own on-disk shape (good affordance: what you see in the box is what's on disk).
  `profiles.ipc.ts` is the one place that converts between the two — `parseChecklist`/
  `serializeChecklist` on the way in/out — so a future phase that needs structured per-item ids in
  the UI (e.g. v2's "tick an item" per D16) has a natural seam to extend rather than a redesign.
- **`ProfileOperationResult<T>` (a discriminated result), not a thrown `RevisionMismatchError`,
  crosses the IPC boundary.** Electron's `ipcMain.handle`/`ipcRenderer.invoke` reliably preserves a
  thrown `Error`'s `message` but not custom properties on an `Error` subclass — relying on
  `error.filePath`/`error.currentContent` surviving serialization would be fragile and undocumented
  behaviour to depend on for a feature this central. Returning `{ok:false, error, current}` as an
  ordinary resolved value sidesteps that fragility entirely and is exactly as type-safe on the
  renderer side, at the cost of every mutating handler needing an explicit `try/catch` — a trade
  worth making once, in one file, for the whole feature.
- **Checklist item ids are content-derived (a normalised-text hash with a `-2`/`-3` collision
  suffix), not positionally assigned or separately stored.** D16 keeps v1 deliberately stateless (no
  "ticked" state anywhere yet) — a positional id (`item-1`, `item-2`, ...) would _not_ be stable
  under reordering or insertion (exactly what "stable ids" is supposed to prevent), while a
  content-derived id survives reordering by construction and needs no extra state file to track
  ticked/unticked status that v1 doesn't have yet. The trade-off, named explicitly: editing an item's
  own text changes its id (content-addressing's usual property) — acceptable for now since nothing
  yet references a checklist item's id across a save (that's v2/D16's own explicit future work).
- **`writeAtomicRevisioned`'s temp filename includes random bytes (`${filePath}.tmp-${randomHex}`),
  not the fixed `${filePath}.tmp` `SettingsStore`/`OverlayWindowStateStore` already use.** Those two
  existing stores each have exactly one plausible writer in practice (the app's own settings/window-
  state code, essentially serialized by the composition root); profile documents are written from
  React autosave regions that could, in principle, fire two saves close together before the first
  browser-visible flush completes (e.g. a rapid `update()` immediately followed by a `flush()` on
  blur). A unique temp name per write removes any chance of two concurrent writers to the _same_
  path interleaving into one corrupt temp file before either gets to rename — a small, strictly
  additive hardening over the existing pattern, not a redesign of it.
- **Branch:** this worktree's isolation branch (`phase-6-work`) was created from `main`'s tip
  (`eff6607`, also `phase-6-profiles-payload`'s own starting point), not from
  `phase-6-profiles-payload` directly — that branch was already checked out, at the same commit, in
  the sibling main checkout. Same precedent Phases 3 and 5 already recorded for this exact situation.

### Not yet exercised

- **Real multi-window/concurrent-write conflict testing against a live Electron process.** Every
  revision-conflict scenario in this phase's evidence is exercised at the pure-package level (a
  second `writeAtomicRevisioned` call between two others) or the IPC-handler level (calling the
  registered handler twice) or the renderer level (mutating the fake API's in-memory store directly)
  — never two genuinely separate `BrowserWindow`s racing a real write against the same file. This is
  the same class of gap Phase 2/3's own entries recorded for "this automated environment cannot
  exercise real interactive multi-window behaviour" — nothing about this phase's design depends on
  it being untested here, but a human with a normal interactive session could open the same profile
  in two windows (once multi-window is a real feature) and confirm the conflict banner appears for
  real.
- **The payload assembler consumed by a real provider call.** Explicitly out of scope per the task's
  own framing (Phase 8 builds the provider port); `payload.ts` is complete and tested against its own
  contract, but nothing yet calls it with a real transcript/screenshot/question.
- **The checklist's ids referenced by anything.** `ChecklistEvent.itemId` (`session-context.ts`,
  Phase 5) and this phase's `checklist.ts` ids are the same _kind_ of id (content/session-derived,
  stable) but nothing wires them together yet — that is v2/D16's own explicit future work, not a gap
  in this phase.
- **Windows/Linux** — nothing in `packages/overlay-core`'s new modules reads `process.platform`
  (asserted by the existing `no-electron-dependency.test.ts`, which scans the whole `src/` tree, this
  phase's new files included); `apps/desktop`'s new IPC/renderer code has no platform-specific branch
  either, so this phase carries no new platform-specific gap forward.

### Clean-room confirmation

`cheating-daddy-cris/{src,test,tools}` were never opened at any point in this phase — not read,
listed, grepped, or searched, including git history. The only files opened from `cheating-daddy-cris`
were `documentation/09-reimplementation-reference.md` (its "## 5. Profiles and the payload contract"
section specifically) and `documentation/03-decisions.md` (D7, D16, D30, D31 specifically), both via
`Read`, never copied verbatim. `BASE_INSTRUCTIONS` in particular was authored from `09` §5's one-
sentence description alone, with no prior prompt text of any kind to adapt from — see "The
`BASE_INSTRUCTIONS` content" above for the full text and reasoning. `core/profiles.js`,
`core/payload.js`, `core/atomic-file.js`, and `ProfilesView.js` — named explicitly in the task as
off-limits — were never opened.

---

## Phase 7 — The live session thread

**Date:** 2026-09-04
**Status:** exit criteria demonstrated. **Phase 8 is unblocked.**

### Branch note

This worktree's isolation branch defaulted to `main`'s tip (the same recurring conflict Phases 3, 5
and 6 each hit and documented): `phase-7-live-thread` (based on `phase-6-profiles-payload`'s tip,
commit `8563216`) was already checked out in the sibling main checkout. A new local branch,
`phase-7-live-thread-work`, was created at that exact commit (`git checkout -b
phase-7-live-thread-work 8563216`) — content-wise indistinguishable from continuing directly on
`phase-7-live-thread`.

### What was built

**`packages/overlay-core`** (a small, deliberate addition to the pure package Phase 5/6 already
built — this phase's job is the renderer UI and the Electron-side capture mechanism, not the
projection, which is used exactly as Phase 5 left it):

- `src/screenshot-ref.ts` (+ `.test.ts`) — the pure helpers behind the manual-screenshot
  relative-reference scheme: `SCREENSHOTS_DIR_NAME` ("screenshots"), `buildScreenshotFilename(t,
randomToken)`, `buildScreenshotImageRef(filename)` (always forward-slash, never `path.join`, so the
  reference stays portable), and `isPlausibleRelativeImageRef` — a structural sanity check rejecting
  an absolute path, a Windows drive-letter path, a backslash, or a `data:` URI. Used both
  defensively (`apps/desktop`'s screenshot-store, before an event is ever built) and directly in the
  new event-log test below.
- `src/event-log.test.ts` — extended with a new describe block, `"screen events never carry base64
into the log (Phase 7 exit criterion)"`: appends a real manual-screenshot `ScreenEvent` (built via
  `buildScreenshotImageRef`) through the real `createEventLogWriter`, reads the **raw** JSONL line
  back off disk, and asserts it contains no `data:`/`base64` substring and stays under 200 bytes — a
  real PNG's base64 encoding, even a tiny one, runs to thousands of characters, so this is a
  meaningful bound, not a token check. A second test pins the exact boundary of what's enforced where:
  `isValidSessionEvent` (Phase 5, shape-only) does **not** itself reject a data-URI `imageRef` — the
  "never base64" guarantee is producer-side discipline (`screenshot-store.ts` always builds a relative
  ref) plus `isPlausibleRelativeImageRef`, never a type-level impossibility, and that boundary is now
  pinned by a test rather than left implicit.
- `package.json`/`tsdown.config.ts` — one new exported subpath, `./screenshot-ref`, matching the
  existing one-subpath-per-concern convention. Still zero runtime dependencies beyond Node builtins.

**`apps/desktop`, main process** (screenshot capture — needs a real `BrowserWindow`/`desktopCapturer`,
so it cannot live in the pure package):

- `src/main/capture/screenshot-capture.ts` (new) — `captureScreenshot(preferredDisplayId)`: a _still
  image_ (never audio) of the preference-selected display via `desktopCapturer.getSources({types:
["screen"], thumbnailSize: <the target display's real resolution>})` — `thumbnailSize` deliberately
  set to the real display size, since `desktopCapturer`'s default "thumbnail" is a small preview, not
  a usable screenshot. Reuses Phase 4's own `matchScreenSource` (`display-sources.ts`) for the
  string-vs-number `display_id` matching rather than duplicating it, per the task's own instruction to
  reuse Phase 4's capture machinery. `null` when no screen source is available at all (Screen Recording
  permission not granted). No dedicated unit test — the same established precedent Phase 4 set for
  `capture-devices.ts` ("thin Electron-wrapper modules... exercised through their pure helpers' tests,
  not mocked wholesale"); the one real decision this file makes (`matchScreenSource`) is already
  exhaustively tested in `display-sources.test.ts`.
- `src/main/thread/screenshot-store.ts` (new, + `.test.ts`, 10 tests) — `resolveScreenshotsRoot`,
  `saveScreenshotPng` (writes the PNG under a fresh, random-token-suffixed filename — mirrors
  `atomic-file.ts`'s own `${filePath}.tmp-${randomHex}` reasoning: a fixed name would let two rapid
  manual screenshots race), and `readScreenshotAsDataUrl` (the one path a `screen` event's `imageRef`
  is ever turned back into pixels — validates the ref before ever touching disk: rejects anything
  outside the screenshots prefix, any nested path separator or `..` in what's left, the same
  validate-before-touching-disk discipline `profiles.ipc.ts` already established for slugs/filenames).
  See "The screenshot-storage path and the Phase 9 caveat" below for the full reasoning.
- `src/main/thread/session-event-log.ts` (new, + `.test.ts`, 4 tests) — `resolveSessionEventLogPath`,
  `createSessionEventLog`: the **one fixed, placeholder event-log file** this build actually writes
  to, wrapping Phase 5's real `createEventLogWriter`/`readEventLog`. See "The placeholder session
  boundary" below.
- `src/main/ipc/thread.ipc.ts` (new, + `.test.ts`, 6 tests) — `registerThreadIpc({eventLog,
screenshotsRoot, getCaptureDisplayId})`: `thread:get-events`, `thread:capture-screenshot` (capture ->
  save PNG -> build a `screen` event whose `imageRef` is **always** `saved.imageRef`, the relative
  path `screenshot-store.ts` returns, never the buffer or a data URI -> append -> broadcast),
  `thread:get-screenshot` (reads a file, returns a transient `data:` URL for display only — never
  touches the event log). Mocks `electron` (`ipcMain.handle`, `BrowserWindow.getAllWindows`) and
  `../capture/screenshot-capture`, mirroring `profiles.ipc.test.ts`'s established pattern for a file
  that has to call live Electron APIs.
- `src/main/index.ts` (`bootstrap()`) — wires `screenshotsRoot`/`eventLog`/`threadIpc` right after
  profiles; the five new shortcut handlers (`captureScreenshot`, `previousAnswer`, `nextAnswer`,
  `scrollThreadUp`, `scrollThreadDown`). See "Where the Cmd/Ctrl+Enter context-sensitivity seam lives"
  below for the exact spot and its comment.
- `src/preload/index.ts` — bridges the five new `thread:*` channels; no logic, matching this file's
  existing "thin `invoke` wrapper only" convention.

**`apps/desktop`, shared types:**

- `src/shared/types/thread.ts` (new) — re-exports `SessionEvent` from
  `@invisible-assistant/overlay-core/session-context` directly (unlike `profiles.ts`, this file does
  **not** define its own DTO layer — `SessionEvent` is already exactly what crosses the IPC boundary:
  plain, JSON-serializable data with no revision/conflict concerns to translate, unlike profiles);
  `THREAD_NAVIGATE_ACTIONS`/`ThreadNavigateAction` (`"previous-answer" | "next-answer" | "scroll-up" |
"scroll-down"` — what the main process broadcasts when a navigation shortcut fires, since it has no
  DOM of its own to scroll or bubble to focus).
- `src/shared/types/shortcuts.ts` — five new `SHORTCUT_ACTIONS` entries and their
  `SHORTCUT_DEFINITIONS` (accelerators confirmed directly against Electron `v44.1.1`'s own
  `docs/tutorial/keyboard-shortcuts.md`, fetched live rather than assumed: `Return` is the canonical
  Enter-key token, `Enter` a documented alias; `[`/`]` are literal valid key codes). All five use
  `CommandOrControl+…`, matching `09` §8's own one-accelerator-per-action table for these five.
- `src/shared/types/ipc.ts` / `electron-api.ts` / `index.ts` — five new `thread:*` channels and the
  `DesktopApi.thread` surface (`getEvents`/`captureScreenshot`/`onEventAppended`/`getScreenshot`/`onNavigate`).

**`apps/desktop`, renderer** (`src/renderer/src/features/thread/`, new directory):

- `row-key.ts` (+ `.test.ts`, 5 tests) — `rowKey(row)`: a stable, content-derived React key per row
  (speech keys on `startedAt`, stable across a merge; screen/ask key on `t`; checklist keys on `t` +`itemId`). This is what makes value-based memoization possible at all, since `projectThread`
  allocates a fresh row array — and fresh row objects — on every call.
- `use-render-count.ts` — a tiny shared hook (`useRenderCount()`), a real, inspectable render counter
  surfaced as `data-render-count` by every leaf bubble — the actual evidence behind "stays readable
  through a long meeting." See "How 'stays readable through a long meeting' is satisfied and proven"
  below.
- `speech-bubble.tsx` / `.module.css` (+ `.test.tsx`, 5 tests) — labelled `them`/`me`
  (`t("thread.speakerMe"/"speakerThem")`); an echo-flagged turn renders an inline, non-fatal notice
  (`t("thread.echoNotice")`) — the one "notice" the current `ThreadRow` union actually carries (see
  "Judgment calls" for why this isn't a synthetic new row kind).
- `screenshot-image.tsx` / `.module.css` (new, shared leaf, no dedicated test file of its own — fully
  exercised through `screenshot-thumbnail.test.tsx`/`ask-bubble.test.tsx`) — the one place a
  screenshot's bytes ever reach the renderer: fetches a transient `data:` URL over
  `window.api.thread.getScreenshot(imageRef)`, shows a loading state then the image, or an
  "unavailable" fallback. Shared by `screenshot-thumbnail.tsx` (a top-level `screen` row) and
  `ask-bubble.tsx` (an attached screenshot, `compact`).
- `screenshot-thumbnail.tsx` / `.module.css` (+ `.test.tsx`, 3 tests) — the `screen` row kind.
- `ask-bubble.tsx` / `.module.css` (+ `.test.tsx`, 7 tests) — the `ask` row kind. `AskEvent.answer` is
  a required `string` in the Phase 5 event union — there is no separate pending/completed shape yet
  (Phase 8 builds real Ask). This component reads an empty string as "pending" (shows
  `t("thread.answerPending")`) and anything else as "completed," a renderer-side interpretation of the
  existing field, not a change to the event shape or the projection. `focused` (a boolean prop, driven
  by `ThreadView`'s own local state) surfaces as `data-focused` for reliable testing, independent of
  hashed CSS-module class names.
- `checklist-notice.tsx` / `.module.css` (+ `.test.tsx`, 3 tests) — the `checklist` row kind, rendered
  as a compact pill/notice rather than a full bubble. Renders exactly what `ChecklistEvent` carries
  (`itemId`, `status`) — nothing yet maps the content-derived `itemId` back to the checklist item's own
  text (Phase 6's own progress entry: "that is v2/D16's own explicit future work"), so this does not
  invent a lookup this phase has nothing to back it with.
- `thread-view.tsx` / `.module.css` (+ three test files, 15 tests total — see below) — `ThreadView`,
  the pure/`forwardRef` projector+renderer: `useMemo(() => projectThread(events, options), [events,
options])`, then one dispatcher (`ThreadRowView`, an exhaustive `switch` with a compile-time `never`
  check) handing off to the five leaf components above. Exposes a `ThreadViewHandle`
  (`scrollBy`/`focusPreviousAnswer`/`focusNextAnswer`) imperatively rather than through props,
  specifically so the component's _rendered output_ stays a pure function of `events`/`options` alone
  — see "The live/stored equivalence test" below.
- `use-thread-events.ts` (+ `.test.ts`, 3 tests) — the live IPC hook: seeds from
  `window.api.thread.getEvents()` on mount, appends exactly one event per `onEventAppended` broadcast.
  This _is_ "live arrival" for the real running app — the same mechanism the equivalence test exercises
  manually.
- `live-thread-panel.tsx` / `.module.css` (+ `.test.tsx`, 3 tests) — composes `useThreadEvents()` +
  `<ThreadView ref>` + the navigation-broadcast subscription + the manual "Capture screenshot" button
  (mirrors `capture-panel.tsx`'s manual Start/Stop button shape). This is what `<ShellPage>` actually
  mounts; `<ThreadView>` itself stays presentational.
- `test-thread-render.tsx` (test-only helper, not exported to production code) — a local provider
  wrapper (`ThreadTestProviders`) for the two tests below that need direct access to RTL's own
  `rerender` against a continuously-mounted tree — `test/render.tsx`'s existing `renderWithProviders`
  returns a plain render result with no such access.
- `thread-view.test.tsx` (7 tests) — empty state, one-component-per-row-kind dispatch, chronological
  ordering regardless of input order, and the navigation handle: `focusNextAnswer`/`focusPreviousAnswer`
  only ever land on a _completed_ ask (skip a pending one, wrap around), a safe no-op with zero
  completed asks, `scrollBy` adjusting the thread's own `scrollTop`.
- `thread-view.performance.test.tsx` (1 test, the "stays readable through a long meeting" proof) — see
  below.
- `thread-view.equivalence.test.tsx` (1 test, **the single most important test of this phase**) — see
  below.

**`apps/desktop/src/renderer/src/features/shell/shell-page.tsx`** — `<LiveThreadPanel />` mounted
above `<CapturePanel />`. See "The layout decision" below.

**`apps/desktop/src/renderer/src/test/fake-api.ts`** — a `thread` fake surface: `getEvents`,
`captureScreenshot` (appends+broadcasts a fresh `screen` event by default, or whatever
`threadCaptureResult` a test configures, including `null` for "no screen source"), `onEventAppended`,
`getScreenshot` (a deterministic, imageRef-derived fake data URL — never real pixels, since no test
needs them), `onNavigate`. Also exposes `emitThreadEvent`/`emitThreadNavigate` so a test can simulate a
broadcast this window didn't itself trigger.

**`packages/i18n/messages/{en,es}.json`** — a new `thread.*` namespace (every string this UI shows)
plus five new `shortcuts.*` label/description pairs, both locales, per ADR-0004.

**Six pre-existing test files updated** for the five new `SHORTCUT_ACTIONS` entries (a `ShortcutSettings`
literal missing a key is a real type error, so these were compile failures, not optional touch-ups):
`default-shortcuts.test.ts`, `global-shortcuts.test.ts` (register-count assertions: 6 → 11, 12 → 22),
`settings-store.test.ts`, `app.test.tsx`, `capture-panel.test.tsx`, `settings-page.test.tsx`,
`shortcuts-section.test.tsx`. `shell-page.test.tsx` gained one `afterEach` flush for
`LiveThreadPanel`'s own async fetch, mirroring `app.test.tsx`'s existing identical pattern for
`CapturePanel`'s fetch.

### The live/stored equivalence test — this phase's single most important piece of evidence

`thread-view.equivalence.test.tsx` demonstrates the exit criterion literally, per the task's own
specified method:

- **(a) Live**: eight fixture events (covering all four kinds — merged speech, an echo-flagged turn
  that deliberately does _not_ merge, a screenshot, a completed ask with an attached screenshot, a
  pending ask too far from any screenshot to attach one, a checklist item) are fed into `<ThreadView>`
  **one at a time**, re-rendering after each — the exact "simulating live arrival" the task specifies.
- **(b) Stored**: the _same_ eight events are written to a real temp file via
  `@invisible-assistant/overlay-core/event-log`'s real `createEventLogWriter`, read back via its real,
  torn-line-tolerant `readEventLog`, and fed into a **fresh** mount of the **same** `<ThreadView>`
  component in one shot.
- Both DOM trees are normalized (only `data-render-count` stripped — it legitimately differs between
  an incrementally-rerendered tree and a freshly-mounted one; every other attribute and every piece of
  visible content must still match) and compared with `toBe`. They match exactly.

This is possible, and meaningful, specifically because `ThreadView` has **no separate "incremental"
code path** — it calls `projectThread(events, options)` fresh on every `events` change, full stop
(`thread-view.tsx`'s own doc comment). The "live" case is nothing more than that same call happening
once per growing array; the final state after feeding all eight events one at a time is, by
construction, the exact same call `projectThread` makes once over the full array. The test is real,
executable proof that this is actually true of the implementation — not just of the pure function in
isolation — including the render layer (memoization, key stability, dispatch) that sits on top of it.

### How "stays readable through a long meeting" is satisfied and proven

Checked `general-knowledge/desktop/renderer-architecture.md` first, per the task's own instruction —
it documents this codebase's folder/migration conventions but has no guidance on list-rendering
performance specifically, so this phase's approach is original to it, documented here rather than
following a hub precedent that doesn't exist.

**The approach:** value-based `React.memo` on every leaf bubble, not a virtualized-list library.
`projectThread` (`packages/overlay-core`, unchanged) recomputes the full row array from scratch on
every new event — a brand-new array, and brand-new row objects, every time, even for rows whose
content hasn't changed at all. A stable, content-derived key (`row-key.ts`) lets React correctly
associate each row's DOM node across that recomputation; each leaf component (`SpeechBubble`,
`ScreenshotThumbnail`, `AskBubble`, `ChecklistNotice`) is wrapped in `React.memo` with a comparator
that checks its own row's actual fields by value, not the row object's identity (which changes every
call regardless of content). The net effect: a row that hasn't changed skips re-rendering entirely
when a later, unrelated event is appended — only the genuinely new/changed row(s) do real work.

**Why this, not a virtualized list:** the budget this project already measured (`docs/execution-plan.md`
§7: "Event log ~44 KB per hour-long meeting") implies even a multi-hour session's _row_ count (after
merging) stays in the low hundreds, not the tens of thousands a virtualization library exists to
handle. A full virtualized-list dependency would add real complexity (windowing, dynamic row heights
for variable-length speech/ask text, scroll-restoration on new-item-append) for a problem this
project's own numbers say doesn't exist yet. Documented here as the explicit call it is, not an
oversight — revisit if a real multi-hour session (once Phase 8/9 exist) turns out to hold far more
rows than this estimate assumes.

**The proof:** `thread-view.performance.test.tsx` builds 52 speech events — 50 strictly alternating
`them`/`me` (so no two are ever adjacent-same-speaker; each creates a brand-new, never-touched-again
row) followed by two final same-speaker, close-in-time events that **do** genuinely merge. All 52 are
fed one at a time (52 `rerender` calls). After the full sequence: the very **first** row's
`data-render-count` reads exactly `"1"` — 49 further, unrelated appends plus the final merge never
touched it again — while the **merged** row at the tail reads `"2"`, real evidence the memo comparator
lets an actual content change through rather than always silently skipping (which would make the "1"
result on the first row vacuous rather than meaningful).

### The screenshot-storage path, and the Phase 9 caveat

A manual screenshot is captured as a real PNG (`nativeImage.toPNG()`, via `desktopCapturer`'s
full-resolution thumbnail for the preference-selected display — never audio) and saved under a fixed
`screenshots/` directory resolved beneath `app.getPath("userData")`
(`resolveScreenshotsRoot`/`SCREENSHOTS_DIR_NAME`, `@invisible-assistant/overlay-core/screenshot-ref`).
The resulting `ScreenEvent.imageRef` is **always** the value `saveScreenshotPng` returns —
`screenshots/<filename>.png`, built with `buildScreenshotImageRef` (forward-slash, never
`path.join`) — genuinely relative to that root, never an absolute path baked into the event.

**There is no real per-session folder yet** (`docs/execution-plan.md` Phase 9: "Session = folder").
`SCREENSHOTS_DIR_NAME` is a deliberate, clearly-named placeholder root, not a guess at Phase 9's future
per-session layout — **Phase 9 must decide how this relative-ref scheme maps onto its real per-session
folder structure** (e.g. whether `screenshots/` becomes a subfolder _inside_ each session's own folder,
whether existing screenshots get moved or the reference gets re-rooted, whether the placeholder
`session-events.jsonl` this phase writes to gets split per-session retroactively or only forward from
that point). Nothing here bakes in an assumption about that shape — keeping `imageRef` genuinely
relative (never absolute) is exactly what leaves that door open with no data migration required for
the reference scheme itself; whatever Phase 9 needs to move on disk is a file-move, not a rewrite of
every stored event.

### The placeholder session boundary

The task is explicit there is no real session lifecycle yet — no start/stop, no session id, no
per-session folder (Phase 9 builds that). Rather than invent a fake one, every event this build
actually produces (currently: manual screenshots only, via the shortcut or the panel's own button)
accumulates in **one fixed file**, `session-events.jsonl`, under `userData`
(`src/main/thread/session-event-log.ts`) — the same "one file under userData" pattern
`settings.json`/`overlay-window.json` already use. `useThreadEvents()` seeds from it on mount and
appends live via IPC broadcast, so the thread genuinely survives a relaunch (within this
one-file-forever scope) even though nothing about it is scoped to "one meeting" yet. **Phase 8/9,
whichever starts a real session first, replaces this one fixed path with real per-session files** —
flagged explicitly here, the same "clearly-named placeholder, not a guess at the real shape" discipline
the screenshots root above uses.

### Where the Cmd/Ctrl+Enter context-sensitivity seam lives

Per the task's own scoping: `09` §8 documents `Cmd+Enter`/`Ctrl+Enter` as dual-purpose ("Starts a
session from the home screen, or captures a manual screenshot during a session"). Session-start does
not exist yet (Phase 8/9), so this build binds the action to screenshot-capture only. The exact spot a
future phase should branch is `src/main/index.ts`'s `bootstrap()`, in the `shortcutHandlers` object, at
the `captureScreenshot` key — marked with an explicit `*** PHASE 8/9 SEAM ***` comment in the code
itself:

```ts
captureScreenshot: () => {
  void threadIpc.captureScreenshot();
},
```

Whichever phase adds session-start should branch here: if no session is active (home screen showing),
start a session instead of capturing; if a session is active, keep calling
`threadIpc.captureScreenshot()` exactly as now. Nothing else in `thread.ipc.ts` or the renderer needs
to change for that branch to land — the seam is deliberately this one call site.

### The layout decision

The thread sits above the capture panel, in the same document flow `app.module.css`'s `.content`
already lays every tab's cards out in (a flex column inside `.main`'s own page-level scroll) —
unchanged for the Profiles/Settings tabs. The thread gets its **own independent scroll region**
(`thread-view.module.css`'s `.thread`: `max-height: 22rem` + `overflow-y: auto`, deliberately a fixed
max-height rather than `flex: 1` — `.content` has no bounded height of its own for `flex: 1` to
distribute against, since `.main`, not `.content`, is what actually scrolls every other tab; a
`max-height` sidesteps that ancestor-height dependency entirely and scrolls internally regardless).
That inner region, not the page-level scroll, is what "stays readable through a long meeting" and the
scroll-up/down shortcuts actually act on. The capture panel stays exactly as Phase 4 built it, below,
unaffected. Considered collapsing the capture panel into a compact status strip once the thread has
content (the task's own suggested alternative) — not done: there is no session-start/stop lifecycle
yet to key that collapse off, and the two meters are still the only "is this actually capturing" signal
this build has; a content-based heuristic (`rows.length > 0`) would flip on unrelated live-thread state
rather than the capture state it's meant to describe.

### Evidence

All commands below were run for real, output pasted verbatim (trimmed only where noted).

1. **`bun run check-types` (root)** — clean, `11 successful, 11 total`.
2. **`bun run lint` (root, `--deny-warnings`)** — `Found 0 warnings and 0 errors` on 317 files.
3. **Standalone**: `cd packages/overlay-core && bun run test` alone — `Test Files 19 passed (19)` /
   `Tests 312 passed (312)` (15 new since Phase 6's own count of 297: `screenshot-ref.test.ts`'s 12,
   `event-log.test.ts`'s 3 new "never carry base64" cases). Nothing else running.
4. **`cd apps/desktop && bun run build`** — `electron-vite build` succeeds: main 236.66 kB, preload
   10.38 kB, renderer 0.73 kB HTML + 17.65 kB CSS + 757.05 kB JS.
5. **`bun run test` (root)** — `Tasks: 7 successful, 7 total`; `desktop:test` — `Test Files 38 passed
(38)` / `Tests 258 passed (258)` (59 new since Phase 6's own count of 199: 20 main-process tests —
   `screenshot-store.test.ts` 10, `session-event-log.test.ts` 4, `thread.ipc.test.ts` 6 — plus 38
   renderer tests across ten new `features/thread/*.test.{ts,tsx}` files, plus small additions to
   six pre-existing shortcut-fixture test files forced by the five new `SHORTCUT_ACTIONS` entries).
6. **`bun run verify` (root)** — exit `0`: `Tasks: 7 successful, 7 total`, `>>> FULL TURBO` on the
   confirming re-run.
7. **The live/stored-render-equivalence test, in isolation** (`cd apps/desktop && bunx vitest run
--project renderer src/renderer/src/features/thread/thread-view.equivalence.test.tsx
--reporter=verbose`):

   ```
   ✓ |renderer| src/renderer/src/features/thread/thread-view.equivalence.test.tsx > ThreadView — live and stored render identically from the same events (Phase 7 exit criterion) > renders byte-identical markup whether events arrive one at a time or are read back from a real JSONL file 50ms

   Test Files  1 passed (1)
        Tests  1 passed (1)
   ```

8. **The "screenshots never enter the event log as base64" test, in isolation** (`cd
packages/overlay-core && bunx vitest run src/event-log.test.ts --reporter=verbose`) — all 35 tests
   pass, including both new ones:

   ```
   ✓ src/event-log.test.ts > createEventLogWriter / readEventLog > screen events never carry base64 into the log (Phase 7 exit criterion) > a real manual-screenshot ScreenEvent's raw JSONL line is a short relative path, never a data URI 2ms
   ✓ src/event-log.test.ts > createEventLogWriter / readEventLog > screen events never carry base64 into the log (Phase 7 exit criterion) > isValidSessionEvent does not itself reject a data-URI imageRef (the guard lives in the caller, per isPlausibleRelativeImageRef) 0ms

   Test Files  1 passed (1)
        Tests  35 passed (35)
   ```

9. **`cd apps/desktop && bun run test:e2e`** (Phase 1's smoke test) — `1 passed`, against the real
   built app with `registerThreadIpc`/the five new shortcut handlers/`<LiveThreadPanel>` all wired
   into `bootstrap()`/`ShellPage`.

### Judgment calls made this phase

- **"Non-fatal notices" render as an inline annotation on the existing `speech` row (the echo flag),
  not as a synthetic new `ThreadRow` kind.** The deliverable list names "non-fatal notices" alongside
  speech/screenshots/ask-answer, but `ThreadRow`'s actual union (Phase 5, unchanged this phase) has
  exactly four kinds — none called "notice." The only signal the current projection genuinely carries
  that reads as a notice is `SpeechEvent.echo`/`SpeechThreadRow.echo` (D23). Inventing a fifth row kind
  for arbitrary system messages (mic denied, etc. — none of which are durable events; they're live
  capture _state_, already surfaced by Phase 4's `<Meter>`) would be exactly the "redesign the
  projection" the task explicitly rules out ("it does not redesign the projection logic"). Rendering
  the existing projection, not inventing content it doesn't produce, was the more literal, defensible
  reading.
- **`AskEvent.answer`'s empty string is read as "pending," not a new optional field.** Same reasoning:
  the event union is a Phase 5 artifact this phase renders, not redesigns. `answer: string` (required)
  has no separate "pending" variant; an empty string is the only sentinel the existing shape offers,
  and it is a natural one (no real Ask flow exists yet to produce a different value — Phase 8). Only
  _completed_ (non-empty) asks are navigable via `previousAnswer`/`nextAnswer`, matching this same
  distinction.
- **`ThreadView`'s navigation/scroll state is exposed via `useImperativeHandle`, not props.** A
  props-driven design (e.g. `focusedAskIndex` as a controlled prop) would have made the component's
  rendered output depend on state a caller manages — fine for the real app, but it would have
  complicated the equivalence test's own guarantee ("the same props always render the same output").
  An imperative handle keeps `events`/`options` as the _only_ inputs that affect what's rendered; the
  handle's own local state (which ask is focused, scroll position) starts at the same default on every
  fresh mount and is never touched by the equivalence test, which is what keeps that test meaningful
  rather than accidentally passing.
- **Value-based `React.memo`, not a virtualized-list library, for "stays readable through a long
  meeting."** Full reasoning above — the project's own measured budget (`~44 KB/hour` event log)
  implies row counts nowhere near virtualization's actual threshold; a fixed-size dependency for a
  scale problem the numbers say doesn't exist would be the wrong trade today. Revisit once a real
  multi-hour session (Phase 8/9) shows otherwise.
- **A `max-height`, not `flex: 1`, gives the thread its own scroll region.** Discovered empirically
  while wiring the layout: `app.module.css`'s `.content` (shared by every tab) has no bounded height of
  its own — `.main`, its ancestor, is the actual page-level scroller — so `flex: 1` on a `.content`
  child has nothing to distribute against and silently does nothing. A fixed `max-height` sidesteps
  that ancestor-height dependency entirely, without touching the shared `.content`/`.main` rules other
  tabs still rely on unmodified.
- **`screenshot-image.tsx` has no dedicated test file of its own** — it is fully exercised through
  `screenshot-thumbnail.test.tsx` (the top-level row) and `ask-bubble.test.tsx` (the attached-screenshot
  case), which between them cover every state (loading, loaded, unavailable, caption, compact). A third,
  separate test file would duplicate exactly those cases against the same component rather than adding
  new coverage.
- **The `Cmd/Ctrl+Enter` accelerator uses the canonical `Return` token, not the `Enter` alias**, and
  `[`/`]` are used as literal key names — all three confirmed directly against Electron `v44.1.1`'s own
  `docs/tutorial/keyboard-shortcuts.md` (fetched live, not assumed), matching this codebase's own
  established discipline (Phase 3/4's own entries) of checking exact vendor documentation for the exact
  pinned version rather than guessing at accelerator syntax.
- **`use-thread-events.ts`'s seed-vs-broadcast race is accepted, not solved.** If a `thread:event-appended`
  broadcast arrives in the narrow window between mount and `getEvents()` resolving, the seed could in
  principle overwrite it. This build has exactly one window and one event producer (the manual-screenshot
  shortcut/button), so the window is vanishingly small in practice — documented explicitly in the hook's
  own doc comment, the same "accepted, not overlooked" discipline Phase 6's own entry used for the
  revision-fingerprint mechanism's optimistic-concurrency race, flagged for whichever future phase adds a
  real, continuous live pipeline (Phase 8/9) to revisit.

### Not yet exercised

- **Real global shortcuts firing while a different app has OS focus** — same environment wall Phase 2/3
  already documented (this automated process tree's window-activation preflight cannot be trusted here);
  the five new shortcut handlers are wired identically to Phase 3's existing six and share the same
  `registerGlobalShortcuts` machinery, but a real interactive-session confirmation of "Cmd+Enter actually
  fires while another app is focused" has not happened in this environment.
- **A real screenshot captured from a real meeting/full-screen app** — `screenshot-capture.ts` is
  implemented against Electron's own documented `desktopCapturer` API exactly as Phase 4's own real,
  demonstrated `getScreenSource` path already uses it, but this environment's Screen Recording permission
  state for capturing an actual PNG (as opposed to Phase 4's own source-list-only exercise) was not
  independently re-verified this phase — Phase 4's own entry already covers the underlying permission
  path in depth; this phase adds no new permission surface, only a new consumer of an already-verified one.
- **Windows/Linux** — the five new shortcuts use `CommandOrControl+…` uniformly (both platform columns
  identical, like `toggleVisibility`/`toggleClickThrough` already do), so there is no new
  platform-specific branch to leave unverified beyond what Phase 3 already flagged for the existing six.
- **Real multi-window screenshot-store concurrency** — `saveScreenshotPng`'s random-token filename makes
  two concurrent saves land on two different files by construction (unlike `atomic-file.ts`'s revisioned
  writes, there is no shared file for two writers to race over at all), so this class of gap Phase 6's
  entry flagged for profile documents does not apply here the same way; not independently re-verified
  against two genuinely separate processes regardless.
- **The Phase 9 session-boundary and screenshots-root re-rooting** — both explicitly named as Phase 9's
  own work above, not gaps in this phase's own scope.

### Clean-room confirmation

`cheating-daddy-cris/{src,test,tools}` were never opened at any point in this phase — not read, listed,
grepped, or searched, including git history. The only file opened from `cheating-daddy-cris` was
`documentation/09-reimplementation-reference.md`'s "## 4. Conversation bubbles and event model" section
specifically, via `Read`, never copied verbatim — the event shapes it documents were already
implemented in Phase 5's `session-context.ts`/`thread-view.ts` and used here exactly as they are; this
phase's own new prose (doc comments, i18n copy, this entry) paraphrases rather than quotes.
`AssistantView.js`/`renderer.js` and every other file under `src/`, named or not, were never opened.

---

## Phase 8 — Reasoning end to end

**Date:** 2026-09-04
**Status:** exit criteria demonstrated for every slice this environment can honestly demonstrate. The
literal live network round-trip is not demonstrated — there is no `GEMINI_API_KEY` anywhere in this
environment and none was provided, per this phase's own central constraint, stated up front rather than
discovered partway through. **Phase 9 is unblocked.**

### The central constraint, and how this entry is organised around it

This phase's own task instructions state plainly that no live API key exists in this environment and
none will be provided. Concretely, that means: every piece of this phase is built for real and matches
TanStack AI's and the Gemini SDK's actual documented shapes (fetched directly, never guessed); every one
of them is tested with mocks/fakes that inject a scripted response at the exact SDK-client boundary,
never a real network call; and two things are explicitly _not_ claimed — the literal live round-trip
("an Ask during a live session returns an answer grounded in the profile and the thread," demonstrated
here as far as "the payload reaches the adapter correctly and the adapter's response streams back to a
rendered answer," not as "a real Gemini model actually answered anything"), and ADR-0007's prompt-caching
number (its verification procedure is implemented, real, and gated on a key that doesn't exist here — see
its own section below).

One piece of this phase **is** demonstrated fully, honestly, end to end, for real, with no gate at all:
`safeStorage` credential storage. It gets the same weight in this entry as the central constraint itself,
per the task's own explicit instruction not to under-sell it just because the network-dependent pieces
are gated.

### The headline finding: `@tanstack/ai` is ESM-only, and this app's main process is CommonJS

Before any test evidence: the single most load-bearing empirical discovery this phase made, found only
by actually building and running the packaged app (not by trusting `vitest`, which transforms everything
through Vite's own ESM-aware pipeline regardless of a package's real `exports` map — see below for why
that made this gap invisible until the very last verification step).

`docs/execution-plan.md`'s own Phase 8 entry — quoting `09-reimplementation-reference.md` §6 — says D10's
original CommonJS objection to TanStack AI "no longer applies" because "the new application is
TypeScript/ESM on the Kaipu structure." That is true of this repository's _source_, but **not of
`apps/desktop`'s actual build output**: `apps/desktop/package.json` deliberately has no root
`"type": "module"` (Phase 1's own documented reason, restated in `e2e/app.spec.ts`'s own comment: adding
one would flip electron-vite's preload output to `.mjs`, which `src/main/index.ts`'s hardcoded
`../preload/index.js` would then fail to find). Without it, electron-vite's main/preload builds emit
CommonJS. `@tanstack/ai@0.53.0`'s own `package.json` `exports` map ships an `import` condition only — no
`require` — confirmed directly:

```
$ node -e "require('@tanstack/ai')"
Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: No "exports" main defined in .../node_modules/@tanstack/ai/package.json
```

`electron.vite.config.ts`'s `externalizeDepsPlugin()` externalizes everything listed in
`apps/desktop/package.json`'s `dependencies` — which is exactly where a real, versioned npm package like
`@tanstack/ai` belongs (the established convention here: only genuine runtime deps go in `dependencies`;
the workspace `@invisible-assistant/*` packages, which ship no `dist`, stay in `devDependencies` and get
bundled instead). Externalizing `@tanstack/ai` left a real `require("@tanstack/ai")` call in the built
`out/main/index.js`, for Node to resolve at runtime from `node_modules` — precisely where the CJS/ESM
clash surfaces. Every `vitest` run in this phase (dozens of them, across three test files) imported
`@tanstack/ai` successfully and never saw this, because Vitest's own module pipeline (built on Vite)
understands ESM `exports` conditions regardless of the _consuming_ package's own `"type"` field — a real,
consequential gap between "the test suite is green" and "the packaged app boots," closed only by actually
running `bun run build` and launching the real binary (`./node_modules/.bin/electron out/main/index.js`),
which is exactly what this task's own verification checklist requires and exactly why it caught this.

**The fix:** `electron.vite.config.ts`'s `main` build now excludes `@tanstack/ai` from externalization
(`externalizeDepsPlugin({ exclude: ["@tanstack/ai"] })`), so Vite bundles it — and its own ESM-only
transitive dependencies (`@ag-ui/core`, `@tanstack/ai-event-client`, `@tanstack/ai-utils`,
`partial-json`, `@standard-schema/spec`) — directly into `out/main/index.js` at build time, where Vite's
own resolver handles the `import` condition correctly. `@google/genai` needed no such treatment — its own
`exports` map ships a real `require` condition (`./dist/index.cjs`), confirmed the same way, so it stays
externalized like every other real dependency. The fix is recorded in the config file's own comment, not
just here, so a future contributor upgrading either package sees the reasoning at the point they'd need
it. This is exactly the class of finding ADR-0007's "verify, don't assume" discipline is about, applied
here to packaging rather than to caching — the reference doc's own prose _assumed_ the CJS blocker was
gone; this build's own output _proved_ it was not, until this line existed.

### What was built

**`packages/overlay-core`** (pure, no `electron` import, no `process.platform` read — the existing
`no-electron-dependency.test.ts` scan already covers these new files):

- `src/provider-port.ts` (+ `.test.ts`) — the port itself
  (`09-reimplementation-reference.md` §6: "`sendToProvider`... that single seam is what lets the provider
  change without touching the memory logic"). Deliberately **not** shaped after TanStack AI's AG-UI
  protocol or Gemini's own response shape — a small, product-owned discriminated union
  (`text-delta`/`tool-call`/`tool-result`/`done`/`error`). `ProviderRequest` carries a resolved `model`
  id, a `systemPrompt` (the assembled stable prefix — the exact slot ADR-0007's caching question targets)
  and a `messages` array (kept as an array, though v1 only ever sends one, so a future multi-turn Ask
  needs no port-shape change). `collectProviderResponse` is a small pure helper (drains a stream into
  final text/tool calls/tool results) used by tests and, in spirit, by `ask-session.ts`.
- `src/confidential-policy.ts` (+ `.test.ts`) — the confidential hard stop's actual enforcement
  mechanism, see its own section below.
- `src/reasoning-selection.ts` (+ `.test.ts`) — the two independent axes (D14):
  `TranscriptionMode = 'local-whisper' | 'gemini-live'`, `ReasoningMode = 'gemini' | 'local-llama'`,
  `resolveTranscriptionMode` (purely the global preference — no per-profile override exists for this axis
  anywhere in the spec), `resolveReasoningMode` (D13/D14: a confidential profile always forces
  `local-llama`, regardless of the global preference), `resolveGeminiModelId` (D12's per-profile `model:`
  override, falling back to `DEFAULT_GEMINI_MODEL_ID`, `"gemini-2.5-flash"` as shipped here and
  `"gemini-3.8-flash"` since 2026-09-25, when Google retired 2.5-flash for new API consumers and every
  cloud call started returning `404 NOT_FOUND` naming 3.8-flash as its successor, and `"gemini-3.5-flash"`
  since 2026-09-29, after every recorded call to 3.8-flash returned `503` high demand — ADR-0026).
- `src/reasoning-session.ts` (+ `.test.ts`) — `createReasoningProvider`, the orchestration that ties the
  gate and the selection together behind one function anything wanting a reasoning provider actually
  calls; see the hard-stop section below for why this is where the structural guarantee actually lives.
- `src/profile-notes-tool.ts` (+ `.test.ts`) — `searchProfileNotes(profilesRoot, slug, query)`, the one
  safe, read-only tool (`09` §6's own table). A simple, case-insensitive substring search over every line
  of every note in `context/*.md`, built directly on Phase 6's existing `listNotes` — no new storage, no
  new approval concept, no RAG/embeddings (D8). Deliberately excludes `history.md`/`checklist.md`: both
  already reach the model unconditionally through the stable prefix (`payload.ts`), so this tool exists
  to let the model _re-find_ something specific mid-answer, not duplicate what it was already given.
- `package.json`/`tsdown.config.ts` — five new exported subpaths (`./provider-port`,
  `./confidential-policy`, `./reasoning-selection`, `./reasoning-session`, `./profile-notes-tool`),
  matching the established one-subpath-per-concern convention. Still zero runtime dependencies beyond
  Node builtins — no `zod`, no `electron`, no `@tanstack/ai` (that dependency is entirely
  `apps/desktop`'s own — see "The provider port's exact shape" below for why the pure package never
  touches TanStack AI's own types at all).

**`apps/desktop`, main process** (`src/main/ai/`, new directory):

- `gemini-sdk-types.ts` — a small, hand-written structural interface (`GeminiSdkClient`) covering exactly
  the slice of `@google/genai`'s real, current shape this app calls
  (`models.generateContentStream({model, contents, config})`), confirmed directly against the installed
  `@google/genai@2.21.0`'s own README and shipped `.d.ts` — never assumed. Kept as _our own_ type, not
  `import type {GoogleGenAI} from "@google/genai"`, specifically so a unit test can inject a fake object
  satisfying this exact shape without ever constructing a real client.
- `gemini-sdk-client.ts` — `createGeminiSdkClient(apiKey)`, the one place `new GoogleGenAI(...)` is ever
  called in production code. No test ever calls this function.
- `gemini-text-adapter.ts` (+ `.test.ts`) — `GeminiTextAdapter`, our own hand-written `@tanstack/ai`
  `TextAdapter` implementation. Implemented against `@tanstack/ai@0.53.0`'s real, current `TextAdapter`
  interface (`@tanstack/ai/adapters`, read directly from the installed package's own source — a
  considerably larger, more agentic SDK than the D9/D10-era one this repo's spec assumed; see "Judgment
  calls" for the scoping this made necessary) and against Google's real Gemini API SDK shape. Deliberately
  narrower than a general-purpose provider package: text streaming plus one tool-call shape, no structured
  output (`structuredOutput` rejects — this product never asks for schema-constrained output), no
  reasoning/thinking-token support, no video Interactions-API path. `chatStream` translates Gemini's real
  streamed response into `@tanstack/ai`'s real AG-UI event vocabulary (`RUN_STARTED`/`TEXT_MESSAGE_START`
  `/CONTENT/END`/`TOOL_CALL_START/ARGS/END`/`RUN_FINISHED`/`RUN_ERROR`) — every event shape confirmed by
  actually driving `@tanstack/ai`'s real `chat()` engine against it (see Evidence). Tool declarations are
  derived from `options.tools` on every call (the same array `chat()`'s own engine threads down to the
  adapter on a follow-up turn after executing a tool), converted via `@tanstack/ai`'s own exported
  `convertSchemaToJsonSchema` — never a hand-rolled schema converter.
- `gemini-provider.ts` (+ `.test.ts`) — `createGeminiProvider`, the concrete `ProviderPort`
  implementation. Wires `@tanstack/ai`'s real `chat()` to the real `GeminiTextAdapter` plus the one safe
  tool (defined once with Zod, per `09` §6's own instruction, via `@tanstack/ai`'s real `toolDefinition()`
  helper — `searchProfileNotesTool = toolDefinition({...}).server(execute)`), and translates `chat()`'s
  AG-UI event stream back into the pure port's own small event union. This is the one module in the whole
  app where AG-UI-shaped knowledge is intentionally contained — see "The provider port's exact shape"
  below.
- `credentials-store.ts` (+ `.test.ts`) — `CredentialsStore`, see its own headline-weight section below.
- `reasoning-provider.ts` (+ `.test.ts`) — `resolveReasoningProvider`, the real `apps/desktop`
  composition of `reasoning-session.ts`'s pure orchestration with real dependencies (the credentials
  store, the real Gemini SDK client/provider factories). The one function anything in `apps/desktop`
  should ever call to get a reasoning provider.
- `ask-session.ts` (+ `.test.ts`) — `runAsk`, the Ask orchestration proper: reads the profile, assembles
  the payload (`payload.ts`'s `assemblePayload`, stable prefix as `systemPrompt`, volatile suffix as the
  one user message, an attached screenshot's real bytes as an image content part when `imageRef` is
  given), resolves the reasoning provider, and streams its response — persisting exactly `09` §6's own
  four-step flow: no pending-answer event is ever written to the durable log; only a real, complete
  `done` gets persisted as one `ask` `SessionEvent`, once; a refusal, an error, or a mid-stream failure
  writes nothing.
- `prompt-caching-verification.test.ts` — ADR-0007's own procedure, made runnable; see its own section.

**`apps/desktop`, IPC** (`src/main/ipc/`):

- `ask.ipc.ts` (+ `.test.ts`) — `registerAskIpc`: `ask:ask` (invoke) kicks off `runAsk` in the background
  and returns `{askId}` immediately; every event `runAsk` yields is broadcast on `ask:chunk`, tagged with
  that id, to every window — the same "one broadcast channel, main owns delivery" shape
  `thread.ipc.ts` already established, not a direct Electron-channel subscription in a React component.
- `credentials.ipc.ts` — `registerCredentialsIpc`: `credentials:gemini-{has,set,clear}-key`. The renderer
  never receives the key back — `geminiHasKey()` is the only read this surface offers. No dedicated unit
  test (matches this codebase's own established precedent for a thin Electron-wrapper module whose real
  logic already has its own exhaustive tests — here, `credentials-store.test.ts`).
- `src/main/index.ts` (`bootstrap()`) — wires `CredentialsStore` (constructed with the _real_ `safeStorage`
  import — the only place in the app this happens), `registerCredentialsIpc`, and `registerAskIpc` (with
  `localReasoningAvailable: false` — the one, explicit, well-commented place that constant is set).

**`apps/desktop`, shared types:**

- `src/shared/types/ai.ts` — re-exports the two-axes types from the pure package (mirrors `thread.ts`'s
  own "already exactly what crosses the boundary" pattern).
- `src/shared/types/ask.ts` — `AskRequest`, `AskStreamEvent` (`ProviderStreamEvent`, re-exported unchanged,
  plus one more case the pure port has no concept of: `{type: "refused", reason}`, the confidential gate's
  own signal), `AskStartResult`.
- `ipc.ts`/`electron-api.ts`/`index.ts` — `askAsk`/`askChunk`/`credentialsGemini{Has,Set,Clear}Key`
  channels, `DesktopApi.ask`/`DesktopApi.credentials`.
- `settings.ts` — `AppSettings` gains `transcriptionMode`/`reasoningMode` (D14's two global preferences);
  `settings-store.ts`'s `sanitize()` extended with per-field fallback, matching every existing field's own
  shape; `settings.ipc.ts`'s `validate()` extended to accept patches for both.

**`apps/desktop`, renderer** (`src/renderer/src/features/ask/`, new directory):

- `use-ask.ts` (+ `.test.ts`) — the Ask feature's live/streaming state hook. Deliberately **not** a
  literal usage of `@tanstack/ai-react`'s `useChat()` — see "Judgment calls" for the full reasoning; this
  is the explicit `(or equivalent)` the task's own instruction names. Tracks `activeAskId` so a stale
  run's late-arriving chunk (or a chunk for a _different_ window's ask) is ignored.
- `ask-panel.tsx` (+ `.test.tsx`) — profile picker (reusing Phase 6's own `useProfiles()`), question input,
  streamed preview while `status === 'streaming'`, a refusal/error message otherwise. Mounted inside
  `LiveThreadPanel`, below the manual-screenshot control. On a real `done`, this panel's own transient
  preview is irrelevant almost immediately — `runAsk` has already appended the completed `ask` event and
  broadcast it exactly like a manual screenshot does, so the real answer appears in `<ThreadView>` via
  the _existing_, untouched `useThreadEvents()` broadcast subscription; this phase changes nothing about
  how Phase 7's thread renders an `ask` row.
- `src/renderer/src/features/settings/settings-page.tsx` — a new Card: the two-axes selects (both options
  shown, the not-yet-functional ones honestly labelled "not built yet"), and Gemini API key
  management (`geminiHasKey`/`geminiSetKey`/`geminiClearKey`, no key ever reads back).
- `src/renderer/src/app/settings-context.tsx` — `setTranscriptionMode`/`setReasoningMode`, matching every
  other setter's own shape.
- `src/renderer/src/test/fake-api.ts` — `ask`/`credentials` fake surfaces (`askEvents` auto-delivered via
  `setTimeout` — not `queueMicrotask`, see "Judgment calls" for why that distinction mattered — plus a
  manual `emitAskChunk` for finer control), `geminiHasKey` seed.

**`apps/desktop`, e2e:**

- `e2e/credentials-safe-storage.spec.ts` — see the headline-weight section below.

**`packages/i18n/messages/{en,es}.json`** — a new `ask.*` namespace, `settings.transcriptionMode*`
`/reasoningMode*`/`geminiApiKey*`/`reasoningSection*` keys, both locales, per ADR-0004.

### The provider port's exact shape, and how "provider change without touching memory logic" is real

`09` §6's own words: "`sendToProvider` as an injected function. That single seam is what lets the
provider change without touching the memory logic." The port (`provider-port.ts`) is deliberately **not**
typed against `@tanstack/ai`'s own AG-UI event shapes, or against Gemini's response shape — it is a small,
product-owned union (`text-delta`/`tool-call`/`tool-result`/`done`/`error`). This is what makes the claim
literally true rather than aspirational: `ask-session.ts` (the "memory logic" — payload assembly, what
gets persisted) only ever imports from `@invisible-assistant/overlay-core/provider-port` and
`@invisible-assistant/overlay-core/reasoning-session`; it has zero imports of `@tanstack/ai` or
`@google/genai` anywhere in its own file, confirmed by reading it. All AG-UI-shaped knowledge is
contained in exactly one module, `gemini-provider.ts`'s `sendToProvider` implementation, which translates
`chat()`'s real event stream into the port's own shape. A future non-Gemini, non-TanStack-AI adapter
(local llama, Phase 11; a different cloud provider) only ever means writing a new file implementing
`ProviderPort` — nothing that calls `sendToProvider` changes, and nothing in `packages/overlay-core`
needs to import a specific SDK's types at all, keeping that package's own "zero runtime dependencies
beyond Node builtins" invariant (Phase 5's own exit criterion) intact even after this phase's additions.

One real subtlety this uncovered empirically, not assumed: a tool-calling run emits one
`RUN_STARTED`/`RUN_FINISHED` pair **per turn** (one before the tool call, one after `chat()`'s agent loop
re-invokes the adapter with the tool's result appended) — `gemini-provider.ts`'s `sendToProvider` does
not return on the first `RUN_FINISHED` (an earlier draft did, and `gemini-provider.test.ts`'s tool-call
test caught the resulting empty final answer immediately); it accumulates across the whole stream and
only yields `done` once the underlying `chat()` iterable itself naturally ends. `RUN_ERROR`, by contrast,
genuinely is a whole-run terminal, so it does return immediately.

### The confidential hard stop, wired to be structurally unbypassable

D13, quoted directly: "even though the audio never leaves the Mac, the transcript does travel to the
provider on every call. For a confidential meeting that is real exposure... a privacy guarantee that
degrades quietly is not a guarantee." The mechanism, in `confidential-policy.ts`:

- `resolveReasoningAccess({confidential, localReasoningAvailable})` is the **only** function in the
  codebase that can produce a `ReasoningAccessToken`. The token's brand is a real runtime `Symbol`
  (`Symbol("reasoningAccessToken")`, not merely a `declare const ...: unique symbol` type-only
  declaration — the first attempt used the type-only form and every test using the token at runtime threw
  `ReferenceError: reasoningAccessTokenBrand is not defined`, since a type-only symbol has no runtime
  value to use as a computed property key; fixed to a real `Symbol()` once, kept as a module-private,
  never-exported binding).
- `reasoning-session.ts`'s `createReasoningProvider` is the orchestration: it calls
  `resolveReasoningAccess` first, unconditionally, and only if `access.allowed` does it ever call
  `deps.buildGeminiPort(access.token, modelId)` — the **one** place in the whole codebase a concrete
  Gemini `ProviderPort` is ever constructed. A confidential profile with no local reasoning available
  (today: every confidential profile, since Phase 11 doesn't exist) returns `{ok: false, reason}` before
  that line is ever reached.
- `apps/desktop/src/main/ai/reasoning-provider.ts`'s `resolveReasoningProvider` supplies the _real_
  `buildGeminiPort` (constructing the real `GoogleGenAI` client and the real `ProviderPort`) as that same
  parameter — so the guarantee holds all the way to the real app, not just inside the pure package.

**Two independent, isolated tests prove this is structural, not "usually checked":**
`packages/overlay-core/src/reasoning-session.test.ts`'s "refuses a confidential profile... and NEVER
constructs the adapter" case passes a `vi.fn()` spy as `buildGeminiPort` and asserts it was never called
— not that its result was discarded, that it was never invoked at all.
`apps/desktop/src/main/ai/reasoning-provider.test.ts`'s equivalent case goes one level further: it
`vi.mock()`s the _real_ `./gemini-sdk-client` and `./gemini-provider` modules and asserts
`createGeminiSdkClient`/`createGeminiProvider` — the actual functions that would reach a real network
path — are never called for a confidential profile. Both are pasted in full below.

### `safeStorage` — this phase's one fully, honestly demonstrated piece

`CredentialsStore` (`apps/desktop/src/main/ai/credentials-store.ts`) takes `safeStorage` as an injected
dependency (`SafeStorageLike`, this codebase's established "take dependencies as parameters" pattern) for
a concrete reason: `safeStorage` only works from inside a real, running Electron process — a plain
`vitest` unit test importing `electron` directly gets the CLI-stub export, not the real native binding.
Two tiers of evidence, both real:

1. **`credentials-store.test.ts`** (8 tests) — a deliberately, obviously fake `SafeStorageLike` (a
   reversible byte-rotation, labelled `FAKE:` in its own output so a test reading the raw encrypted bytes
   can assert they're neither the plaintext _nor_ anything the fake didn't produce) proves this module's
   own file-handling logic: round-trip, "the on-disk file never contains the plaintext value" (asserted
   directly against the raw JSON on disk, not just against `decryptString`'s return value), atomic
   write-then-rename (a crash-mid-write test, the same discipline every prior phase's own atomic-write
   primitive uses), corrupt-file recovery, and — importantly — "refuses to store a key at all when OS-level
   encryption is unavailable, never falls back to plaintext."
2. **`e2e/credentials-safe-storage.spec.ts`** (2 tests) — the real thing. Launches the actual built app
   (`out/main/index.js`, the same binary `test:e2e` drives) via Playwright's `_electron`, and:
   - Test 1 calls the **real** `safeStorage.isEncryptionAvailable()`/`encryptString`/`decryptString` from
     inside the real main process (`app.evaluate`) with a fake credential string, and asserts the
     decrypted value matches and the encrypted bytes never contain the plaintext substring.
   - Test 2 drives the **real** `CredentialsStore` through this app's **real** preload bridge → real IPC →
     real `credentials.json` on disk, reading that file back from the test's own process (the same
     `--user-data-dir` `electron.launch()` was given, which is exactly what `app.getPath("userData")`
     resolves to inside the main process too) and asserting the plaintext key genuinely never appears in
     it, before clearing it and confirming it's gone.
   - Both ran for real, in this environment, and **both passed** — see Evidence. If
     `safeStorage.isEncryptionAvailable()` had reported `false` here (no OS keychain reachable, the kind
     of environment wall Phase 2/4 hit for window compositing/focus and TCC dialogs), both tests were
     written to report that honestly via `test.skip` with the real reported value rather than fabricate a
     pass — that branch was written, but never exercised, because encryption genuinely was available here.

Two real Playwright/Electron gotchas surfaced building this, both fixed and recorded in the file's own
comments: `app.evaluate`'s callback runs in an isolated eval context with **neither** `require` **nor a
working dynamic `import()`** — both throw there, even though it genuinely is the real main process (first
attempt used `require`, got `ReferenceError: require is not defined`; second attempt used
`await import(...)`, got `TypeError: A dynamic import callback was not specified`); the file-read step
was rewritten to run in the _test's own_ Node process instead, using the already-known `userDataDir`
rather than asking the sandboxed main-process eval to resolve it.

### The two independent axes — scoping note (D14)

`transcription: 'local-whisper' | 'gemini-live'` and `reasoning: 'gemini' | 'local-llama'` are two
separate global preferences (`AppSettings.transcriptionMode`/`reasoningMode`), plus D12's per-profile
`model:` override within whichever concrete Gemini model the reasoning axis resolves to. **Neither local
Whisper nor local llama exist as working engines in this build** — Phase 11 is blocked on the unresolved
O1 binary-hosting decision. This phase adds the _preference/selection shape_ and the resolution logic
(`reasoning-selection.ts`, fully pure and tested now) and a real, honest Settings UI (both options listed,
the non-Gemini ones explicitly labelled "not built yet" in both locales) — not a working local engine.
`resolveReasoningMode`'s D13/D14 forcing rule (`confidential` always resolves to `local-llama`) is real
and tested; its practical effect _today_ is that every confidential profile's Ask is refused for privacy
by `resolveReasoningAccess` before the mode-forcing rule is even reached — `reasoning-session.test.ts`'s
own "would allow... but still refuses today because local-llama itself isn't built yet" case exists
specifically to keep these two, structurally distinct refusal reasons (privacy vs. not-yet-implemented)
honestly separate in the code, so a future Phase 11 UI can tell them apart.

### ADR-0007 — the verification procedure, real and runnable, not run

`apps/desktop/src/main/ai/prompt-caching-verification.test.ts` implements ADR-0007's own procedure
exactly: a stable prefix built well over Gemini's documented ~1,024-token implicit-caching minimum
(re-derive that figure against Google's current docs before trusting the test's own multiplier — its own
comment says so explicitly), two real calls with the same stable prefix and different volatile suffixes,
for **both** placements ADR-0007 names (the prefix as `systemInstruction` — this payload contract's own
default — and, as ADR-0007's own documented fallback, the prefix folded into the first `user` message
instead), reading `cachedContentTokenCount` off each pair's second call's `usageMetadata` and printing it
plainly so a human can copy the real numbers straight into `docs/progress.md`/ADR-0007's own status line.
`describe.skipIf(!process.env.GEMINI_API_KEY)` gates the whole block — confirmed empirically that with no
key set, both tests report **skipped**, not attempted, not a silent pass. A human with a real key runs it
with one command: `GEMINI_API_KEY=... bun run test:prompt-caching` (from `apps/desktop`) — no re-design,
no re-reading this section, just supplying the one thing this environment doesn't have. **This has not
been run.** No cost or latency claim appears anywhere in this phase's own documentation as a result — the
exact discipline ADR-0007 itself requires.

### Evidence

All eleven items the task's own instructions require, run for real, output pasted (trimmed only where
noted — full transcripts are reproducible by re-running the exact commands below).

1. **`bun run check-types` (root)** — clean, `11 successful, 11 total` (Turbo), across every workspace
   package/app including `@invisible-assistant/overlay-core` and `desktop`.
2. **`bun run lint` (root, `oxlint --deny-warnings`)** — `Found 0 warnings and 0 errors` on 350 files.
3. **Standalone: `cd packages/overlay-core && bun run test`** — `Test Files 24 passed (24)` /
   `Tests 340 passed (340)` (28 new since Phase 7's own count of 312: `provider-port.test.ts` 4,
   `confidential-policy.test.ts` 5, `reasoning-selection.test.ts` 8, `reasoning-session.test.ts` 6,
   `profile-notes-tool.test.ts` 5). Nothing else running.
4. **`cd apps/desktop && bun run build`** — `electron-vite build` succeeds: main **534.44 kB** (up from
   Phase 7's 236.66 kB — `@tanstack/ai` and its own dependencies are now genuinely bundled in, per the
   headline finding above, not merely installed), preload 12.12 kB, renderer 0.73 kB HTML + 18.34 kB CSS
   - 770.38 kB JS.
5. **`bun run test` (root)** — `Tasks: 7 successful, 7 total`; `desktop:test` —
   `Test Files 46 passed | 1 skipped (47)` / `Tests 297 passed | 2 skipped (299)` (39 new test-file tests
   since Phase 7's own count of 258, across `ask-session.test.ts`, `ask.ipc.test.ts`,
   `credentials-store.test.ts`, `gemini-provider.test.ts`, `gemini-text-adapter.test.ts`,
   `reasoning-provider.test.ts`, `use-ask.test.ts`, `ask-panel.test.tsx`, plus new cases in
   `settings-store.test.ts`/`settings-page.test.tsx`; the 2 skipped are `prompt-caching-verification.test.ts`'s
   two `GEMINI_API_KEY`-gated cases, correctly skipped, not attempted).
6. **`bun run verify` (root)** — real exit code `0` (checked via `$?`): lint clean, `oxfmt --check` clean
   (after one real `oxfmt --write .` pass — 24 files needed reformatting, all whitespace/wrapping, no
   semantic changes), check-types clean, full test suite green as in (5).
7. **The confidential hard-stop test, isolated** —
   `cd packages/overlay-core && bunx vitest run src/confidential-policy.test.ts src/reasoning-session.test.ts --reporter=verbose`:

   ```
   ✓ confidential-policy (N6 / D13 — the confidential hard stop) > refuses a confidential profile when no local reasoning is available (this build, always, today)
   ✓ confidential-policy (N6 / D13 — the confidential hard stop) > allows a non-confidential profile even when local reasoning is unavailable
   ✓ confidential-policy (N6 / D13 — the confidential hard stop) > allows a confidential profile once local reasoning genuinely becomes available (Phase 11's future case)
   ✓ confidential-policy (N6 / D13 — the confidential hard stop) > allows a non-confidential profile when local reasoning is available too
   ✓ confidential-policy (N6 / D13 — the confidential hard stop) > the token carries which decision produced it, for the adapter's own logging
   ✓ reasoning-session — the confidential hard stop, wired end to end (Phase 8) > refuses a confidential profile with no local reasoning available, and NEVER constructs the adapter
   ✓ reasoning-session ... > refuses every confidential profile in THIS build regardless of the global reasoning preference
   ✓ reasoning-session ... > allows a non-confidential profile and constructs the adapter exactly once, with the resolved model id
   ✓ reasoning-session ... > falls back to the shipped default model id when the profile has no override
   ✓ reasoning-session ... > refuses (without constructing anything) when the global preference resolves to local-llama for a non-confidential profile, since Phase 11 does not exist yet
   ✓ reasoning-session ... > would allow a confidential profile once local reasoning is genuinely available (Phase 11's future case) — but still refuses today because local-llama itself isn't built yet

   Test Files  2 passed (2)
        Tests  11 passed (11)
   ```

   Plus, at the real `apps/desktop` composition level —
   `cd apps/desktop && bunx vitest run src/main/ai/reasoning-provider.test.ts --reporter=verbose`:

   ```
   ✓ resolveReasoningProvider — the confidential hard stop, at the real apps/desktop composition level > refuses a confidential profile and NEVER constructs the real Gemini SDK client or provider
   ✓ resolveReasoningProvider ... > allows a non-confidential profile and constructs the real client/provider with the stored key
   ✓ resolveReasoningProvider ... > when no API key is stored yet, still constructs a port (never throws) but that port immediately reports a clear error

   Test Files  1 passed (1)
        Tests  3 passed (3)
   ```

8. **The `safeStorage` round-trip test, isolated — this phase's headline finding, given equal weight.**
   Unit tier: `cd apps/desktop && bunx vitest run src/main/ai/credentials-store.test.ts --reporter=verbose`
   — `Test Files 1 passed (1)` / `Tests 8 passed (8)`, including "the on-disk file never contains the
   plaintext credential value" and "refuses to store a key at all when OS-level encryption is
   unavailable — never falls back to plaintext." Real, end-to-end tier (built app, real OS keychain,
   real IPC): `cd apps/desktop && bun run build && bunx playwright test e2e/credentials-safe-storage.spec.ts --reporter=list`:

   ```
   Running 2 tests using 1 worker

     ✓  1 e2e/credentials-safe-storage.spec.ts:38:7 › safeStorage — credentials in safeStorage, never plaintext on disk › the raw safeStorage API: encrypt/decrypt round-trips a real credential string (716ms)
     ✓  2 e2e/credentials-safe-storage.spec.ts:75:7 › safeStorage — credentials in safeStorage, never plaintext on disk › the real CredentialsStore, via this app's real IPC surface: round-trips a credential, and credentials.json on disk never contains its plaintext (571ms)

     2 passed (1.5s)
   ```

   Both real, both passed, no gate, no skip — `safeStorage.isEncryptionAvailable()` genuinely reported
   `true` in this environment.

9. **The mock-adapter tool-call test, isolated** —
   `cd apps/desktop && bunx vitest run src/main/ai/gemini-text-adapter.test.ts src/main/ai/gemini-provider.test.ts --reporter=verbose`
   — `Test Files 2 passed (2)` / `Tests 6 passed (6)`, including
   `"round-trips a real tool call through chat()'s own agent loop — the one safe tool's execute function actually runs"`
   (drives the real `@tanstack/ai` `chat()` engine with a scripted two-call Gemini SDK fake; asserts the
   real `searchProfileNotes` tool's `execute` function actually ran with the model's real arguments, and
   that the second Gemini call's `contents` genuinely carried a `functionResponse`) and
   `"proves the tool-call round trip end to end: a scripted response that requests searchProfileNotes is actually invoked, and the real note content comes back"`
   (the same round trip through the pure `ProviderPort`, with a real note file on a real temp profile —
   the tool's returned snippet is asserted to contain the literal on-disk note content, not a stub).
10. **`cd apps/desktop && bun run test:e2e`** (Phase 1's smoke test) — **1 passed**, against the real
    built app with every new Phase 8 subsystem wired into `bootstrap()`. This is also, incidentally, the
    test that caught the ESM/CJS packaging bug above: it timed out (30s) before the
    `externalizeDepsPlugin({exclude})` fix (the app was throwing `ERR_PACKAGE_PATH_NOT_EXPORTED` on
    `require("@tanstack/ai")` before ever showing a window) and passes cleanly (855ms) after it.
    `test:e2e:overlay` (Phase 2's suite, run for regression purposes) — **2 passed, 4 skipped**, unchanged
    from every prior phase's own documented result in this environment (steps 1a/4a pass for real; steps
    1b/2/3/4b skip on the same documented capture-pipeline/window-activation constraint, not a Phase 8
    regression — this phase never touched the overlay window).
11. **`git status`** — clean of anything unintended immediately before committing (checked, see the
    "Clean-room confirmation" section below for the full account of what is and isn't in it).

### Exact TanStack AI package names and versions, and how they were confirmed

Per the task's own instruction (matching Phase 3's own rigor for `@tanstack/react-hotkeys`): fetched
directly from the npm registry (`curl https://registry.npmjs.org/@tanstack/ai` etc. — real HTTP to the
public npm registry, not a provider network call, and explicitly permitted the same way every prior
phase's use of `electronjs.org`/`tanstack.com` was), never assumed or guessed:

| Package               | Confirmed current version                                                                 | Installed / pinned?                                                                                                                                                                                                                                                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@tanstack/ai`        | `0.53.0`                                                                                  | **Yes** — `apps/desktop/package.json#dependencies`, exact, no caret (this repo's established pre-1.0 pin convention). Real, current package name confirmed (`dist-tags.latest`).                                                                                                                                                                                   |
| `@tanstack/ai-react`  | `0.24.0` (peer-depends on `@tanstack/ai@^0.53.0` — self-consistent with the number above) | **No** — confirmed real and current, not installed. See "Judgment calls" for the full reasoning: this phase's renderer hook is a deliberate `useChat()` **equivalent**, the explicit escape hatch the task's own instructions name, over forcing this product's genuinely simpler v1 needs through AG-UI's much larger durable-run/interrupt/MCP protocol surface. |
| `@tanstack/ai-client` | `0.31.0` (dependency of `@tanstack/ai-react@0.24.0`, itself `^0.31.0` — consistent)       | **No**, for the same reason — its own package description flags it as "renderer/preload boundary only if needed" per the task's own design guidance, and it was not needed once `use-ask.ts` was built directly over the typed IPC boundary instead.                                                                                                               |

Additionally pinned, confirmed the same way: `@google/genai` — `^2.21.0` in `dependencies` (caret, not
exact: this repository's normal convention for a post-1.0 package absent a specific reason for an exact
pin, and `^2.21.0` already satisfies the SDK's own README warning to "pin the SDK version to `< 3.0.0`"
before its documented breaking Automatic-Function-Calling change in 3.0).

### Judgment calls made this phase

- **The provider port's exact shape: a small, product-owned event union, never AG-UI-typed.** Already
  covered in full above ("The provider port's exact shape" section) — restated here because it is the
  single most consequential design decision this phase made, and the task explicitly asks for it by name.
- **`@tanstack/ai-react`'s `useChat()` is NOT used literally; `use-ask.ts` is a hand-written equivalent.**
  The task's own wording — "`@tanstack/ai-react`'s `useChat()` (**or equivalent**)" — names this exact
  escape hatch. Reasoning, in full: `useChat()` structurally expects its transport (a
  `ConnectionAdapter`) to hand back real AG-UI `StreamChunk`s; the pure `ProviderPort`'s own event union is
  deliberately _not_ AG-UI-shaped (see above), so wiring `useChat()` for real would mean either (a)
  re-synthesizing a minimal-but-real AG-UI stream at the IPC boundary from the port's simple events (a
  second, non-trivial translation, on top of the one already done inside `gemini-provider.ts`, adding a
  second place a subtle AG-UI-shape bug could hide with zero live-model testing available to catch it), or
  (b) making the _port itself_ AG-UI-shaped (defeating the whole point of "provider change without
  touching memory logic," since AG-UI is TanStack's own protocol, not a provider-neutral one). `useChat()`'s
  real implementation is also built around a durable-run/reconnect/hydrate/interrupt protocol this
  product's v1 explicitly excludes (external durable-thread persistence, MCP, interrupts, autonomous
  agents — all named "explicitly out of scope" by this very phase's own deliverable list). Given zero
  live-key testing was possible either way, the lower-risk, fully-self-tested choice was a small,
  hand-written hook (`use-ask.ts`) with the same _ergonomics_ `useChat()` offers (streaming text,
  tool-call visibility, terminal done/error state) over the port's own simple, fully-controlled contract.
  `@tanstack/ai-react`/`@tanstack/ai-client` were still verified (name + exact current version, from the
  npm registry directly) and are recorded above, per the task's own instruction to do so regardless.
- **`@tanstack/ai` genuinely wired and exercised in the main process, not merely installed.** `chat()` and
  `toolDefinition()` are both called for real, and both are proven against the real, installed 0.53.0
  engine (not a stub of it) — see the tool-call round-trip evidence above. "Adapter integration tests as
  the upgrade gate" (the spec's own phrase) is literally what `gemini-text-adapter.test.ts` is: the exact
  suite a future `@tanstack/ai` version bump should re-run before trusting the upgrade.
- **`electron.vite.config.ts`'s `externalizeDepsPlugin({exclude: ["@tanstack/ai"]})`.** Covered in full in
  "The headline finding" above — an empirical, load-bearing packaging fix, not a style preference.
- **The safeStorage token brand needs a real runtime `Symbol()`, not a type-only `unique symbol`
  declaration.** `declare const x: unique symbol` is type-only — using it as a computed property key at
  _runtime_ throws `ReferenceError`, caught immediately by this phase's own first test run (all pure
  package tests failed identically until fixed). `confidential-policy.ts` now uses a real
  `const reasoningAccessTokenBrand = Symbol(...)`, module-private, never exported — the runtime value and
  the structural-typing guarantee (no other module can produce this exact type without an explicit,
  visible `as` cast) both hold simultaneously.
- **`Ask` has no new global shortcut.** `09` §8's own shortcut table lists "Ask / capture screen" as one
  dual-purpose `Cmd/Ctrl+Enter` binding whose "Ask" half is described as "starts a session from the home
  screen" — i.e., it is about _session start_ (Phase 9's own concept, not built yet), not about submitting
  a question via keyboard shortcut. Phase 7's own "PHASE 8/9 SEAM" comment in `bootstrap()`'s
  `captureScreenshot` handler is exactly where a future session-start branch belongs; this phase
  deliberately does not touch it, and Ask is reached purely through the new UI panel — consistent with
  every other phase's own discipline of not inventing a feature the spec doesn't actually describe for
  this exact seam.
- **The Ask fake (`fake-api.ts`) delivers scripted events via `setTimeout`, not `queueMicrotask`.** Found
  empirically, not assumed: a `queueMicrotask` call made _inside_ an async function's own synchronous body
  is enqueued _before_ the caller's `.then()` reaction on that function's returned promise (which can only
  be enqueued once the function has already returned) — so the fake's chunk delivery was running before
  `use-ask.ts` had recorded the real `askId` to accept it, silently dropping every event. Five of seven
  `use-ask.test.ts` cases failed on the first run with this bug, all passed once fixed to `setTimeout`
  (also a more faithful stand-in for real IPC timing, which is never same-tick).
- **`readScreenshotAsDataUrl` is injected into `ask-session.ts`, not imported directly.** Keeps `runAsk`
  fully unit-testable with a fake (`ask-session.test.ts`'s own "attaches a real screenshot's bytes..."
  case), matching this app's established "take dependencies as parameters" convention rather than
  reaching into `screenshot-store.ts` (an Electron-adjacent module) directly from a function this phase
  wanted testable with zero Electron present.
- **Playwright's `app.evaluate` sandbox has neither `require` nor a working dynamic `import()`.** Found
  empirically while building the safeStorage e2e test (see its own section above) — the fix was to read
  the on-disk file from the test's own Node process instead, using the already-known `userDataDir`, rather
  than fighting the sandboxed eval context further.

### Not yet exercised

- **The literal live network round-trip.** Everything short of the actual model call is demonstrated —
  payload reaches the adapter correctly (asserted via a fake SDK client seeing the exact request shape,
  including the real assembled stable prefix/volatile suffix), the adapter's response streams correctly
  back through IPC to `use-ask.ts`'s own accumulated state (asserted end to end in `ask-panel.test.tsx`),
  the confidential-profile refusal genuinely blocks before any adapter is even constructed (proven at both
  the pure-package and the real-composition level). A real `GEMINI_API_KEY` and a human running the app is
  the natural next step, the same class of gap Phase 2's window compositing and Phase 4's system-audio
  capture already recorded and asked a human to close.
- **ADR-0007's actual cached/not-cached result.** The verification procedure is real, runnable, and
  gated — see its own section. **Not run.** No cost/latency number is asserted anywhere as a consequence.
- **Local Whisper / local llama actually running.** Phase 11, blocked on O1, unchanged by this phase. The
  two-axes _preference shape_ and _selection logic_ this phase adds is the real, tested groundwork Phase
  11 needs; nothing about an actual local engine exists yet.
- **A second cloud provider, or Groq/OpenAI/Anthropic adapters.** Explicitly out of this phase's own scope
  (`09` §6: "add Groq/OpenAI/Anthropic only when a profile or product need requires them") — the pure
  port's own design (see above) is what makes adding one later a new adapter file, not a redesign.
- **Windows/Linux.** Nothing new in this phase reads `process.platform` (the pure package's own
  `no-electron-dependency.test.ts` already asserts no new file does); the main-process/IPC/renderer code
  added this phase has no platform-specific branch either, so this phase carries forward no new
  platform-specific gap beyond what every prior phase already recorded (no hardware in this environment,
  since Phase 0).
- **Real multi-window Ask concurrency.** `use-ask.ts`'s `activeAskId` tracking handles one in-flight Ask
  per window correctly (tested); two genuinely separate windows each running their own Ask simultaneously
  was not exercised against a real second `BrowserWindow` — the same class of "this automated environment
  cannot exercise real interactive multi-window behaviour" gap Phase 6's own entry already recorded for
  profile-editor concurrency.

### Clean-room confirmation

`cheating-daddy-cris/{src,test,tools}` were never opened at any point in this phase — not read, listed,
grepped, or searched, including git history. The only files opened from `cheating-daddy-cris` were
`documentation/09-reimplementation-reference.md`'s "## 6. Providers, modes and the privacy model" section
(read in full, per the task's own instruction, no other section) and `documentation/03-decisions.md`'s D9,
D10, D12, D13, D14, D20 (each read in full), both via `Read`, never copied verbatim — every module above
is freshly authored TypeScript against real vendor documentation (`@tanstack/ai`'s and `@google/genai`'s
own installed source/README, and the npm registry directly for version confirmation), never against the
old repository's implementation. This phase's design/implementation choices were made by reading the
_real, current_ `@tanstack/ai@0.53.0` and `@google/genai@2.21.0` packages' own shipped TypeScript source
directly (their `node_modules` copies, fetched via a normal `bun add` into a disposable scratch directory
outside this repository, never through the off-limits old repo) — this is the same "official vendor
documentation" permitted-input category ADR-0002 names for Electron's own docs, applied here to these two
SDKs, and it is why several of this phase's findings (the `TOOL_CALL_END` event's actual public fields,
the ESM-only `exports` map, the per-turn `RUN_STARTED`/`RUN_FINISHED` pairing) are empirically confirmed
rather than assumed from the reference doc's own, considerably older-vintage description of TanStack AI
(D10 itself is dated against `@tanstack/ai@0.49.1`; this phase pins `0.53.0`, a materially larger and more
agentic SDK than D9/D10's own description assumed — AG-UI protocol, interrupts, MCP, sandboxes, durable
streams — none of which this phase's own scope uses, per the plan's own "explicitly out of scope" list).

`git status` immediately before committing was clean of anything unintended: every modified/untracked
file listed above is a deliberate part of this phase's own deliverables; no stray `docs/briefings/`,
`docs/design/`, or `docs/specs/*-design.md` files were created (the task's own explicit warning, checked
directly) — the pre-existing `docs/specs/2026-07-13-design-tokens-package-design.md` predates this phase
and was not touched.

---

## Phase 9 — Persistence and the post-session loop

**Date:** 2026-09-04
**Status:** exit criteria demonstrated for every slice this environment can honestly demonstrate. The
digest call is built for real, through Phase 8's provider port, and tested exclusively against a
mocked/scripted provider response — **never a real network call**, per this phase's own carried-forward
central constraint (there is no `GEMINI_API_KEY` anywhere in this environment). Everything else about
the persistence/post-session loop — the per-session folder, the transcript, the digest orchestration and
its pending-mark/attempt-cap/refusal state machine, history.md trimming, the detached-close/resume-on-
launch behaviour, and the History view — is fully real and tested, with no gate at all.

### Branch note

The exact worktree/branch-name conflict Phases 3, 5, 6 and 7 each hit and documented recurred here:
`phase-9-persistence` (based on `phase-8-reasoning`'s tip, commit `62f251e`) was already checked out in
the sibling main checkout. A new local branch, `phase-9-persistence-work`, was created at that exact
commit (`git checkout -b phase-9-persistence-work 62f251e`) — content-wise indistinguishable from
continuing directly on `phase-9-persistence`.

### Scope, decided before writing any code

Per the task's own explicit instruction, four judgment calls were made up front rather than discovered
mid-implementation:

1. **What "close a session" means in this build, today.** There is still no real live-capture-driven
   session lifecycle (no VAD, no audio wiring — that is Phase 4/5/8/11 territory this phase does not
   touch). The honest trigger this phase builds is a pair of explicit UI actions in the Overlay tab —
   `SessionControls`'s "Start session" (with a profile picker, reusing Phase 6's `useProfiles()` exactly
   the way `AskPanel` already does) and "Close session" — alongside the existing manual-screenshot
   button, matching the task's own suggested shape. **Why a "Start" action too, when only "close" was
   named as required:** every session in this build belongs to exactly one profile (D17's own post-
   session loop: the digest is appended to _that profile's_ `history.md`), so a session cannot be created
   at all without a profile decision made somewhere — an explicit "Start" action with a profile picker is
   the minimal, honest way to make that decision real rather than inventing an implicit "current profile"
   setting nobody asked for. `Cmd/Ctrl+Enter`'s own Phase 7/8 "seam" comment in `bootstrap()` is
   deliberately left untouched (still screenshot-capture only) — rewiring a global shortcut with no room
   for a profile picker to also mean "start a session" would be inventing product behaviour the spec
   doesn't describe for that exact key, the same discipline every prior phase applied to that seam.
2. **The session-folder layout (D26).** `<sessionsRoot>/<sessionId>/` (`sessionsRoot` = `userData/sessions`,
   matching every existing top-level store's own pattern) holding `session.json` (metadata, written
   atomically via `atomic-file.ts`'s `writeAtomicRevisioned`, expectedRevision `null` on create — the
   same primitive `profile.ts` already uses for `profile.md`), `events.jsonl` (append-only, `event-log.ts`
   unchanged, just re-rooted per session instead of Phase 7's one placeholder file), and `transcript.md`
   (regenerated and rewritten, write-then-rename, on every close — see `transcript-md.ts` below).
   `sessionId` is `<ISO-8601 startedAt, `:`/`.`->`-`>-<random hex token>` — sortable and collision-
   resistant, mirroring `screenshot-ref.ts`'s own timestamp+token filename scheme. Screenshots move
   _inside_ each session's own folder too (`<sessionId>/screenshots/`), resolving the exact question
   Phase 7's own progress entry flagged explicitly for this phase ("Phase 9 must decide how this
   relative-ref scheme maps onto its real per-session folder layout") — and because `imageRef` was always
   kept genuinely relative (never absolute), this re-rooting needed zero changes to `screenshot-ref.ts`
   itself, exactly as that entry predicted.
3. **The digest pending-mark / attempt-cap / refusal mechanism (D24).** `SessionDigestState` is an
   explicit `{status, attempts, lastError?, completedAt?}` on `session.json`, with five statuses:
   `not-started` (never closed), `pending` (marked the instant `closeSession` runs, _before_ any model
   call — the exact D24 mark a crash mid-digest leaves behind), `complete`, `failed` (the attempt cap,
   D24: 3, was reached on a genuine error — terminal for the automatic resume path only), and `refused`
   — see judgment call 4. Attempts increment inside `runSessionDigest` itself, immediately before the
   provider call, so a crash between the increment and the call landing costs at most one attempt, never
   an untracked retry loop.
4. **`refused` is a fifth status, deliberately distinct from `failed`'s attempt-cap accounting.** A
   confidential profile's digest refusal (via the reused `resolveReasoningAccess` gate) is an instant,
   local, no-network decision that will refuse _identically_ on every future attempt until Phase 11 adds
   real local reasoning — folding it into `failed`'s "retry up to 3 times, then give up" semantics would
   either waste three pointless local checks before going terminal, or (worse) make a privacy refusal
   look, in the UI, exactly like a transient network failure worth a manual retry. `refused` is terminal
   on the very first attempt and is never picked up by the automatic resume scan — this is a real
   behavioural distinction from `failed`, not just cosmetic, documented directly in `session-store.ts`'s
   `DigestStatus` doc comment. (A manual "Generate summary" retry, D24's own "way back" language, can
   still reset either terminal state — see `SessionManager.generateDigest` below.)

### Where things live — what was built

**`packages/overlay-core`** (pure, no Electron — the existing `no-electron-dependency.test.ts` scan
already covers every new file below):

- `src/session-store.ts` (+ 19 tests) — session-as-folder (D26): `createSession`, `appendSessionEvent`/
  `readSessionEvents` (thin wrappers over Phase 5's unchanged `event-log.ts`), `readSessionMetadata`,
  `updateSessionMetadata` (a small read-modify-write retry loop against `RevisionMismatchError` — see
  its own doc comment for why this is defensive robustness, not a real concurrency requirement, unlike
  `history.md`'s genuinely concurrent writer below), `closeSession` (stamps `endedAt`, marks the digest
  `pending`, regenerates+writes `transcript.md` — guards against closing an already-closed session, which
  would otherwise silently reset a completed digest back to `pending`), `resetSessionDigestForRetry`
  (D24's manual "way back"), `listSessions` (newest first — the History view's own list and the
  resume-scan's source), `regenerateTranscript`/`readTranscript`, and a guarded `deleteSession` (mirrors
  `profile.ts`'s `deleteProfile` guard, added defensively — this codebase never leaves a delete path
  unguarded once it exists, even though this phase's own deliverables didn't name deletion).
- `src/transcript-md.ts` (+ 7 tests) — `renderTranscriptMarkdown`: a pure function from the full event
  array (every kind — speech, screenshots, asks, checklist) to readable Markdown, sorted by `t`
  defensively, echo-flagged turns shown inline (never silently dropped, D23). Always derived; no code
  path anywhere reads `transcript.md` back as a source of truth for anything (`session-store.ts`'s
  `closeSession`/`regenerateTranscript` are its only two callers, both write-only).
- `src/digest.ts` (+ 13 tests) — D17's post-session loop: `buildDigestTranscript` (speech-only, echo-
  excluded — deliberately separate from `transcript-md.ts`'s full human-facing rendering, since the
  digest prompt has no use for screenshot/ask/checklist rows), `DIGEST_INSTRUCTIONS` (agreements / open
  items / names and roles / figures and dates, empty sections omitted, authored fresh from D17's own
  one-line description — no prior prompt text existed to adapt, the same `base-instructions.ts`
  precedent Phase 6 set), `runSessionDigest` (the whole orchestration: reads the closed session, calls
  the _reused_ Phase 8 gate — see below — sends the digest request through `provider-port.ts`'s real
  `collectProviderResponse`, appends the result to `history.md`, and transitions `SessionDigestState`),
  and `parseHistoryEntries`/`serializeHistoryEntries`/`appendDigestToHistory` (D17's own trim to the
  last N entries, default 20, a real parameter not a hardcoded constant). **One real bug caught by its
  own test, not assumed away:** the first entry-heading regex (`/^## (.+)$/`) collided with a real
  digest's own `## Agreements`/`## Open items` sub-headings — `DIGEST_INSTRUCTIONS` asks the model for
  exactly the markdown shape that would have been misparsed as a second entry boundary. Fixed by
  requiring the heading to be an exact ISO-8601 instant (the only shape this module itself ever writes),
  caught immediately by `digest.test.ts`'s own round-trip test using realistic digest text, not
  synthetic placeholder strings.
- **The confidential hard stop is reused, not re-derived.** `runSessionDigest`'s `resolveProvider`
  parameter is deliberately the exact same shape `apps/desktop/src/main/ai/ask-session.ts` already
  takes (`(profile) => Promise<ReasoningSessionResult>`) — see "The confidential-digest refusal test,
  isolated" in Evidence below, which drives the _real_ `createReasoningProvider` (not a bespoke fake
  gate) and asserts the injected Gemini-port builder is never called, the identical structural proof
  `reasoning-session.test.ts` already established for Ask in Phase 8. Zero new confidential-checking
  logic exists anywhere in this phase.
- `src/post-session-loop.integration.test.ts` (+ 2 tests) — this phase's headline evidence; see its own
  section below.
- `package.json` / `tsdown.config.ts` — three new exported subpaths (`./session-store`,
  `./transcript-md`, `./digest`), matching the established one-subpath-per-concern convention. Still
  zero runtime dependencies beyond Node builtins.

**`apps/desktop`, main process:**

- `src/main/session/session-manager.ts` (new, + 16 tests) — `SessionManager`, the one composition point
  for a session's lifecycle: `startSession`/`closeSession` (the latter D24's own "returns instantly" —
  see below), `resumePendingDigests` (`bootstrap()`'s real, testable startup behaviour), `generateDigest`
  (D24's manual retry, resetting a terminal digest first), and two live surfaces other subsystems consume
  unchanged — `eventLog` (a stable `{append, readAll}` object that resolves "whatever session is current"
  at call time; `append` throws a clear error with no active session, `readAll` returns `[]`) and
  `getScreenshotsRoot()` (`null` with no active session). `runDigest` is injectable (defaults to the real
  `runSessionDigest`) — this is what makes "close is instant" and "resumes on next launch" independently,
  deterministically testable without a real provider call. An in-memory `inFlightDigests` set guards
  against ever firing two overlapping digest calls for the same session id within one process run.
- `src/main/ipc/session.ipc.ts` (new, + 9 tests) — the request/response IPC surface (`session:get-current`
  /`start`/`close`/`list-history`/`get-events`/`generate-digest`); the `digest-started`/`digest-finished`
  _broadcast_ channels are deliberately wired in `bootstrap()` instead (see its own doc comment) — they
  must be supplied to `SessionManager`'s constructor, before this function ever runs.
- `src/main/ipc/thread.ipc.ts` — `RegisterThreadIpcOptions.screenshotsRoot: string` became
  `getScreenshotsRoot: () => string | null`, re-resolved on every call instead of captured once at
  `bootstrap()` time (screenshots now live inside whichever session is current); `captureAndAppend`/the
  `get-screenshot` handler both return `null` gracefully (not a thrown error) with no active session —
  two new tests pin this exactly.
- `src/main/thread/session-event-log.ts` (deleted, with its test) — Phase 7's own placeholder single
  fixed-path event log, fully superseded by `SessionManager.eventLog`; nothing in production code called
  it anymore. `screenshot-store.ts`'s `resolveScreenshotsRoot` survives only as a small, generic
  `<root>/screenshots` path-join helper its own test suite still uses to build a real path — its module
  doc comment now says so explicitly, so a future reader doesn't mistake it for production wiring.
- `src/main/index.ts` (`bootstrap()`) — `credentialsStore` construction moved earlier so
  `SessionManager`'s `resolveProvider` can reuse `resolveReasoningProvider` verbatim (the same function,
  the same instance, `ask-session.ts` already uses); `SessionManager` is constructed with
  `onDigestStarted`/`onDigestFinished` broadcasting to every window; `sessionManager.resumePendingDigests()`
  is called, unawaited, right after; `registerProfilesIpc`'s `isSessionActive` now reads
  `sessionManager.isSessionActive()` (D30's own named Phase 8/9 seam, finally wired to something real);
  `registerThreadIpc`/`registerAskIpc` both now take `sessionManager.eventLog`/`getScreenshotsRoot()`
  instead of the deleted placeholder.

**`apps/desktop`, shared types:** `src/shared/types/session.ts` (new — re-exports `SessionSummary`/
`DigestStatus`/`DigestRunOutcome` directly from the pure package, matching `thread.ts`'s own "already
exactly what crosses the boundary" pattern; `CurrentSession`/`SessionDigestFinishedPayload` are the two
shapes with no pure-package equivalent); eight new `IPC_CHANNELS` entries; `DesktopApi.session`;
`preload/index.ts`'s thin bridge for all eight.

**`apps/desktop`, renderer:**

- `src/renderer/src/features/session/` (new) — `use-session.ts` (+ 4 tests, the live hook: seeds
  `getCurrent()`, tracks `onDigestStarted`/`onDigestFinished` as `lastDigestStatus`, exposes `start`/
  `close`), `session-controls.tsx` (+ 7 tests, this phase's own explicit trigger: profile picker + Start
  when idle, a status label + Close when active, a live digest-status line).
- `src/renderer/src/features/history/` (new) — `use-session-history.ts` (list + per-session events,
  refreshing the list on every `digest-finished` broadcast so a status badge never goes stale),
  `history-page.tsx` (+ 4 tests): a list of every stored session with its digest-status badge, and a
  detail view that feeds the selected session's real events into **the exact same `<ThreadView>`
  component and `projectThread` projection** Phase 7 already built for the live view — no second
  rendering path, per this phase's own explicit deliverable wording. A "Generate summary" button appears
  only for a `failed`/`refused` session (D24's own "way back").
- `src/renderer/src/app/app.tsx` — a fourth tab, "History", between Profiles and Settings.
- `src/renderer/src/features/thread/use-thread-events.ts` — now takes a `sessionKey` parameter
  (the current session's id, or `null`) and resets its own `events` state whenever it changes, so the
  visible live thread starts fresh at a session boundary instead of showing a prior/closed session's
  stale rows.
- `src/renderer/src/features/thread/live-thread-panel.tsx` — mounts `<SessionControls>`; the manual-
  screenshot button and `<AskPanel>` are both disabled while no session is active (`AskPanel` gained a
  `disabled` prop) — avoids the awkward case where an Ask streams a full answer and only then fails to
  persist it (`SessionManager.eventLog.append` requires an active session).
- `src/renderer/src/test/fake-api.ts` — a `session` fake surface (`currentSession`, `sessionHistory`,
  `sessionEventsBySessionId`, `emitDigestStarted`/`emitDigestFinished`); `close()` auto-delivers a
  scripted `digestOutcome` on a macrotask pair, matching `ask.ask()`'s own established "detached, reports
  back later" fake timing.

**`packages/i18n/messages/{en,es}.json`** — new `session.*`/`history.*` namespaces plus `nav.history`,
both locales, per ADR-0004.

### This phase's headline finding: the second session with a profile visibly knows about the first

`packages/overlay-core/src/post-session-loop.integration.test.ts` is real, executable proof across the
real modules — event log -> digest -> `history.md` -> payload — with only the model call itself faked,
exactly as the task specified:

1. A real session is created (`createSession`), real `SpeechEvent`s are appended (`appendSessionEvent`),
   and it is closed for real (`closeSession`) — all through `session-store.ts`'s actual disk-backed
   functions, a real temp directory, no mocking below the provider call.
2. `runSessionDigest` is called with a `resolveProvider` that returns a **scripted** `ProviderPort`
   (`sendToProvider` yields one `done` event with fixed text) — the one and only faked piece, matching
   this phase's central network constraint exactly.
3. The scripted digest text is asserted to have genuinely landed in the profile's real `history.md` on
   disk (read back through `profile.ts`'s own `readHistory`, not asserted against an in-memory value).
4. A **second**, fresh session is created for the same profile, and Phase 6's own `assembleStablePrefix`
   (`payload.ts`, completely untouched by this phase) is asked for its stable prefix, assembled the exact
   same way `ask-session.ts` assembles it for a real Ask (notes + `history.md` content in the "Notes"
   slot). The prefix **contains** what session 1's mocked digest wrote — the literal exit criterion.

A second test in the same file extends this to a third session, proving the accumulation stays
chronologically ordered across two prior digests before D17's trim ever needs to engage.

### `history.md` trimming and Phase 6's N8 pinning test — reasoned through explicitly

`payload.test.ts`'s N8 pinning test asserts that calling `assembleStablePrefix` **twice with the same
`STABLE_INPUT` value** and different volatile input each time yields a byte-identical prefix — it proves
the function has no hidden dependency on the clock or the conversation _for a fixed stable input_. It
does not, and was never meant to, assert that a profile's stable input (notes, checklist, and — since
Phase 6 — `history.md`) stays constant across the profile's whole lifetime; the entire point of the
post-session loop is that it doesn't. Concretely: within any single session, `history.md` is read once
by `ask-session.ts` and passed as a fixed `PayloadStableInput` to every Ask that session makes — the
digest that would change it only ever runs _after_ the session closes (D24: detached from close), so
`history.md` never changes out from under a session already in progress, which is exactly what N8 is
actually protecting against (the prefix shifting mid-session because of the clock or something said).
Trimming changes `history.md`'s content **between** sessions, which is the intended, load-bearing
behaviour this whole phase exists to build — not a violation of N8, a different profile-derived input
value the next session's own (still-pinned-for-its-own-duration) prefix is assembled from. `payload.ts`
itself is untouched this phase, and `payload.test.ts` was not modified — nothing about its own contract
changed; this section is the explicit reasoning the task asked for, not a code change.

### Evidence

All items run for real, output pasted verbatim — **no real network call, ever.**

1. **`bun run check-types` (root)** — clean, `11 successful, 11 total`.
2. **`bun run lint` (root, `--deny-warnings`)** — `Found 0 warnings and 0 errors` on 367 files.
3. **Standalone: `cd packages/overlay-core && bun run test`** — `Test Files 28 passed (28)` /
   `Tests 381 passed (381)` (41 new since Phase 8's own count of 340: `session-store.test.ts` 19,
   `transcript-md.test.ts` 7, `digest.test.ts` 13, `post-session-loop.integration.test.ts` 2). Nothing
   else running.
4. **`cd apps/desktop && bun run build`** — `electron-vite build` succeeds: main 558.82 kB, preload
   14.87 kB, renderer 0.73 kB HTML + 19.85 kB CSS + 783.24 kB JS.
5. **`bun run test` (root)** — `Tasks: 7 successful, 7 total`; `desktop:test` —
   `Test Files 50 passed | 1 skipped (51)` / `Tests 336 passed | 2 skipped (338)`.
6. **`bun run verify` (root)** — real exit code `0` (checked via `$?` on its own, not piped through
   another command): lint clean, `oxfmt --check` clean, check-types clean, full test suite green as in
   (5); a confirming re-run shows `>>> FULL TURBO` (all 7 tasks cache-hit).
7. **The "second session knows about the first" integration test, isolated** —
   `cd packages/overlay-core && bunx vitest run src/post-session-loop.integration.test.ts --reporter=verbose`:

   ```
   ✓ src/post-session-loop.integration.test.ts > the post-session loop, end to end: the second session with a profile visibly knows about the first > session 1 closes -> a mocked digest call returns scripted summary text -> that text lands in history.md -> session 2's assembled stable prefix contains it 18ms
   ✓ src/post-session-loop.integration.test.ts > the post-session loop, end to end: the second session with a profile visibly knows about the first > a THIRD session's prefix accumulates both prior digests, in order, until D17's trim caps it 7ms

   Test Files  1 passed (1)
        Tests  2 passed (2)
   ```

8. **The "close is instant regardless of digest latency" test, isolated** —
   `cd apps/desktop && bunx vitest run src/main/session/session-manager.test.ts -t "close is instant" --reporter=verbose`:

   ```
   ✓ |main| ... > closeSession's own promise resolves even though the injected digest call NEVER resolves 6ms
   ✓ |main| ... > onDigestStarted fires synchronously-soon after close, without waiting for the digest to finish 2ms

   Test Files  1 passed (1)
        Tests  2 passed | 14 skipped (16)
   ```

   The first case's own proof is structural, not a timing heuristic: `runDigest` is injected as a promise
   that **never resolves**; if `SessionManager.closeSession` ever awaited it (directly or indirectly),
   this test would hang until Vitest's own timeout rather than pass in 6ms.

9. **The confidential-profile digest refusal test, isolated** —
   `cd packages/overlay-core && bunx vitest run src/digest.test.ts -t "confidential profile" --reporter=verbose`:

   ```
   ✓ src/digest.test.ts > runSessionDigest > a confidential profile's digest is refused by the EXACT SAME gate an Ask uses (confidential-policy.ts, via reasoning-session.ts) — never constructs a real provider adapter, the same structural guarantee Phase 8 already proved for Ask 12ms

   Test Files  1 passed (1)
        Tests  1 passed | 12 skipped (13)
   ```

10. **The digest-resumes-on-next-launch test, isolated** —
    `cd apps/desktop && bunx vitest run src/main/session/session-manager.test.ts -t "resumePendingDigests" --reporter=verbose`:

    ```
    ✓ |main| ... > resumes a session left pending below the attempt cap, and calls the digest for it 6ms
    ✓ |main| ... > does NOT resume a session already at the attempt cap, already complete, or refused — never double-charges 4ms
    ✓ |main| ... > a second resumePendingDigests call (simulating a second launch) does not re-fire an already-completed digest 3ms

    Test Files  1 passed (1)
         Tests  3 passed | 13 skipped (16)
    ```

11. **`cd apps/desktop && bun run test:e2e`** (Phase 1's smoke test) — **1 passed**, against the real
    built app with every Phase 9 subsystem wired into `bootstrap()`. `test:e2e:overlay` (Phase 2's suite,
    re-run for regression purposes only) — **4 passed, 2 skipped**, unchanged from every prior phase's
    own documented result in this environment (steps 1a/1b/4a/4b pass for real; steps 2/3 skip on the
    same documented capture-pipeline constraint, not a Phase 9 regression — this phase never touched the
    overlay window).
12. **`git status`** — clean of anything unintended immediately before committing; see "Clean-room
    confirmation" below.

### Judgment calls made this phase

Beyond the four scoping decisions made up front (see "Scope, decided before writing any code"):

- **`SessionManager.eventLog`/`getScreenshotsRoot()` as live, re-resolved surfaces rather than swapping
  the object `thread.ipc.ts`/`ask-session.ts` hold onto.** Both take the exact same `{append, readAll}`
  shape Phase 7/8 already defined; only `screenshotsRoot`'s type changed (`string` -> `() => string |
null`), and `thread.ipc.ts`'s own test suite was extended (not rewritten) to cover the "no active
  session" case explicitly. This kept the blast radius on two already-tested, working files as small as
  the actual behavioural change (screenshots are now session-scoped) required.
- **Deleting Phase 7's placeholder (`session-event-log.ts`) outright, not deprecating it in place.** The
  task's own "Where things live" section names this file directly as what Phase 9 replaces; once
  `bootstrap()` no longer called it, keeping it around untested-but-present would misrepresent the
  current design to a future reader. `resolveScreenshotsRoot` in `screenshot-store.ts` was kept (its own
  test suite still uses it as a generic path-join helper, and six call sites would have needed rewriting
  for a function that remains completely correct, just no longer wired into production) — its module doc
  comment says explicitly why.
- **`AskPanel`/manual-screenshot-capture disabled with no active session, via a new `disabled` prop and
  `sessionActive` gate, rather than left to fail on the backend.** Without this, a completed Ask with no
  session active would stream a full answer to the renderer and only then throw on
  `SessionManager.eventLog.append`'s final persist step (surfaced as a confusing late error after an
  apparently-successful answer). Gating the UI is cheap and prevents the confusing case from ever being
  reachable through normal use; the backend guard (`eventLog.append` throwing a clear message) stays as
  defence in depth.
- **`useThreadEvents` gained a `sessionKey` parameter that resets its own state on change.** Without this,
  closing a session and starting a new one would leave the previous session's rows visibly lingering in
  the live thread until the next event happened to arrive — a real, user-visible correctness gap directly
  created by session boundaries now existing at all, fixed at the one hook this concern already lives in.
- **A `digest.ts`-local `buildDigestTranscript`, not a shared helper reused from `ask-session.ts`'s own
  near-identical private function.** The two are genuinely a few lines each and structurally similar
  (speech-only, echo-excluded, speaker-labelled) but not proven identical in intent (a digest prompt may
  reasonably want different framing from an Ask's transcript slot later); duplicating five lines was
  judged lower-risk than touching an already-tested, working Phase 8 file to extract a shared abstraction
  this phase doesn't strictly need.
- **`transcript.md` is written with a plain write-then-rename, not `atomic-file.ts`'s revisioned
  primitive.** Nothing ever reads its revision or needs optimistic-concurrency protection against a
  second writer (it is regenerated wholesale on every close/regenerate call, always by this app alone) —
  the revisioned primitive's extra bookkeeping would be pure overhead for a file that is, by design,
  never partially updated.

### Not yet exercised

- **A real digest against a real model.** Everything short of the actual model call is demonstrated for
  real: the payload the digest sends is exactly what `buildDigestTranscript`/`DIGEST_INSTRUCTIONS`
  produce (asserted via a fake port seeing the real request shape in `digest.test.ts`), the response
  flows through the real `provider-port.ts`/`profile.ts` machinery into a real, on-disk `history.md`, and
  the confidential refusal genuinely blocks before any adapter is constructed. A real `GEMINI_API_KEY`
  and a human running the app is the natural next step — the same class of gap Phase 8's own entry
  recorded for the literal live Ask round-trip, carried forward unchanged to the digest.
- **A real, continuous live-capture-driven session lifecycle.** Explicitly out of scope per the task's
  own instructions (Phase 4/5/8/11 territory) — `SessionControls`'s explicit Start/Close buttons are this
  build's own honest stand-in, as documented above.
- **Windows/Linux.** Nothing new this phase reads `process.platform` (the pure package's own
  `no-electron-dependency.test.ts` already asserts no new file does); the main-process/IPC/renderer code
  added this phase has no platform-specific branch either — no new platform-specific gap beyond what
  every prior phase already recorded (no hardware in this environment, since Phase 0).
- **A second, independent verification pass of `resolveScreenshotsRoot`'s now-unused-in-production status
  a year from now.** Flagged in its own module doc comment so a future contributor doesn't have to
  rediscover why it's still there but nothing calls it — documented once, here and in the file itself,
  not left implicit.

### Clean-room confirmation

`cheating-daddy-cris/{src,test,tools}` were never opened at any point in this phase — not read, listed,
grepped, or searched, including git history. The only files opened from `cheating-daddy-cris` were
`documentation/09-reimplementation-reference.md`'s "## 7. Session persistence and the post-session loop"
section (read in full, per the task's own instruction, no other section) and `documentation/03-decisions.md`'s
D17, D24, D26 (each read in full), both via `Read`, never copied verbatim — every module above is freshly
authored TypeScript, composing only this repository's own already-built primitives (`atomic-file.ts`,
`event-log.ts`, `profile.ts`, `provider-port.ts`, `reasoning-session.ts`). `DIGEST_INSTRUCTIONS` in
particular was authored fresh from D17's own one-sentence description, the same "no prior prompt text to
adapt from" precedent Phase 6 set for `BASE_INSTRUCTIONS`.

No skill listed as off-limits by this phase's own task instructions (briefing/design-spec/brainstorming-
style exploratory-output skills) was invoked at any point. `git status` immediately before committing was
clean of anything unintended: every modified/untracked file is a deliberate, listed part of this phase's
own deliverables; no `docs/briefings/`, `docs/design/`, or `docs/specs/*-design.md` files were created.

---

## Phase 11 — Plan 1 spike findings (2026-09-05)

A throwaway spike (Plan 1, Task 0 of `docs/superpowers/plans/2026-09-05-live-transcription-pipeline.md`),
run _before_ any of the pipeline's real code was written, to test the renderer assumptions that plan makes
and that nothing in the repository had yet exercised: a 16 kHz `AudioContext`, a Vite-bundled
`AudioWorklet` under the renderer's `script-src 'self'` CSP, 320-sample mono frames out of both a mono
microphone and a stereo desktop stream, and whether frames survive a minimize. **Nothing from this spike
ships**: the worklet file, the tap instrumentation in `use-capture.ts`, the temporary `downmixToMono`
export in `overlay-core/src/audio-math.ts` and the driver script were all reverted; this section is the
only artifact.

### What was actually run

Built app, not the dev server: `cd apps/desktop && bun run build`, then the real `out/main/index.js`
launched through Playwright's Electron driver (`_electron.launch`, throwaway `--user-data-dir`), the same
pattern `e2e/capture.spec.ts` uses. There is no human at a DevTools console in this environment, so the
renderer's console was collected over CDP with `page.on("console", …)` and `page.on("pageerror", …)`
instead — every line quoted below is verbatim renderer output, timestamped relative to launch. The driver
clicked "Skip for now", clicked "Start capture", let the microphone run alone for ~6 s, then played a
generated **stereo** WAV (440 Hz left / 660 Hz right, 0.6 amplitude, 48 kHz 16-bit) through the default
output device with `afplay` (`say` is mono, so it would not have tested the downmix), minimized the window
for 30 s, restored it, and finally clicked the Settings tab. Real microphone, no fake-device flags.

Environment: macOS 26.5.1 (build 25F80), Electron 44.1.1, Node v22.23.2, worktree at `883ad92`.
`systemPreferences.getMediaAccessStatus` reported `{"microphone":"granted","screen":"granted"}` for the
responsible process, so nothing below is a permission-blocked non-observation.

The instrumentation: `new AudioContext({ sampleRate: 16000 })`, `context.audioWorklet.addModule(url)` with
`import pcmTapWorkletUrl from "./pcm-tap.worklet?worker&url"`, and one
`new AudioWorkletNode(context, "pcm-tap", { numberOfInputs: 1, numberOfOutputs: 0 })` per channel fed by
`context.createMediaStreamSource(stream)`. The worklet itself was the plan's own Task 13 source, verbatim.
`rmsPeak` is an extra field the spike added on top of the planned log line — the peak per-frame RMS since
the previous line — so that "frames arrived" could be told apart from "frames of silence arrived".

### The five observations

- **(a) A 16 kHz `AudioContext` is accepted and the microphone produces 320-sample frames at that rate —
  confirmed.** The context reported the rate it was asked for, and the worklet delivered exactly
  320-sample buffers, one line per 50 frames arriving once per second — i.e. 50 frames/s, one 20 ms frame
  every 20 ms:

  ```
  [spike] context rate=16000 state=running
  [spike] MIC track channelCount=1 trackRate=48000
  [spike] MIC frames=50 len=320 rate=16000 rmsPeak=0.0011
  [spike] MIC frames=100 len=320 rate=16000 rmsPeak=0.0019
  [spike] MIC frames=150 len=320 rate=16000 rmsPeak=0.0019
  ```

  Note `trackRate=48000` against `rate=16000`: the device really is running at 48 kHz and Web Audio is
  resampling into the context, which is exactly the arrangement the plan depends on and had not been
  tested here before.

- **(b) A stereo desktop stream is downmixed to the same 320-sample mono frames — confirmed, and the
  downmix is measurably a downmix.** The system-audio track arrives with two channels (macOS's
  `desktop-capturer-legacy` path, `src/main/capture/system-audio-strategy.ts`), and the frames leaving the
  worklet are still `len=320`. Silence before `afplay`, then the tone:

  ```
  [spike] SYS track channelCount=2 trackRate=48000
  [spike] SYS frames=250 len=320 rate=16000 rmsPeak=0.0000
  MARK afplay-stereo-start          (driver-side marker, not renderer console output)
  [spike] SYS frames=300 len=320 rate=16000 rmsPeak=0.3105
  [spike] SYS frames=350 len=320 rate=16000 rmsPeak=0.3105
  [spike] SYS frames=400 len=320 rate=16000 rmsPeak=0.3105
  ```

  0.3105 is the arithmetic check that the two channels were averaged rather than one being passed through:
  averaging two uncorrelated 0.6-amplitude sines gives an expected RMS of `sqrt(2·(0.3²/2)) = 0.300`,
  whereas taking a single channel would have read `0.6/√2 = 0.424`. The measured value is within 4% of the
  downmixed figure and 27% below the single-channel one, so the averaging really happened.

- **(c) Frames keep arriving with the window minimized — PASS.** `BrowserWindow.minimize()` on this
  frameless/transparent window returns `isMinimized() === false` if read synchronously, so the state was
  re-read after settling and confirmed as `{"minimized":true,"visible":false}`. Across the 30 s the window
  was minimized, both channels produced exactly 30 log lines each — the same 50 frames/s as when visible,
  with no gap and no drop — and `SYS` stayed at `rmsPeak=0.3105` throughout, so the frames carried real
  audio rather than silence. The counter ran continuously from `frames=700` (at minimize) to `frames=2150`
  (at restore) with no discontinuity. This is the assumption the "background behaviour" requirement rests
  on, and it holds.

- **(d) Switching to the Settings tab stops capture — CONFIRMED as a defect, exactly as the plan predicts.**
  `app.tsx` renders one tab at a time, so leaving the Overlay tab unmounts `CapturePanel`, which unmounts
  `useCapture`, whose unmount effect calls `stop()` and closes the `AudioContext`. Measured: the last
  `[spike]` line was 0.56 s before the Settings tab click, and **zero** `[spike]` lines were emitted in the
  6 s after it, on either channel. This is the known defect the plan's Task 14 fixes by moving the capture
  engine out of the component tree; recorded here as reproduced, not assumed.

- **(e) No CSP violation — PASS.** `addModule` resolved, and the URL it resolved is a plain sibling asset
  of the built renderer:

  ```
  [spike] addModule OK url=file:///…/apps/desktop/out/renderer/assets/pcm-tap.worklet-uo7X08Uy.js
  ```

  Across both runs, every renderer console line (94 per run) was one of the spike's own `log` lines: zero
  `error`, zero `warning`, zero `pageerror`, and no line matching `csp` / `content security` / `refused` /
  `violat` — and a blocked worklet would have surfaced as exactly such a console error plus a rejected
  `addModule`. So `src/renderer/index.html`'s `script-src 'self'` needs **no** relaxation — in particular
  no `blob:`, which is what a `Blob`-URL-based worklet loader would have forced. Vite's `?worker&url`
  emits a self-contained IIFE chunk into `out/renderer/assets/`, loaded same-origin.

### Two mechanics worth keeping, beyond the five questions

- `numberOfOutputs: 0` **is** pulled. The tap node is connected to nothing downstream and never reaches
  `context.destination`, and it still received frames continuously for ~45 s (2250 frames × 20 ms), across
  a minimize and a restore, until the tab switch tore the context down. The plan's node shape needs
  no dummy `connect(context.destination)` or zero-gain sink.
- The worklet's `typeof registerProcessor === "function"` guard survives the production build unchanged —
  the emitted chunk keeps the guard and the `registerProcessor("pcm-tap", …)` call inside it, so the same
  module is importable by vitest outside an `AudioWorkletGlobalScope` (what Task 13's accumulator test
  relies on) without a second build target.

### Not observed in this environment

- **The dev-server renderer.** Only the built app was exercised, where the renderer is loaded over
  `file://`. Whether `electron-vite dev`'s `http://localhost` origin loads the same worklet under the same
  CSP was not tested; it is a different origin and a different (unbundled) module graph.
- **Windows and Linux.** No hardware here, as every phase since Phase 0 has recorded. `(b)` in particular
  is the macOS `desktop-capturer-legacy` path only; the Windows `display-media-loopback` path was not run.
- **Long-running stability.** The longest continuous capture measured was ~45 s. Nothing here says
  anything about drift, buffer growth or device changes over a meeting-length session.
- **A real speech source.** The stereo source was a synthetic two-tone WAV, chosen because its expected
  downmixed RMS is computable and therefore checkable. It says nothing about VAD behaviour on speech.

### Clean-room confirmation

`cheating-daddy-cris/` was not opened, listed, grepped or searched at any point during this spike — no path
under it at all, not even documentation. The worklet code was the plan's own Task 13 block, and
`downmixToMono` the plan's own Task 1 block, both already authored in this repository's planning documents.
The only files read outside `docs/` and `.superpowers/` were this app's own
`src/renderer/src/features/capture/*`, `src/main/capture/system-audio-strategy.ts`, `src/main/overlay/overlay-window.ts`,
`src/renderer/index.html`, `src/renderer/src/app/app.tsx` and the existing `e2e/*.spec.ts`.

### Reverted before commit

`git checkout -- apps/desktop/src/renderer/src/features/capture/use-capture.ts packages/overlay-core/src/audio-math.ts`,
plus deletion of `apps/desktop/src/renderer/src/features/capture/pcm-tap.worklet.ts` (Task 13 recreates it,
with its test) and of the throwaway driver script. `apps/desktop`'s `bun run test` was re-run after the
revert and `git status` showed only this file modified.

---

## Phase 11 — Plan 1: live transcription pipeline

**Date:** 2026-09-06
**Status:** built and demonstrated end to end on macOS/arm64 against a real, locally built
`whisper-server`. Audio captured in the renderer becomes `ME`/`THEM` bubbles in the live thread,
keeps arriving across a tab switch and a 30 s minimize, and leaves no child process behind on close
or on quit. Four of the six exit criteria are demonstrated outright; criterion 1 is demonstrated
except for its echo half, and criterion 5's benchmark is complete but was measured on **synthesised
speech, never on human recordings**. Two findings this phase's own verification produced are
recorded honestly rather than smoothed over: **the D23 echo notice never fired in three attempts**
(measured reason below), and **the Ask panel cannot reach the main process at all** because
Phase 8's `ask:ask` validator rejects the exact request shape the panel sends. Neither was fixed
in the commit this entry first described; both were fixed immediately afterwards, in `4eece8a`, and
re-observed against a freshly built app — see "Follow-up: the two defects, fixed" below. A
whole-branch review then corrected that first clock fix and two other defects it found; see
"Follow-up: the whole-branch review".

The Task 0 spike that preceded all of this (16 kHz `AudioContext`, Vite-bundled `AudioWorklet`
under the renderer CSP, stereo downmix, frames during a minimize, and the tab-switch defect
reproduced) is recorded above in "Phase 11 — Plan 1 spike findings (2026-09-05)" and is not
repeated here.

### The architecture, in a paragraph

Capture stays in the renderer and transcription stays in main. An `AudioWorklet`
(`pcm-tap.worklet.ts`) turns each channel's stream into 320-sample (20 ms) mono frames at 16 kHz;
`capture-engine.ts` — a module singleton deliberately outside React, so unmounting the thread
cannot stop it — feeds those frames to one `overlay-core` VAD channel per source, and every closed
segment crosses a single typed IPC call (`transcription:submit-segment`) as 16-bit PCM plus its
channel, sequence, sample rate and audio-time bounds. In main, `TranscriptionService` validates
each segment, queues it FIFO behind one in-flight request, re-checks that the session and engine
run it arrived for are still the current ones, and calls `whisper-server`'s `/inference` through
the pure `TranscriptionPort`; `speechFromTranscription` turns the response into at most one durable
`speech` event (D25 hallucination filter, D6 channel labelling, D23 echo flag for the microphone
only), which is appended to the session's event log and broadcast exactly like every other event,
so `<ThreadView>` needs no new rendering path. The engine itself is a child process started per
session by `whisper-process.ts` on an ephemeral port, declared ready only when `/health` answers
200, recorded in `runtimes/whisper-server.json` with enough identity (pid, spawn time, owner pid,
engine run id) that a crash-recovered cleanup refuses to kill a process it cannot positively
identify, and reaped both on Close and on a deferred `will-quit`. An Ask freezes a capture cutoff
in the renderer, main asks the capture owner to flush open audio through exactly that frame index,
waits on a per-channel settle barrier for at most 3 s, and then either proceeds or hands the person
the wait/answer/cancel decision — and the payload's transcript is filtered by the cutoff's epoch
time, so a segment whose audio began after the Ask is dropped even when it finishes transcribing
early. That filter only means what it says because audio timestamps are anchored on the shared
`AudioContext` (the review fix below); with the earlier anchor they ran early and post-cutoff speech
could pass. It is a segment-level test, not an exact one: each segment is judged by its onset alone
and the flush cuts open audio at a 20 ms frame boundary, so a segment straddling the cutoff is kept
whole, and the remainder that reopens at that boundary starts up to one frame _before_ the cutoff —
it would pass the filter if it were transcribed and appended before the payload is assembled, which
means surviving the VAD's 560 ms silence confirmation and a transcription round trip while the Ask
reads events as soon as the barrier clears.

### Where things live — what was built

**`packages/overlay-core`** (pure, no Electron; the existing `no-electron-dependency.test.ts` scan
covers every new file): `wav.ts` (16 kHz mono WAV encoder), `audio-math.ts` (+ `floatTo16BitPcm`,
`downmixToMono`), `transcription-port.ts` (the product-owned port and its response shape),
`speech-from-transcription.ts` (transcribed segment → at most one `speech` event), `wer.ts` (word
error rate for the benchmark), `durationMs` on `SpeechEvent` with the `endedAt` change in
`thread-view`, and `vadFlush` — closing a segment through a chosen frame boundary, which is what
makes the Ask cutoff exact rather than approximate.

**`apps/desktop`, main:** `transcription/runtime-locator.ts` (the fixed `userData` layout of
ADR-0012 Stage 1; the app never reads `PATH`), `transcription/whisper-process.ts` (spawn, `/health`
readiness, identity-checked orphan cleanup, coordinated shutdown),
`transcription/whisper-server-transcription.ts` (the port over `/inference`),
`transcription/transcription-service.ts` (validation, FIFO queue, session/run re-check, settle
barrier, engine state broadcasts), `transcription/replay-fixtures.ts` (test-only, env-gated),
`ipc/transcription.ipc.ts`, the Ask cutoff protocol in `ipc/ask.ipc.ts`, and in `index.ts` the
single-instance lock, the session start/close hooks and the deferred `will-quit`.

**`apps/desktop`, renderer:** `features/capture/pcm-tap.worklet.ts`,
`features/capture/capture-engine.ts` (the singleton `useCapture` now binds to with
`useSyncExternalStore`), `features/transcription/use-transcription-state.ts`, the engine status line
in `live-thread-panel.tsx`, session-driven capture and the pending count on Close in
`session-controls.tsx`, the shared session source in `features/session/session-context.tsx`, the
context-incomplete decision UI in `ask-panel.tsx`, and `en`/`es` keys for all of it.

**Tooling:** `scripts/setup-local-runtimes.sh` (builds `whisper-server` from whisper.cpp `v1.9.2`,
verifies each model against a pinned SHA-256, installs into the ADR-0012 layout),
`scripts/bench-stt.ts` (four modes over the real pipeline), `e2e/transcription-replay.spec.ts` and
its committed 4.8 s fixture.

38 commits, 96 files, +8396/−515 against `883ad92`, counted at `eff4b47` — the branch's last code
commit. Only this file changes after it.

### What the runtime actually is

Built on this machine on 2026-09-05 by `bun run runtimes:setup` from `ggml-org/whisper.cpp` tag
`v1.9.2` (commit `306c88f4d1286aec1bf96e544632897886af5501`), with
`-DWHISPER_BUILD_SERVER=ON -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_EXAMPLES=ON` — the third flag is
load-bearing because the `whisper-server` target lives under `examples/server/`, which ADR-0012's
quoted flag list omitted; the ADR now carries a one-line amendment saying so. Metal and Accelerate
were both configured in. Installed at
`~/Library/Application Support/desktop/runtimes/whisper-server/v1.9.2/whisper-server` (3.5 MB) with
`ggml-large-v3-turbo.bin` (1.62 GB) and `ggml-small.en.bin` (487 MB) under `models/whisper/`; both
model files passed their pinned SHA-256. Launched from `$HOME` — neither a source nor a build
directory, with the build tree already deleted — the statically linked binary answered
`{"status":"ok"}` on `/health` after **8 seconds**, of which the server's own log attributes 6.8 s
to `ggml_metal_library_init` plus the 1.6 GB model load. That 8 s is the number the readiness
design exists for: nothing may assume the child is usable shortly after spawn.

### Measured: the benchmark

> **Every accuracy and latency figure below was measured against speech synthesised locally with
> macOS `say`, not against human recordings**, on one Apple M4 Pro (darwin/arm64), whisper-server
> v1.9.2, 4 threads. Synthesised speech has no room tone, no microphone colouring, no accents, no
> overlapping talk and unnaturally clean pause boundaries, so the accuracy figures are an upper
> bound on a very easy input and are **not** this product's real-world accuracy. **Word error rate
> on the live segmented path was never measured** — `accuracy` mode transcribes a whole file; the
> live transcripts were read, not diffed. Fixtures (80.2 s "them", 28.2 s "me", both verified 16 kHz
> mono 16-bit by `afinfo` and `ffprobe`) are gitignored and were not committed.

26 real runs against the installed runtime: 2 `throughput`, 4 `accuracy`, 2 `realtime` and 18
`sweep` cells (the full nine-cell matrix on both models), of which 20 were paced at 1× wall clock.

| question                                              | `large-v3-turbo`                      | `small.en`                      |
| ----------------------------------------------------- | ------------------------------------- | ------------------------------- |
| whole-file real-time ratio (80 s fixture)             | 19.6×                                 | 51.2×                           |
| whole-file WER, "them" / "me"                         | 3.69 % / 0.00 %                       | 2.76 % / 0.00 %                 |
| meaning-changing errors, whole file                   | 2 (the name "Priya", twice)           | 0                               |
| meaning-changing errors, live path                    | 3 ("Kriya" ×2, "reed replica")        | 1 ("encryption address change") |
| live latency, default VAD (median / p95)              | 1 597 ms / 2 102 ms                   | 294 ms / 358 ms                 |
| live latency across the 9-cell sweep                  | 1 594–1 785 ms median, p95 ≤ 3 198 ms | 268–323 ms median, p95 ≤ 409 ms |
| peak queue depth (of 20)                              | 2                                     | 1                               |
| dropped segments                                      | 0                                     | 0                               |
| resident memory after model load / after transcribing | 1 632–1 654 MB / 1 644–1 700 MB       | 584–600 MB / 587–669 MB         |
| start to `/health` 200, model in page cache           | 760–1 280 ms                          | 259–512 ms                      |

"Latency" is wall time from the VAD closing a segment to the event being appended; it excludes the
silence hangover that precedes the close, so what a person perceives is roughly
`effectiveSilenceMs + latency` (~2.2 s for `large-v3-turbo`, ~0.85 s for `small.en` at the default
560 ms).

The §10 sweep, `large-v3-turbo`, median / p95 ms · segments · peak queue · dropped:

| silence ↓ / max → | 4 s                            | 6 s                            | 12 s                           |
| ----------------- | ------------------------------ | ------------------------------ | ------------------------------ |
| **350 ms** (360)  | 1594 / 3019 · 35 seg · q2 · d0 | 1595 / 2714 · 24 seg · q2 · d0 | 1602 / 2117 · 16 seg · q1 · d0 |
| **560 ms**        | 1696 / 3054 · 35 seg · q2 · d0 | 1609 / 2656 · 24 seg · q2 · d0 | 1606 / 2117 · 16 seg · q1 · d0 |
| **750 ms** (760)  | 1785 / 3198 · 34 seg · q2 · d0 | 1599 / 1913 · 22 seg · q1 · d0 | 1603 / 2076 · 15 seg · q1 · d0 |

`small.en` is ~5.5× faster across the whole matrix (268–323 ms median, p95 within 40 ms of the
median everywhere, queue depth never above 1). Three things the matrix settles and one it does not:

1. **Both models keep up in real time on this machine**, with room to spare — peak queue 2 of 20,
   zero drops, `settled: true` in all 20 paced runs.
2. **Maximum segment length, not silence-to-close, is the knob that moves latency — and it moves
   the p95 upward as segments get shorter.** Cutting at 4 s to "see text sooner" is a pessimisation
   on `large-v3-turbo` (p95 3 019 ms versus 2 117 ms at 12 s). The spec's working hypothesis of
   560 ms × 6 s is therefore **not adopted**: nothing measured here justifies moving off the
   shipped 560 ms × 12 s, and the case for 6 s would have to be made on segmentation quality
   against real speech, which this benchmark cannot judge.
3. `Math.round(silenceMs / 20)` means the swept 350 ms and 750 ms were really **360 ms** and
   **760 ms**; the JSON lines now carry `effectiveSilenceMs` so a published table cannot attribute
   a result to a threshold that was never in effect.
4. **The silence axis is under-tested.** macOS `say` adds its own sentence-boundary pause on top of
   the requested one, so most pauses in these fixtures clear all three thresholds; the axis moved
   segmentation only slightly (16 → 15 segments at a 12 s cap). Real thinking-pauses would exercise
   it far harder.

**A latent defect the benchmark found and this phase fixed.** Feeding real fixtures through the
real VAD at nine settings surfaced `vad.ts` emitting a **zero-frame segment**: after a max-length
cut whose quietest cut point is the last frame, the next segment starts empty, and if the following
frames are all silence the silence branch emits a segment with no frames — which `buildSegment`
then stamps `startFrameIndex: 0`, i.e. the beginning of the session. The service rejected it on the
empty-PCM check, so the only user-visible symptom was a spurious "1 segment dropped", but the bogus
frame-0 timestamp was the dangerous half. Fixed in `d12cb54` with a regression test that was
verified to fail without the fix (its failure payload is literally `startFrameIndex: +0`), and all
eight affected sweep cells were re-run: `submitted` fell by exactly one, `segments` was unchanged,
`dropped` is now 0 in all 18 cells.

### The replay end-to-end test

`apps/desktop/e2e/transcription-replay.spec.ts` drives the **built** app with a throwaway profile
and the installed runtime symlinked in, and everything below `getUserMedia` is production code: the
real VAD, the real submit IPC, the real `TranscriptionService`, a real `whisper-server` child and
the real thread rendering. It asserts the fixture's actual words in a `them` bubble
(`/brown fox jumps over the lazy dog/i`, not "some bubble appeared"), that the engine run id main
minted is **identical** before and after two Settings→Overlay round trips — the assertion that
tells "never interrupted" apart from "stopped and restarted", since a restart would replay the
fixture from frame 0 and look the same — that the bubble count really drops to 0 while unmounted,
and that the child pid named in this run's own record file is gone after Close.

```
$ cd apps/desktop && bun run test:e2e:transcription
  ✓  1 e2e/transcription-replay.spec.ts:52:5 › replayed system audio becomes THEM bubbles, survives a tab switch, and leaves no child behind (6.7s)
  1 passed (6.9s)
```

Whole run ~7 s including spawning the child and loading the 1.6 GB model. Three consecutive runs
(`--repeat-each=3`) passed at 6.6 s each. The fixture is synthesised speech and only the system
channel is replayed, so this test covers `THEM` only and never exercises the echo filter.

### The manual session

There is no human at this keyboard, so the session was driven through the app's own UI with
Playwright's Electron driver from a throwaway script (deleted before the commit; `git status` at
commit time shows only documentation files). Everything else was real: the built app
(`out/main/index.js`), the built-in microphone, the macOS system-audio capture path, the real
`whisper-server` child with `large-v3-turbo`, and real sound in the room — an 80 s file of
synthesised speech played out of the MacBook's own speakers with `afplay`, with no headphones, so
the system-audio channel and the microphone heard the same thing. Microphone and Screen Recording
were both already granted. Output volume was raised for the runs and restored afterwards.

**A caveat that shaped two of the eight items:** the room was not quiet. An unrelated conversation
in Spanish was audible throughout and the microphone transcribed it; that speech belongs to
bystanders and is not reproduced here, but it is why several `ME` bubbles below carry text that has
nothing to do with the fixture. This is itself an honest observation about the product — a live
microphone in a shared room captures the room.

| #   | item                                                    | result                                                       |
| --- | ------------------------------------------------------- | ------------------------------------------------------------ |
| 1   | Start → "Preparing transcription…" then "Listening"     | **observed**                                                 |
| 2   | speakers → `THEM` bubbles; microphone → `ME` bubbles    | **observed**                                                 |
| 3   | the echoed `ME` bubble carries the echo notice          | **observed after two fixes** — see the follow-up below       |
| 4   | Settings mid-session, then a 30 s minimize              | **observed**, engine run id unchanged throughout             |
| 5   | Ask mid-sentence excludes later words                   | **observed**; the defect it depended on is now fixed (below) |
| 6   | Close shows "(N processing)"; no `whisper-server` after | **observed**                                                 |
| 7   | quit mid-session leaves no `whisper-server`             | **observed**                                                 |
| 8   | a second launch exits immediately                       | **observed**                                                 |

**1 — the status line.** Polled every 40 ms from before the click. Verbatim transitions, relative
to the poll's start:

```
  +2ms    "Transcription off"
  +524ms  "Preparing transcription…"
  +1072ms "Preparing transcription… · Speech in progress"
  +9026ms "Listening · Speech in progress"
```

`transcription.getState()` right after: `{"status":"ready","engineRunId":"b304897bdcb4cbac",
"modelId":"large-v3-turbo","detail":null,"queueDepth":0,"inFlight":false,
"speakingChannels":["mic"],"droppedCount":0}` — **8.6 s from click to ready**, the cold-model
figure. "Speech in progress" joining the line at +1072 ms is the microphone's own VAD opening on
room noise, which is the status line doing exactly what §7 asks: open audio is reported separately
from queued work.

**2 — both channels, from real sound in the room.** With the file playing out of the speakers:

```
[t+5.3s] first THEM bubble: "The migration audit finished on Tuesday afternoon."
[t+6.9s] first ME bubble:   "The migration audit finished on Tuesday afternoon."
```

The `THEM` bubble is the system-audio channel (what `afplay` played); the `ME` bubble is the
built-in microphone hearing the same sound out of the speakers, transcribed independently and
character-identical. Later `THEM` bubbles tracked the file sentence by sentence
("We are not ready to ship on the 14th.", "The billing tables and the audit log are the blockers.",
"Marcus estimated 11 days for the billing side.", …). Channel labelling was correct in every bubble
in every run: no fixture sentence ever appeared as `ME` alone, and no room speech ever appeared as
`THEM`.

**3 — the echo notice never fired, and the reason is measurable.** Three attempts across three app
launches: the 80 s file (run 1); a purpose-built 18 s file of three sentences separated by 3 s of
silence (run 2, which produced no candidate pair at all — the microphone was busy with the room and
never transcribed a fixture sentence); and the same 18 s file played twice in a launch of its own
(run 3). In every candidate pair that did occur — a microphone turn and a system turn carrying the
same words — the microphone event's audio timestamp `t` landed **before** the system event's:

| pair  | `them` t      | `me` t        | delta         | mic text vs system text                    |
| ----- | ------------- | ------------- | ------------- | ------------------------------------------ |
| run 1 | 1788678778117 | 1788678769850 | **−8 267 ms** | identical                                  |
| run 1 | 1788678782217 | 1788678781490 | **−727 ms**   | identical                                  |
| run 3 | 1788679660212 | 1788679659897 | **−315 ms**   | differs (room speech mixed in)             |
| run 3 | 1788679666072 | 1788679666037 | **−35 ms**    | fixture sentence plus trailing room speech |

`detectEcho` looks **backward only** — `delta < 0 → continue` — because D23 asks for "a microphone
turn that matches something the system channel transcribed _recently_". A negative delta therefore
disqualifies the pair before similarity is even computed, and the two pairs whose text was
character-identical (Dice similarity 1.0, far above the 0.85 threshold) were rejected purely on
time. Two mechanisms produce the negative delta, and both are real: a microphone segment that
opened earlier on room noise and only later ran through the played sentence carries a much earlier
onset (the −8 267 ms row); and, independently of that, the two channels' timelines are offset from
each other — each rig's `clockOriginMs` is taken when the rig is built, not when its first frame
arrives, so the two devices' different start-up latencies shift one channel's whole timeline
relative to the other's (the −727 ms and −35 ms rows, where each channel segmented the same single
sentence on its own). **The echo filter itself is not implicated — it was never given an input it
could accept.** See "Follow-up: the two defects, fixed" below for what was changed and what was
observed afterwards.

**4 — Settings, then a 30 s minimize.** Bubble counts and the engine run id, all during playback:

```
tab switch at t+12.5s:  bubbles 2 -> 4;  runId b304897bdcb4cbac -> b304897bdcb4cbac
minimize   at t+14.0s:  {"minimized":true,"visible":false}, bubbles before: 4
after 30 s minimized:   bubbles 4 -> 14 (read while still minimized) -> 14 (after restore)
                        runId b304897bdcb4cbac throughout
```

Ten bubbles arrived while the window was minimized and invisible, and the run id main minted at
Start was unchanged across both the tab switch and the minimize — capture was never stopped and
restarted behind an identical-looking UI. (`isMinimized()` was read after letting the state settle;
read synchronously it returns `false` on this frameless window, as the Task 0 spike already
recorded.)

**5 — the Ask cutoff, and the defect that blocks it.** Pressing Ask in the panel does nothing
useful today: main rejects the request and the button stays on "Asking…" forever. Isolated with
four probes through the same preload API the panel uses:

```
{profileSlug, question, imageRef: undefined}                    -> REJECTED
{profileSlug, question, imageRef: undefined, captureCutoff:null} -> REJECTED
{profileSlug, question, imageRef: null}                          -> accepted
{profileSlug, question}                                          -> accepted
main: Error occurred in handler for 'ask:ask': Error: ask:ask expects
      { profileSlug: string, question: string, imageRef?: string | null, captureCutoff?: CaptureCutoff | null }
```

`useAsk`'s `ask(profileSlug, question)` sends `{ profileSlug, question, imageRef, captureCutoff }`
with `imageRef === undefined`; Electron's structured clone preserves an `undefined`-valued key, so
`isValidAskRequest`'s `"imageRef" in candidate && typeof candidate["imageRef"] !== "string"` is
true and the handler throws. **This is a Phase 8 defect, not a Phase 11 regression** — the
`imageRef` clause is unchanged since `62f251e`, and nothing in Plan 1 touched either side; it was
never caught because Phase 8's Ask was proven by unit tests on both sides of the boundary and never
by a real renderer-to-main round trip. The renderer compounds it: `use-ask.ts` has no `.catch` on
the `invoke`, so the rejection is swallowed and the panel is stuck. The one-line fix is
`imageRef: imageRef ?? null` in `use-ask.ts` (or dropping the `in` check for an `undefined` value in
`ask.ipc.ts`); it is **not applied here**, because this commit is documentation only.

With that one line applied temporarily — and reverted before the commit, along with a temporary
`console.log` in `ask-session.ts` that printed the cutoff and the transcript the payload would
carry — the whole protocol was observed through the real UI. Ask pressed mid-sentence at t+20.1 s:

```
cutoff frozen: {"atEpochMs":1788679515448,"lastFrameIndexByChannel":{"mic":1043,"system":1029}}
panel:         "Recent speech is still processing (1 pending). 1 segment(s) of recent speech still
                transcribing" + [Keep waiting] [Answer with available context] [Cancel]
(clicked "Keep waiting")
transcript the request would carry, 8 lines ending:
  ... them: Marcus estimated 11 days for the billing side.
      them: The replication lag spiked to 400 milliseconds last Thursday.
      me:   <two words of bystander speech, redacted>
```

Cross-checked against the session's durable `events.jsonl`:

- the last line of that transcript is the **flushed fragment**:
  `{"t":1788679515146,"speaker":"me","durationMs":240}` — the microphone's open utterance, cut at
  frame 1043 because the Ask asked for it, submitted, waited for by the barrier (the "1 pending"
  above), transcribed, and included. `515146 + 240 = 515386`, so the cut landed 62 ms before the
  cutoff's own wall-clock stamp (`515448`): the frame index `markCutoff` freezes is the last frame
  the VAD has already processed, which trails `Date.now()` by the audio pipeline's buffering.
- the remainder of that same utterance continues as a **separate event**,
  `{"t":1788679515386,"durationMs":3860}`, and is **not** in the transcript — it was still open
  audio when the Ask read the log, and closed 3.9 s later. Worth flagging for a future reader: its
  `t` is those same 62 ms _before_ the cutoff stamp, so had the person kept the Ask waiting past its
  close, `buildTranscript`'s `t <= cutoffEpochMs` filter would have admitted it. That ~60 ms seam
  between the frame-accurate cut and the epoch filter is small, real, and nothing observed here
  depends on it.
- **every event whose onset is after the cutoff is absent** — 15 of them by the end of the run,
  starting with `{"t":1788679516401,"speaker":"them","text":"We never saw that problem in staging at
all."}` — even though several of them finished transcribing while the Ask was still waiting.

The Ask then ended with "No Gemini API key is configured yet — add one in Settings before asking." —
the expected refusal in this environment, the same constraint Phases 8 and 9 recorded. So the
cutoff, the flush, the barrier, the decision UI and the payload filter were all exercised for real;
only the model call was not.

**6 — Close.** The button carries the count while work is outstanding, and the warning is next to
it:

```
"Close session (1 processing)"   +   "Unfinished transcription will be discarded."
status line: "1 segments processing · Speech in progress"
record: {"pid":42490,"port":62449,"engineRunId":"688c5d8bb5a3c37a","ownerPid":42446, ...}
$ ps aux | grep whisper-server | grep -v grep
cristiansotomayor 42490 ... /private/var/folders/.../runtimes/whisper-server/v1.9.2/whisper-server
    -m .../models/whisper/ggml-large-v3-turbo.bin --host 127.0.0.1 --port 62449 -t 4
(clicked Close while it still read "(1 processing)")
child pid alive after close: false
$ ps aux | grep whisper-server | grep -v grep
(empty)
```

**7 — quit mid-session.** Session live, a `THEM` bubble already rendered, child pid 69927 alive in
`ps`, status line "Listening · Speech in progress". `app.quit()` was issued through the running
app; the process was gone **0.2 s** later, the child pid was dead, and `ps aux | grep whisper-server`
was empty. The deferred `will-quit` did its job: the coordinated stop reaped the child before the
app process went away.

**8 — a second launch.** With the first instance running on a given `--user-data-dir`, launching the
same built entry point again with the same directory: **exit code 0 after 0.1 s**, no window, no
output. The first instance kept its single window.

### Exit criteria, one by one

1. **`ME` and `THEM` bubbles from real audio, labelled by channel, with echo flagged when
   headphones are off** — **bubbles and labelling: demonstrated** (manual item 2: `THEM` at t+5.3 s
   and `ME` at t+6.9 s from sound played into the room, correctly labelled in every bubble of every
   run). **Echo flagging: demonstrated through the pipeline, not through a real microphone** — see
   "Follow-up: the two defects, fixed": once both channels shared one clock origin, a `ME` turn
   landing 80 ms after an identical `THEM` turn was flagged by the real D23 filter, with every stage
   after the device boundary being production code. The acoustic half — a real microphone picking up
   real loudspeaker output — was attempted in a room with people talking and did not produce a
   candidate pair; it is listed under "not yet exercised".
2. **Opening another tab or minimizing mid-session does not stop capture or transcription** —
   demonstrated twice: manual item 4 (10 bubbles arrived during a 30 s minimize, run id unchanged)
   and `e2e/transcription-replay.spec.ts`, which pins the run id across two tab switches
   automatically on every run.
3. **Closing the session or quitting leaves no `whisper-server` alive; the pending count was
   visible before closing** — demonstrated by manual items 6 and 7 (the `ps` output above, empty in
   both cases) and by the replay e2e's pid poll after Close.
4. **A segment from a closed session never lands in a later one (unit-proven)** — `cd apps/desktop
&& bunx vitest run src/main/transcription/transcription-service.test.ts -t "no longer current"`
   → `✓ discards a result whose session is no longer current, and counts it` (1 passed, 18 skipped).
   The service re-checks the session id and engine run id _after_ the model call returns, not only
   before it.
5. **The benchmark produces throughput, paced real-time latency and queue behaviour, WER with a
   meaning-changing-error table, and resident memory for both models, plus the §10 sweep, recorded
   in `docs/progress.md`** — demonstrated, and recorded above. With the standing qualification: all
   of it on synthesised speech, and no live-path WER.
6. **`bun run verify` and the existing Playwright suites stay green** — demonstrated; see Gates.

### Judgment calls made this phase

- **The capture engine left React outright**, rather than papering over the tab-switch defect with
  a keep-alive. The Task 0 spike had reproduced the defect exactly (zero frames in the 6 s after a
  Settings click), and a pipeline built on a hook that stops capture when the user opens Settings
  mid-meeting is not worth building. `useCapture` became a `useSyncExternalStore` binding with the
  same return shape, so `CapturePanel` and its tests kept working unchanged.
- **`vad.ts` was fixed inside this plan** (the zero-frame segment), even though the VAD is Phase 5's
  module, because the benchmark found it here and leaving a latent frame-0 timestamp for a later
  reader to discover was the worse option. The fix is one guard plus a regression test, and the
  `max-length` comment that asserted the false invariant was corrected with it.
- **The spec's working hypothesis (560 ms × 6 s) was not adopted.** The sweep says shorter segments
  raise the p95 rather than lowering perceived latency, so the shipped 560 ms × 12 s stands until
  real-speech fixtures say otherwise.
- **The Ask defect was reported first, then fixed.** It is a real, user-visible break in a Phase 8
  surface. The documentation pass deliberately reported it rather than smuggling a code fix into a
  docs commit; it was then fixed on its own, with its own tests, in `4eece8a` — see the follow-up
  section above.
- **The manual session used a throwaway Playwright driver, not a new spec file.** Nothing in it was
  worth keeping: it depends on real speakers, a real microphone, a quiet room and the developer's
  installed runtime. The parts that _are_ worth keeping already run in CI-shaped form in
  `transcription-replay.spec.ts`.

### What remains unproven

- **Real human voices.** Every accuracy figure in this entry is macOS `say` output. The one thing
  approaching human input — the room conversation the microphone picked up — produced fluent-looking
  Spanish and Portuguese text whose accuracy nothing here can judge, because a room has no reference
  transcript. It is still a useful reminder that a live microphone in a shared room is a different
  problem from a clean fixture. The benchmark harness is ready for the owner's own recordings; only
  the fixtures are stand-ins.
- **Word error rate on the live segmented path.** `accuracy` mode is whole-file only. The
  meaning-changing errors counted for the live path were found by reading transcripts, and the
  whole-file WER they would be compared against is itself inflated by whisper-server's fixed-width
  line wrapping. "Segmentation costs accuracy" is **not** established by anything here.
- **Windows and Linux.** No hardware, as every phase since Phase 0 has recorded. The runtime script
  is macOS arm64 only by its own guard, `rssMb` in the benchmark shells out to `ps`, and the
  system-audio path exercised here is macOS `desktop-capturer-legacy`.
- **The setup script's download path.** Both models were copied from a local directory
  (`--from-old-config`) and verified against their pinned digests; `curl` never ran, so the pinned
  Hugging Face revision is unverified and a wrong one would surface as a 404 or a digest mismatch
  on someone else's first run. The build path itself is now exercised (it produced the binary in
  use), on cmake 4.4.3, with no policy-version workaround needed.
- **`me`-channel and echo coverage in the committed suite.** A two-fixture replay run (the fixture
  on the system channel, the same words 300 ms later on the microphone channel) is what demonstrated
  the echo flag in the follow-up above, but it was run from a throwaway driver, not committed:
  `transcription-replay.spec.ts` still replays the system channel only. Promoting that two-fixture
  run into the suite — it needs a second committed fixture — is the obvious next test, and it is
  what would keep the clock-origin fix from silently regressing.
- **The acoustic half of echo detection.** A real microphone picking up real loudspeaker output was
  attempted in a room with other people talking; the microphone transcribed their conversation
  rather than the played sentence, so no candidate pair was produced. A quiet room would settle it.
- **A long session.** The longest continuous run here was ~90 s. Nothing says anything about drift,
  buffer growth, device changes or memory over a meeting-length session.
- **The Ask's live model round trip.** Still no `GEMINI_API_KEY` in this environment; the Ask was
  refused at the provider gate exactly as in Phases 8 and 9.

### Gates

| gate                                                | result                                                                                                          |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `bun run lint` (oxlint `--deny-warnings`)           | 0 warnings, 0 errors                                                                                            |
| `bunx oxfmt --check .`                              | all matched files use the correct format                                                                        |
| `cd apps/desktop && bun run check-types`            | exit 0 (both `tsconfig.node.json` and `tsconfig.web.json`)                                                      |
| `bun run verify` (repo root)                        | exit 0 — build `11 successful, 11 total`; test `7 successful, 7 total`                                          |
| overlay-core suite inside `verify`                  | `Test Files 31 passed (31)` / `Tests 406 passed (406)`                                                          |
| desktop suite inside `verify`                       | `Test Files 62 passed, 1 skipped (63)` / `Tests 463 passed, 2 skipped (465)`                                    |
| `cd apps/desktop && bun run test:e2e`               | 1 passed                                                                                                        |
| `cd apps/desktop && bun run test:e2e:overlay`       | 4 passed, 2 skipped — the suite's own documented environmental self-skip for steps 2/3, unchanged since Phase 2 |
| `cd apps/desktop && bun run test:e2e:transcription` | 1 passed (6.9 s)                                                                                                |
| `pgrep -fl whisper-server`                          | empty (exit 1) after every run and at the end                                                                   |

### Follow-up: the two defects, fixed (2026-09-06)

The manual pass above ended with two items unresolved. Both were fixed after it, in commit
`4eece8a`, and both were then re-observed against a freshly built app.

**The Ask request shape (a Phase 8 defect this plan found).** `isValidAskRequest` rejected
`imageRef: undefined` — the exact shape `useAsk` sends, since Electron's structured clone keeps an
`undefined`-valued key — while the same function's `captureCutoff` branch already tolerated
`undefined`. The panel then hung on "Asking…" forever because the hook had no rejection handler.
Both are fixed: the validator accepts an absent `imageRef`, and `use-ask.ts` surfaces an IPC
refusal as its `error` status. The defect predates this plan (the `imageRef` clause is unchanged
since `62f251e`); Plan 1 found it because it was the first work to press the button end to end.
Re-observed in the built app afterwards: the Ask leaves the "Asking…" state instead of hanging.
A full answer is still not reachable here — this environment has no provider credentials, the same
constraint Phases 8 and 9 recorded — so what is demonstrated is that the request is accepted and
the ask reaches its provider step, not that a model replied.

**One clock origin per run, shared by both channels.** Each rig took `clockOriginMs` when it was
built rather than when the run started, so the two channels' timelines were offset by their
different device start-up latencies and no cross-channel comparison was valid. That is what
disqualified the echo pairs above before similarity was ever computed. The fix read the origin once
in the capture engine's `start()`, before any device is opened, and threaded it into every rig of
that run on both the device and replay paths, with a unit test pinning "two rigs of one run stamp
the same frame index with the same time".

**Superseded by the review below.** That fix was half right — and its test pinned the wrong
property. The same frame index is not the same instant on both channels: the microphone tap starts
delivering as soon as its source is connected, the system tap only after `getScreenSource` and
`getDisplayMedia` resolve, so each channel's frame 0 happens at its own wall time. One shared origin
therefore still stamped the same acoustic instant differently on the two channels — by the
system-acquisition time instead of by the previous per-rig gap — and stamped both early in absolute
terms by the whole acquisition path. The anchor is now the shared `AudioContext`; see below.

**The echo notice, observed.** With both channels driven through the replay path — the fixture on
the system channel, the same sentence 300 ms later on the microphone channel, the delay standing in
for the acoustic hop from loudspeaker to microphone — the pipeline produced exactly one turn per
channel with identical text, and the `ME` turn carried the echo flag:

```
them  t=1788715760272  durationMs=3100  echo=false  "The quick brown fox jumps over the lazy dog near the river."
me    t=1788715760352  durationMs=3320  echo=true   "The quick brown fox jumps over the lazy dog near the river."
delta = +80 ms
```

Everything after the device boundary is production code: the real VAD, the real
`transcription:submit-segment` IPC, the real service, a real `whisper-server` child, the real D23
filter. No change was made to `echo-filter.ts` — the measurements did not justify widening its
window, and a tolerance added on this evidence would have been guesswork. What remains unproven is
the acoustic half: that a real microphone picks up real loudspeaker output well enough to transcribe
the same words. A same-room attempt with speakers and the built-in microphone did not produce a
candidate pair at all — the microphone captured the conversation of people in the room instead of
the played sentence (their speech is deliberately not reproduced here) — so that half needs a quiet
room, and it is listed under "not yet exercised" rather than claimed.

### Follow-up: the whole-branch review (2026-09-06)

A review of the whole branch, before offering it for merge, found four important defects. Three were
in the code and are fixed in `eff4b47`, each with a test that fails against the code it replaces;
the fourth was this record itself — it overclaimed and carried stale counts — and is corrected in
`816e858`, which is why it has no test.

**The capture clock is anchored on the audio context.** Both channels already share one
`AudioContext`; its clock is now the anchor. The wall-clock epoch of `currentTime === 0` is sampled
once per run (`now() - currentTime * 1000`, read next to the constructor), the worklet posts each
frame's own `currentTime` alongside its samples, and each rig sets `clockOriginMs` when its _first_
frame arrives — `contextEpochMs + firstFrameContextTime`. `startedAt = clockOriginMs + startSample /
16` is unchanged; only its source is. Timestamps are now comparable across channels _and_ absolute,
which is what D23's backward-looking echo window, the Ask's epoch filter and ordering against
`Date.now()`-stamped `screen`/`ask` events all need. The replay path keeps its single run origin and
now says why in a comment: it has no `AudioContext`, and its rigs are built and paced together, so
their frame 0 really is the same instant. The old unit test is replaced by one that pins the
property that matters — two rigs whose taps start 700 ms apart stamp the same acoustic instant with
the same wall time — and it fails against the previous code with `expected 100880 to be 100180`,
exactly the injected acquisition gap.

**A cancelled preparation no longer runs a full model call.** `TranscriptionService.waitForSettled`
reports a cancelled wait as `{ pending: 0, cancelled: true }`, so `prepare`'s cancelled reason was
discarded and an Ask whose session closed mid-preparation went on to read the profile, build a
transcript and call the provider — after emitting a stray `context-incomplete`. `runAsk` now checks
`signal.aborted` after `prepare` returns and yields `cancelled` there (spec §7, "Session close
cancels preparation").

**Quitting during model load no longer orphans the child.** `run.handle` is only assigned after
`startWhisperServer` resolves — about 8 s cold on this machine, per the readiness measurement above.
A quit inside that window found no handle, so `stop({ awaitChild: true })` returned immediately and
the app exited over a child that was still loading. The run now holds its in-flight `prepare`
promise, `stop({ awaitChild: true })` awaits it (bounded, because `startWhisperServer` already
applies its own readiness timeout), and `prepare`'s invalidation branch awaits `handle.stop()`
instead of firing it and forgetting. The trade is a slower quit, and the number should be known
rather than discovered: a quit during a normal cold start waits the ~8 s the readiness measurement
above recorded, and the worst case is the readiness timeout itself (60 s) plus the 3 s kill grace,
if the child never answers `/health` at all. That is the cost of never leaving one behind.

Four smaller ones went with them: the worklet and the engine now share one `FRAME_SAMPLES` constant
(`frame-size.ts`) instead of the worklet hard-coding 320; `.engineStatus` gets
`white-space: pre-line`, so the three-line runtime-missing message — the user's only recovery path —
is readable; `use-transcription-state.ts` no longer lets a late `getState()` seed overwrite a
broadcast that arrived while it was in flight; and the queue-overflow notice counts queue drops
specifically rather than quoting `droppedCount`, which also carries refused submissions and failed
transcriptions.

Gates after the fixes are the table above, re-measured: `bun run lint` 0 warnings / 0 errors,
`oxfmt --check .` clean, `check-types` exit 0, `bun run verify` `7 successful, 7 total` with the
desktop suite at 463 passed / 2 skipped and overlay-core unchanged at 406, `test:e2e` 1 passed,
`test:e2e:overlay` 4 passed / 2 skipped, `test:e2e:transcription` 1 passed, and
`pgrep -fl whisper-server` empty afterwards. The overlay suite failed step 4b once on the first
attempt and passed on a re-run; that step depends on a freshly launched window obtaining real OS
focus, which the suite itself probes and which nothing here touches.

### Clean-room confirmation

`cheating-daddy-cris/` was not opened, listed, grepped or searched at any point in this plan — no
path under it at all. The only thing read from the prior app's footprint was its _config_
directory's two model files, to copy and digest-verify third-party MIT weights into the ADR-0012
layout; that is explicitly permitted by ADR-0012 Stage 1 §3 and touches no prior-app code. Every
module named above is freshly authored TypeScript composing this repository's own primitives, and
the two parameter sets carried from documented decisions (D23's echo thresholds, D25's
hallucination filter) came from this project's own decision record, per ADR-0002 rule 2. `git
status` immediately before committing showed only the five documentation files this entry
describes; the throwaway manual-session driver and both temporary code edits (the `console.log` in
`ask-session.ts`, the one-line `imageRef` workaround in `use-ask.ts`) were reverted first, and
`bun run verify` was re-run on the reverted tree. The follow-up above used its own throwaway
Playwright driver for the two re-observations; it was deleted before its commit too, and the only
code that survived from it is what `4eece8a` contains, each part with a test.

### Open residual, left for the product owner to decide

The Ask cutoff filter judges a turn by when it **started**, and two shapes of turn start before the
cutoff while containing no audio from before it. The flush's remainder segment reopens at the frame
after the cutoff, and its `startedAt` is exactly the wall time that frame began — which is at or
before the cutoff's own `Date.now()`, by construction. Separately, the VAD's 250 ms pre-roll means a
brand-new utterance whose speech begins up to about 260 ms **after** the Ask still opens its segment
at a pre-roll frame from before it. Either passes `event.t <= cutoff.atEpochMs` in
`ask-session.ts`'s transcript filter; what actually keeps them out of the payload today is the race
against the event-log read, not the filter. Spec §7's acceptance case — "later words from either
channel are excluded even if they finish transcription before payload creation" — is therefore
narrower in practice than in the design.

The smallest correct change is one line in `buildTranscript`: judge by the turn's end, narrowing to
speech events first so `durationMs` is available, `event.t + (event.durationMs ?? 0) <=
cutoffEpochMs`. The data already exists (`SpeechEvent.durationMs`, added by this plan) and
`thread-view.ts` already uses the same idiom. It costs nothing on a channel that flushed, because
the flush already split at the cutoff frame and nothing straddles it. It is left unapplied
deliberately: it changes what an answer is allowed to see, and that is the product owner's call, not
a reviewer's. `ask-session.ts`'s own doc comment still states the stronger guarantee and should be
corrected in the same change.

---

## Phase 11 — Two-surface session flow

**Date:** 2026-09-07
**Status:** implemented. The app is now two windows — a base app where a call is configured, and a
session window that floats over the call — shipped as five stacked pull requests: **#15** (two
protected windows and the lifecycle between them), **#17** (the base app's sidebar and Home), **#18**
(the widget), **#19** (the panel and two new shortcuts), and the pull request this commit is part of
(the removal of the old tabbed shell, and these records). **#16** was a one-commit CI fix that
belonged with #15 and missed its merge by minutes. 36 commits, 107 files, +6154/−1638 against
`c74f4bd` — the commit that carried the spec and the plan — of which 105 files and +6061/−1587 are
under `apps/` and `packages/`. The design is
`docs/specs/2026-09-06-two-surface-session-flow-design.md`; the plan is
`docs/superpowers/plans/2026-09-06-two-surface-session-flow.md`. The plan's execution ledger is
**not** in the repository (`.superpowers/sdd/` is gitignored), so everything from it a future reader
needs — every gate number, every ruling, every gap left open — is written out here rather than
referenced.

This entry replaces the "in progress, Block 1 of 5" note that stood here while the plan ran.

### The flow, in a paragraph

```text
base app ──(Start a session)──▶ widget + panel ──(Stop)──▶ base app
```

The base app is a normal window with a sidebar — Home, Profiles, History, Settings, Shortcuts — and
a footer carrying the permission summary and the version line. Home is the screen the redesign was
asked for: profile, transcript model, answer model, audio, screen and spoken language on one page,
with a single Start; the options that do not exist yet are drawn and disabled, so the shape of the
product is visible rather than hidden. Pressing Start hands `session:start` a profile slug and this
session's settings; `SessionManager` opens the session, and the window router hides the base app and
reveals the session window. That window is a widget — a collapsed bar or an expanded card — with a
panel attached beneath it carrying three tabs (Answers, Thread, Checklist) and the composer. Capture
and transcription belong to the session window for the session's whole lifetime. Stop closes the
session, the router hides the session window and brings the base app back, and the durable close and
the digest run exactly as Phase 9 built them.

### The two windows, and why the overlay module became the session window

There are two `BrowserWindow`s. The **main window** is new and deliberately plain: standard title
bar, resizable, normal window level, its own persisted bounds
(`src/main/windows/main-window.ts`). The **session window is the Phase 2 overlay window**,
repurposed rather than replaced — `src/main/overlay/overlay-window.ts` keeps its module, its state
store and its tests, and what changed is the renderer content it loads and when it is shown.

That choice was not about saving typing. Everything the widget needs the overlay module already
does and already has tests for: content protection, click-through, always-on-top over a genuinely
full-screen app, the keyboard moves, `restore()` that never steals focus, and persisted bounds. A
new module written beside it would have had to re-earn all of that, and the Phase 2 acceptance suite
— the only pixel-level evidence this product has that a window can be invisible to a screen
recording — is written against that module. Repurposing it kept that evidence pointed at the window
that most needs it. The main window took only the piece it actually needs from that machinery
(protection) and shares the bounds-persistence helper; `persistBoundsOnChange` was exported from
`overlay-window.ts` and is called by both, rather than transcribed twice.

One renderer bundle serves both. `loadRenderer` appends `?surface=main` or `?surface=session`, and
`app.tsx` renders `BaseApp` or `SessionSurface` from that parameter. There is no second Vite entry
and no second preload.

**`createWindowRouter` (`src/main/windows/window-router.ts`) is where "which surface is visible" is
decided, and it is Electron-free on purpose.** It takes a `RoutedWindow` interface of exactly three
methods — `show()`, `hide()`, `isVisible()` — so its tests pass plain fakes instead of a live
Electron window, and the whole state machine (launch, session started, session closed, "show the
base app", the `toggleVisibility` target, dock/tray activation, an OS-initiated close) is a pure
function of that state. Two constraints live inside it and are asserted by its tests: the session
window's `show` is the overlay's `restore()`, so no router path can steal focus mid-call; and
`sessionOnly` — the flag the acceptance harness sets — is a hard invariant, not a start-time hint,
so the base window stays hidden in _every_ path, and the session window is the target in every path.
Both of those started as review findings, not as first drafts.

### Per-session settings

`session:start` grew a second argument: a `SessionSettings` object with `audioMode`,
`captureDisplayId`, `transcriptionMode` and `reasoningMode`
(`src/shared/types/session.ts`). `SessionManager` stores it on `session.json`, and the capture
engine and the transcription service read it for the session's lifetime instead of reading the
global settings. Home seeds its controls from `AppSettings` and edits a draft copy **without ever
writing back**: changing the audio mode for one call does not change the default for the next one.
Sessions stored before this field existed fall back to the globals — `overlay-core` types it as an
opaque `settings?: Record<string, unknown>` so the core package never learns the desktop enums, and
the desktop side narrows it with `isSessionSettings`.

The renderer's single source of truth for "what session is running" is now the `session:changed`
broadcast from main, carrying `{ sessionId, profileSlug, startedAt, settings }` or `null`. Both
windows subscribe to the same broadcast, which is what makes the session window's provider correct
while the window is hidden but still mounted.

### What was built, moved and removed

**New in main:** `windows/main-window.ts`, `windows/window-router.ts`,
`windows/session-window-layout.ts` (the sizing rule), `windows/load-renderer.ts`, the
`session:changed` broadcast and the `sessionSettings` round trip in `session.ipc.ts` /
`session-manager.ts`, the session-window layout IPC, and the two new shortcut handlers in
`index.ts`.

**New in the renderer:** `features/base/` (the app frame and the sidebar), `features/home/` (Start a
session), `features/widget/` (both widget states, the timer, the profile block, the meters, the
display row), `features/panel/` (the tab strip, the Thread tab, the composer footer) and
`features/session-surface/` (the session window's composition, `useSessionCapture`, `useElapsed`,
`useWindowLayout`).

**Reused unchanged, and moved:** `ThreadView` and every bubble type, `AskPanel` (gained two optional
props — an already-translated `placeholder` and a `composerRef` — and nothing else), `use-capture.ts`
with the capture engine behind it, `useTranscriptionState`, `SessionProvider`, every main-process
module from Plan 1, the overlay window module and its store, and the shortcut registry. The level
meters moved from the capture card into the widget. The engine status line was extracted verbatim
from `live-thread-panel.tsx` into its own `features/thread/engine-status-line.tsx`, keeping its
`data-testid="engine-status"` and `data-status` attributes, and now sits at the top of the panel's
Thread tab. The shortcuts section of Settings became its own sidebar page.

**Removed:** `ShellPage` (the Overlay tab), `CapturePanel` and its standalone Start/Stop capture
card, `LiveThreadPanel` as a page, `SessionControls`, the tab bar in `app.tsx`, the
`capture.managedBySession` copy, and their tests — 1 193 lines deleted against 194 added in the
removal commit alone. What those tests covered is covered again at the new seams: the
`session-shared-state` guarantee moved into `session-surface.test.tsx` (both surfaces read the same
broadcast), and the deleted files' unique coverage came back as `engine-status-line.test.tsx` (all
six status branches) and `use-capture.test.tsx` (the permission re-check on mount, on window focus,
and its removal on unmount). Each of those three restorations was verified to fail before its
implementation existed.

**Copy that had to change with the shell:** History's empty state used to tell the user to "close a
session from the Overlay tab" — a tab this plan deletes. It now names the flow that exists, in both
catalogs.

### Gates

Every number below was produced on this machine on 2026-09-07 at `358a0a8`, with a clean working
tree. The `verify` run was repeated with `TURBO_FORCE=true` so no figure is a replayed cache log.

| gate                                                | result                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `bun run verify` (repo root)                        | exit 0                                                                       |
| `bun run lint` (oxlint `--deny-warnings`)           | `Found 0 warnings and 0 errors.`                                             |
| `oxfmt --check .`                                   | `All matched files use the correct format.`                                  |
| `turbo run check-types`                             | `Tasks: 11 successful, 11 total` · `Cached: 0 cached, 11 total`              |
| `turbo run test`                                    | `Tasks: 7 successful, 7 total` · `Cached: 0 cached, 7 total`                 |
| overlay-core suite inside `verify`                  | `Test Files 31 passed (31)` / `Tests 407 passed (407)`                       |
| desktop suite inside `verify`                       | `Test Files 76 passed, 1 skipped (77)` / `Tests 562 passed, 2 skipped (564)` |
| `cd apps/desktop && bun run test:e2e`               | 1 passed (1.2 s)                                                             |
| `cd apps/desktop && bun run test:e2e:transcription` | 1 passed (6.9 s)                                                             |
| `cd apps/desktop && bun run test:e2e:capture`       | 1 passed (1.9 s)                                                             |
| `cd apps/desktop && bun run test:e2e:overlay`       | 4 passed, 2 skipped (8.1 s) — see below                                      |
| `pgrep -fl whisper-server`                          | empty (exit 1) after the replay run                                          |

For scale against the branch point: Plan 1 finished at 463 desktop and 406 overlay-core tests. This
plan ends at 562 and 407 — a net +99 desktop tests, after deleting the old shell's ~600 lines of
test code.

Two things in that table need saying plainly rather than being left as a tick:

- **The overlay-acceptance suite's two skips are not new and are not this plan's doing.** They are
  covered in detail in the next section.
- **The first `test:e2e:overlay` run of this session failed**, on step 4b — the case that asserts
  hide/restore and a separate-process capture never move OS focus away from another app. It failed
  at `expect((await standInState(standIn)).isFocused).toBe(true)`, i.e. the _baseline_ assertion
  that the stand-in app holds focus at all, before the overlay is touched. Two immediate re-runs with
  nothing else driving Electron on this machine both passed 4/2. This matches what the ledger
  already recorded during the removal task: that case depends on obtaining real OS focus, so it
  needs the machine to itself. It is recorded here rather than skipped or silenced, because a test
  that needs exclusive use of the machine is a fact about the test, not noise to hide. It is not in
  CI; CI runs `app.spec.ts` only.
- **`bun run verify` is green but noisy.** 170 stderr lines in the cache-free run read "An update to
  `SessionProvider` inside a test was not wrapped in `act(...)`", emitted by many renderer test
  files. It comes from the provider's `session:changed` subscription updating state outside `act`.
  No assertion depends on it and the suite passes; it was first seen once during Block 1 and did not
  reproduce then, and it reproduces reliably now. Nothing in this plan fixed it.

This commit changes files under `docs/` only, so none of the numbers above can move; `verify` was
run again after the edits and did not.

### The manual pass — exactly what was driven, and what was not

**What was done.** The session window was driven and looked at in three states — collapsed with the
panel, expanded with the panel, expanded with the panel hidden — by a throwaway Playwright script
against the **built** app, with screenshots. There is no human at this keyboard, and the script was
deleted before committing. What the screenshots confirmed:

- The layout is right: the widget on top, the panel beneath it with its three tabs, the divider, the
  thread and the composer.
- The expanded card renders the profile block, the timer with the channel mode, live `ME` and `CALL`
  meters — the microphone was genuinely reading a level, not a stub — and the display row, which
  read "Display 1 (1512x982)".
- After the shortcuts landed, the widget's panel row read "Show the panel" with its accelerator,
  `Ctrl/Cmd + \`, beside it — sourced from the real binding rather than from the literal it
  replaced.

That pass also caught a real layout defect that no unit test could: the collapsed bar was taking the
whole surface and leaving the panel slot at zero height. It was fixed and then pinned by
**measurement** — the replay suite now reads the three boxes in the real window and asserts the
widget takes less than half the surface while the slot takes more; reverting the one CSS rule fails
it.

**What was not done.** Nobody performed the plan's full manual sequence by hand. Specifically, none
of these were exercised end to end by a person or by a script: Start from Home → widget → panel →
**Ask** → Stop as one continuous flow; a **second launch** while the app is running; a **quit
mid-session**. The single-instance lock, the coordinated quit and the Ask cutoff were all
demonstrated in Plan 1 and their unit and e2e coverage is unchanged, but the _new_ window routing
around them — second-instance activation now goes through `router.activate()` rather than showing
`getAllWindows()[0]` — has unit coverage and no manual observation. The owner is the first person
who will run that sequence.

### Content protection — what is proven and what is not

This is the requirement the owner has stated most emphatically: every window of this app is
invisible to screen capture, always. Here is the state of the evidence, exactly.

**Proven.**

- Both windows go through the same pair of decisions, `shouldEnableContentProtection` and
  `resolveContentProtection`, and both call `setContentProtection` immediately after construction —
  `main-window.ts:50-56` and `overlay-window.ts:140-146`. There is no second code path and no
  per-window choice.
- The dev-only "capture visible" debug override is applied to **both** windows together
  (`index.ts:366` passes `protectedWindows: [mainWindow, overlay]`), so it cannot leave one window
  exposed and the other protected.
- `resolveContentProtection` and the build gate `shouldEnableContentProtection` have their own unit
  tests.

**Not proven, and why.** The pixel-level acceptance steps — step 2, "an entire-display capture from
a separate process excludes the protected overlay", and step 3, its negative control on a build with
protection disabled — **self-skip on this machine**. Screen Recording permission is granted; the
suite's own preflight prints, verbatim:

```
[overlay-acceptance] Screen Recording permission: granted (ok=true)
[overlay-acceptance] Capture pipeline sanity: a plain, unprotected, full-area window was NOT found
in a real screen capture — this session's own windows are not reaching the actively-captured
display, so steps 2/3 cannot distinguish real content-protection from this
```

An unprotected control window is not found in a real capture either, so this session's windows never
reach the actively-captured display and an **absent marker would prove nothing**. The suite refuses
that false positive by design. This is a pre-existing environment limitation, already documented in
the Phase 2 entry above; it is not something this plan broke.

**Also true, and new with this plan.** Those acceptance steps launch the overlay app alone. Now that
there are two windows, **nothing at pixel level has ever exercised the base app window** — its
protection rests on the shared code path and on reading `main-window.ts`, not on an observation. And
neither `registerMainWindow` nor `registerOverlayWindow` has a unit test at all, because this
repository has no Electron mock harness.

Building that harness, or adding a two-window acceptance step, was deliberately **not** done at the
end of this plan: it is new infrastructure outside every task in it, and the new step could not run
on this machine either, for the reason above. The gap is recorded rather than closed. Closing it
needs either a machine where the acceptance suite's preflight passes, or an Electron mock harness —
and the first is worth trying before the second.

### Known gaps, deliberately left

Each of these is a real thing a maintainer would otherwise discover the hard way.

- **The expanded widget's bottom row falls below the fold when the panel is open.** With the widget
  expanded and the panel visible, the card's bottom row — Ask, Capture, and "Hide the panel" with
  its shortcut — needs scrolling to reach. The cause is the sizing rule itself: the window takes the
  panel's stored size, 680×760, whatever the widget is doing, while the expanded card alone is
  specified at 400×560, and 560 plus a usable panel does not fit in 760. The spec says "expanding
  the widget pushes the panel down" without saying the window grows, and every number it gives is a
  window size. There are two candidate fixes and they are not equivalent: **grow the window when
  both are open** — 1 248 px tall on a 982 px display, so it needs a work-area clamp and Electron's
  `screen` API inside what is today a pure function — or **trim the expanded card**, whose Ask and
  Capture duplicate the composer sitting directly beneath them. That is the owner's product
  decision, not a defect that was missed; the controls are reachable by scrolling, so nothing is
  unusable today.
- **`togglePanel` shipped dead against `toggleVisibility`, and was fixed after this entry was first
  written.** Both defaulted to `CommandOrControl+\` — the spec's own default for the panel toggle
  colliding with the binding `toggleVisibility` has held since Phase 3. `globalShortcut.register`
  binds one accelerator to one callback: `toggleVisibility` registers first and keeps it, the second
  registration fails, and the shortcuts editor still shows the panel toggle as bound. So the action
  added in Block 4 never fired on default settings, and neither its own tests nor its review caught
  it, because every one of them asserted the value the spec named rather than asking whether any two
  actions shared one. `togglePanel` now defaults to `CommandOrControl+Shift+\`: the new action moved
  rather than the shipped one, Shift keeps the mnemonic tie to the visibility toggle, and it matches
  how `scrollThread*` already vary an existing binding. The spec was corrected to match the code.
  The real fix is the guard — `shortcuts.test.ts`'s "never gives two actions the same default
  accelerator, on either platform", checked per platform column because the columns differ for the
  move actions and a collision can hide in one alone. Verified red against the collision before it
  was removed.
- **`useSession().lastDigestStatus` has no renderer.** It is tracked and unit-tested, but the
  component that displayed it — `SessionControls` — was deleted. The four `session.digest*` message
  keys are kept, unused, for the surface that will show it.
- **Per-channel capture error text has no renderer.** `capture.micError` and `capture.systemError`
  exist in both catalogs and nothing renders them. The widget's meters still show `denied` and
  `unavailable`, so a channel that failed _is_ visible — but not _why_ it failed.
- **A manual screenshot that fails, fails silently.** Both call sites — `panel.tsx:137` and
  `session-surface.tsx:65` — do `void window.api.thread.captureScreenshot()`, discarding both the
  `null` return that means "no screen source available" and any rejection. That orphans
  `thread.captureUnavailable`, `thread.capturing` and `thread.captureButton`.
- **Home and Settings word the same four engines differently.** Home reads "Gemini Live · streaming
  — Not built yet"; Settings reads "Gemini Live (not built yet)". Home follows the spec's copy
  deliberately; if one voice is wanted, reconcile Settings to Home rather than the reverse.
- **Smaller items parked while the plan ran**, all non-blocking: `router.start()` waits on both
  windows' `ready-to-show` with no timeout and no `did-fail-load` path, so a window that never
  paints leaves a blank app; `moveSession` in `index.ts` checks the router's target and then acts on
  the overlay directly; `stillWanted()` in `use-session-capture.ts` calls `session.getCurrent()`
  with no `.catch()`, the same shape as the pre-existing `transcription.getState()` call beside it,
  so an IPC rejection would surface as an unhandled rejection; no end-to-end test covers the base
  app's own close path now that the window-ordering test is gone; `BaseApp` fetches profiles and
  history on every render regardless of the active page; and the version line reads the deprecated
  `navigator.platform` because `DesktopApi` carries no platform field and adding an IPC channel for
  it was out of scope.

### Deliberately out of scope

Named here so nobody reads their absence as an oversight — all four are the spec's own non-goals:

- **The Answers and Checklist tab bodies.** The tabs exist, switch, and carry real `role="tab"`
  semantics; their bodies say the tab is coming. The panel's shape is final so the next plan fills
  them without moving anything.
- **The richer History** the screens show — sessions grouped into threads, tags, search, "start the
  next one in this thread", feeding a digest into a profile. History keeps exactly what it did,
  inside the new sidebar.
- **Cloud transcription and local reasoning.** "Cloud, your keys", "Gemini Live · streaming" and the
  local answer model render, disabled and labelled, exactly as Settings already labels them.
- **Choosing a spoken language.** Plan 1 always sends `language=auto`; the select shows "Detect
  automatically" and nothing else is selectable.

### Judgment calls made this plan

- **The overlay module was repurposed, not duplicated.** Reasons above; the cost is that the Phase 2
  acceptance suite still launches the overlay app alone and therefore still proves nothing about the
  base window.
- **Each block stayed runnable on its own.** The old Overlay tab survived through Block 4 and was
  deleted only in Block 5, so every pull request in the stack could be checked out and used. The
  price was one merged pull request (#15) that changed nothing visible, which is exactly what it was
  designed to do and was still worth saying out loud.
- **The engine labels on Home went through the catalog with new keys**, rather than reusing the
  Settings keys whose copy differs from the spec's. The alternative was a Spanish build showing raw
  English on the screen the redesign was about.
- **The sizing defect was reported, not patched.** See "Known gaps": it has two legitimate fixes
  with different products behind them.
- **The focus-sensitive acceptance case was recorded, not skipped.** Marking it `skip` or adding a
  retry would have hidden a real property of the test.
- **No Electron mock harness was built at the end of the plan** to cover `registerMainWindow` /
  `registerOverlayWindow`. New infrastructure at a plan's close, with no failing test demanding it,
  is how a plan stops ending.

### Clean-room confirmation

No path under `cheating-daddy-cris/` was opened, listed, grepped or searched in this plan. Every
module named in this entry is freshly authored TypeScript composing this repository's own
primitives. The one module in scope with prior-app ancestry is
`src/main/shortcuts/global-shortcuts.ts`, adapted from Kaipu under ADR-0005 back in Phase 3; this
plan added two registry entries to it and changed nothing about its structure. `git status`
immediately before this commit showed documentation files only; the throwaway Playwright screenshot
scripts used for the visual pass were deleted before their commits.

## Phase 11 — Detached panel window

**Date:** 2026-09-07
**Status:** implemented. The session surface is no longer one window with two glued regions: the
widget and the panel are two independently placed, independently remembered windows, shipped as two
stacked pull requests — **#22** (three surfaces, the panel's own protected window, the router, the
renderer split, and the Ask-cutoff broker) and the pull request this commit is part of (the shortcut
set, the accelerator adapter, display recovery, the e2e follow-through and these records). The spec
and the plan arrived in **#21**. 16 commits, 92 files, +3563/−1130 against `c68d42f` — the commit
that carried the plan — of which 89 files and +3056/−1088 are under `apps/` and `packages/`. The
design is `docs/specs/2026-09-07-detached-panel-window-design.md`; the plan is
`docs/superpowers/plans/2026-09-07-detached-panel-window.md`. The plan's execution ledger is **not**
in the repository (`.superpowers/sdd/` is gitignored), so everything from it a future reader needs —
every gate number, every ruling, every gap left open — is written out here rather than referenced.

This entry supersedes the "The session surface" and "Shortcuts" halves of the previous section,
"Phase 11 — Two-surface session flow". Everything else in that entry still stands, **including every
gap it lists as not done**; the two it named that this plan closed are called out under "Known gaps"
below, and the rest are still open.

### The three windows, in a paragraph

```text
base app ──(Start a session)──▶ widget  +  panel ──(Stop)──▶ base app
                                  │         │
                          never hides    ⌘\ shows / hides it
```

`main` is unchanged: a normal window with the sidebar. The session surface splits in two.
The **widget** (`?surface=widget`, the old session window renamed) is the bar or the card —
always on top, frameless, transparent, content-protected, sized from its own state
(`SESSION_WINDOW_SIZES`: collapsed 640×72, expanded 400×560) and never resizable. The **panel**
(`?surface=panel`, new — `src/main/windows/panel-window.ts`) carries the tabs, the thread and the
composer: always on top, frameless, content-protected, resizable, with its own minimum of 360×320
and a default of 680×760. One renderer bundle still serves all three; `loadRenderer` appends the
surface and `app.tsx` branches on it. `createWindowRouter` gained `panel` beside `main` and
`widget`: `onSessionStarted` shows both session windows and resets the panel to visible,
`onSessionClosed` hides both and brings the base app back, and `togglePanel` flips the panel and is
a no-op with no session. The harness flag the acceptance suite sets — now `widgetOnly` — is still a
hard invariant rather than a start-time hint: under it, neither `main` nor `panel` is ever shown, in
every path, through the two private funnels `showMain()` and `showPanel()` that are the only places
either window is revealed.

### Why two windows, and why the widget never hides

The two-surface plan put both regions in one window, "always together". Running it showed they want
different parts of the screen: the widget belongs where your eyes already are, small, over the call;
the panel is where you read a transcript and type, and that wants a different corner entirely. One
window cannot give them that — move one and the other follows, size one and the other is squeezed.
That squeeze was a shipped defect, recorded as the first known gap of the previous entry: the window
took the panel's stored size whatever the widget was doing, so the expanded card's bottom row fell
below the fold. Splitting the windows dissolves it rather than patching it. `resolveSessionWindowSize`
lost its "panel shown → the stored panel size" branch, `SessionWindowLayout` narrowed to
`{ widget }`, and each window is now the size its own content asks for.

**Nothing hides the widget.** That is a decision, not an omission, and `window-router.ts` says so in
its own comment. The widget is the status light: the elapsed time and the two `ME`/`CALL` meters are
the only reference a person has that the app is still listening. The app is invisible to screen
capture by construction — the person on the other end of the call never sees it — so hiding it
protects nobody and costs the one thing it is there for. `toggleVisibility` was therefore **retired**
rather than repointed at some other window, and `togglePanel` took the `⌘\` it freed: the frequent
action deserves the short chord, which is the whole point of the swap. The panel does hide, because
a transcript covering a third of the screen genuinely gets in the way.

The widget also **lost its Ask button**. It promised something the app does not do — there is no
answer without a typed question — so its real meaning was "open the panel and let me type", which is
what the panel toggle beside it already says honestly. Removing it also removed the only path that
pressed a button in one window expecting a caret to land in another, which across two windows would
have needed a main-process relay and a focus decision on every press. The focus rule the spec writes
down — a click moves focus because the click did it, a global shortcut never does, an arriving
answer never does — needed no new machinery to hold, because after that removal there was no
cross-window focus path left to govern.

### The regression this plan found in itself

This is the most important thing in this entry, and it is written out in full because three review
gates passed the defect before the fourth caught it.

**What broke.** Moving the composer into the panel's own window silently broke Ask's capture cutoff.
`use-ask.ts` freezes a cutoff at the moment you press Ask, and `markCutoff()` reads the live VAD
frame index off the capture rigs — which exist **only in the window that owns capture**. `AskPanel`
now renders in the panel window, a separate renderer whose capture engine never runs, so
`captureEngine.getSnapshot().isRunning` was always `false` and the frozen cutoff was always `null`.
Main's `ask-session.ts` guards its whole settle barrier on `if (cutoff && …)`, so with `null` the
barrier was skipped for every Ask of every session: Ask stopped waiting for speech that was still
being transcribed, and could never emit `context-incomplete`. The spec for this change says that
behaviour stays intact. It did not.

**Why the tests could not see it.** `use-ask.test.ts` mocks `captureEngine.getSnapshot()` to return
`isRunning: true`. Every unit test of the Ask path therefore ran in a world where the engine was
running in the same renderer as the composer — the exact condition the split had just removed. The
mock was not wrong when it was written; it stopped describing reality the moment the composer moved,
and nothing in the suite was positioned to notice. It took a reviewer reading the two windows
against each other to find it, not a red test.

**What was done about it.** Fixed inside the same block rather than deferred, as Task 4b. Main now
brokers the cutoff: the panel asks main (`ask:cutoff-request` / `ask:cutoff-reply`,
`src/main/ipc/ask-cutoff.ipc.ts`), main asks the widget's `webContents`, and the answer is passed
into `ask()` unchanged — so `use-ask`'s freeze-then-ask shape and `ask-session.ts`'s barrier were
never touched. No session, no widget window, or no answer within `ASK_CUTOFF_LIMIT_MS` (500 ms) all
degrade to `null`, which is exactly the value the old code produced when capture legitimately was
not running. A follow-up fix moved the widget's listener out of the capture engine's run lifecycle
into `use-cutoff-requests`, mounted by `WidgetSurface` for the window's whole life, so a **paused**
or failed capture is _answered_ — with `null` — rather than left to time out; pausing is a
first-class control, and half a second of nothing on that path would have been a stall dressed up as
a safeguard.

**The evidence the original defect never had.** The replay e2e now exercises the round trip for
real: mid-session, from the panel's page, it asserts the brokered cutoff is **not** null and that
`lastFrameIndexByChannel.system` is greater than zero, and after Stop that it is null again. It is
negative-controlled — flipping the mid-session assertion fails while showing **239 live VAD frames**
crossing widget → main → panel. The unit side added 7 broker cases, 2 engine cases, 4 `use-ask`
cases, the `ask-panel` regression case and a `broadcastSeen` race case, all confirmed red first; the
regression case failed with literally `expected null not to be null`. The timing test for the paused
path watches the request through a sentinel and never advances the fake clock, so a settled value
can only be a real reply, and it was mutation-checked both ways.

### Shortcuts: one retired, four renamed, one added

Thirteen actions ship (`SHORTCUT_ACTIONS`), the same count as before: `toggleVisibility` left and
`gatherWindows` arrived, so the registration counts in the fixtures did not move — which is what an
honest fixture edit looks like.

| Action                                | macOS         | Windows / Linux | Change                              |
| ------------------------------------- | ------------- | --------------- | ----------------------------------- |
| `togglePanel`                         | `⌘\`          | `Ctrl+\`        | took the retired chord              |
| `showBaseApp`                         | `⌘⇧H`         | `Ctrl+Shift+H`  | unchanged                           |
| `moveWidgetUp/Down/Left/Right`        | `⌥↑ ⌥↓ ⌥← ⌥→` | `Ctrl+↑ …`      | renamed from `moveOverlay*`         |
| `gatherWindows`                       | `⌥⇧G`         | `Ctrl+Shift+G`  | new                                 |
| `toggleClickThrough`                  | `⌘M`          | `Ctrl+M`        | widget only; the panel stays usable |
| `captureScreenshot`                   | `⌘↩`          | `Ctrl+Enter`    | unchanged                           |
| `previousAnswer` / `nextAnswer`       | `⌘[` / `⌘]`   | same            | act on the panel's thread now       |
| `scrollThreadUp` / `scrollThreadDown` | `⌘⇧↑` / `⌘⇧↓` | same            | as above                            |

`toggleVisibility` is gone from `SHORTCUT_ACTIONS`, from `ShortcutHandlers`, and from both message
catalogs. `moveOverlay*` became `moveWidget*` because with two session windows "overlay" no longer
names one of them. The collision guard added in the previous plan — "never gives two actions the
same default accelerator, on either platform" — stays, is byte-identical, and still passes: all
thirteen accelerators are unique per platform column and `CommandOrControl+\` appears exactly once.

**Migration cost, stated plainly.** `sanitizeShortcuts` iterates the action list, so a stored
`settings.json` simply drops the retired and renamed keys and takes the new defaults. **Anyone who
had rebound `toggleVisibility` or any `moveOverlay*` loses that rebinding silently** — no notice, no
migration, no carry-over of the old accelerator onto the new key. It is small, it was accepted
deliberately rather than overlooked, and it is written here because the person it happens to will
otherwise have no way to find out what happened.

### Accelerators are written in the running platform's own alphabet

The app used to render `Ctrl/⌘ + ⇧ + \` and `Alt + ↑` — two systems' notation in one string, and on
a Mac a key called Alt that the keyboard calls ⌥. `formatAccelerator(accelerator, platform)`
(`features/settings/shortcut-accelerator.ts`) now maps each token through one of two label tables and
joins them the platform's own way: macOS with no separator (`⌘⇧\`, `⌥↑`), Windows and Linux with `+`
(`Ctrl+Shift+\`, `Alt+Up`). `CommandOrControl` → `⌘`/`Ctrl`, `Alt` → `⌥`/`Alt`, `Shift` → `⇧`/
`Shift`, `Control` → `⌃`/`Ctrl`, `Return` → `↩`/`Enter`, and the four arrow key names → `↑↓←→` on
macOS only. `Meta`/`Super` read `⌘` on a Mac and `Win` on a PC rather than being folded into Ctrl,
because on a PC they are a real, different key.

**The stored accelerator strings did not change, and this is the point of the whole task.** `Alt+Up`
is exactly what `globalShortcut.register` expects, and Electron already maps it onto Option at
registration time on macOS. Renaming the token would break registration. Only the _display_ moved.
A reviewer confirmed it the only way it can be confirmed: `git diff` on `src/shared/types` across
the task's range is empty.

The platform itself comes from a new adapter rather than from a guess: `app.getPlatform()` on
`DesktopApi` resolves `"mac" | "windows" | "linux"` in main from `process.platform`
(`platformFromNodePlatform` in `shared/types/platform.ts`), and a `PlatformProvider` seeds it inside
`bootstrap()`'s `Promise.all` so no component renders before it is known. That adapter also replaces
the deprecated `navigator.platform` in the sidebar footer — a "smaller item parked" in the previous
entry, now closed — and the footer reads `macOS`/`Windows`/`Linux` through the message catalog
rather than the internal token, because a person reading a footer expects the name their OS calls
itself, not `mac`.

The test that exists to protect this had a real hole and it was found in review. As first written it
only asserted that no rendered macOS accelerator contains "Alt" or "Ctrl" — so a future action bound
to Tab, Space, Home or Delete would have rendered that English word on a Mac and the test would have
passed, which is the exact defect one key name over. It now asserts the real invariant: **no part of
a rendered macOS accelerator is a multi-letter ASCII word, function keys excepted.** Verified red by
removing the `Up` glyph, which fails naming the action and the string — `moveWidgetUp renders as
"⌥Up"`.

### When a display disappears, and bringing the windows back

A panel dragged onto a second monitor is stranded when that monitor is unplugged: its saved bounds
point at a screen that no longer exists, and no shortcut a person has to remember is an acceptable
answer to a window they cannot reach. `src/main/windows/display-recovery.ts` is a pure module with
no Electron import — `isReachable(bounds, workAreas, minVisible = 80)` is true only when some work
area overlaps the bounds by at least 80 px on both axes, so a sliver peeking onto a surviving
display does not count as reachable; `rehomeBounds(bounds, fallback)` centres the window's own size
on the fallback work area, flooring both axes. `index.ts` subscribes to Electron's `display-removed`
and, for the widget and the panel independently, rehomes any window that is no longer reachable onto
`screen.getPrimaryDisplay().workArea`, persisting through each window's own store — the widget only
ever persisting `{x, y}`, since its size is derived and never stored, and the panel persisting the
full rectangle.

`gatherWindows` (`⌥⇧G` / `Ctrl+Shift+G`) is the manual half, for windows that are merely inconvenient
rather than lost: both move to the work area of the display under the cursor. It took **two fix
rounds after the implementation**, and both are worth recording because the same mistake caused
them. The first version centred each window independently, which put a 640×72 widget on top of a
680×760 panel — "bring them here" handing back a stack. The second centred the widget and then placed
the panel beside it through `firstPanelPosition`: better, and still an overlap, caught by a reviewer
doing the arithmetic by hand for an ordinary laptop — on a 1440-wide work area the widget lands at
x=400, the panel wants x=1052, and the clamp pulls it back to 760, on top of the widget across its
whole height. Placing them one at a time was the error. `gatherLayout(workArea, widget, panel)`
decides for the **pair**: side by side with the widget on the left and the pair centred whenever
640 + 12 + 680 fits across the work area, and stacked when it does not, because a row that cannot fit
cannot be laid out as a row and a stack at least keeps both reachable. Its tests assert what actually
matters rather than only the coordinates — that the two rectangles do not intersect — on a laptop, on
an external display, and on a work area too narrow for a row.

### What was built, moved and removed

**New in main:** `windows/panel-window.ts` (the panel's window, its size constants and the pure
`firstPanelPosition` helper), `windows/display-recovery.ts`, `ipc/panel.ipc.ts` (the panel's collapse
request plus two read-only visibility channels — a `panel:is-visible` query and a
`panel:visibility-changed` broadcast driven by the window's own `show`/`hide` events, so it cannot
go stale; the only writer is the collapse request, which goes through `router.togglePanel()`),
`ipc/ask-cutoff.ipc.ts` (the broker), the
`app:get-platform` handler in `ipc/app.ipc.ts`, a second bounds store on `panel-window.json`, and the
`display-removed` subscription.

**New in the renderer:** `features/panel-surface/` (the panel window's composition), `app/platform-context.tsx`,
`features/widget-surface/use-cutoff-requests.ts` and `use-panel-visibility.ts`.

**Moved:** `features/session-surface/` became `features/widget-surface/` in full — the surface, its
capture hook, the elapsed timer and the window-layout hook, with their tests.

**Removed:** the widget's Ask button and its `widget.ask` message key in both catalogs;
`toggleVisibility` and the four `shortcuts.moveOverlay*` key pairs; `resolveSessionWindowSize`'s
panel branch and the `panel` half of `SessionWindowLayout`; the e2e layout measurement described
below.

**Shared:** `AppSurface` is now `"main" | "widget" | "panel"` with a validating `resolveSurface`
fallback (a stored or hand-typed `"session"` falls back to `main`), and `Platform` plus
`platformFromNodePlatform` live in `shared/types/platform.ts`. `applyPlatformActions` — which the
panel needed and the overlay window already had — was consolidated into
`overlay/platform-overlay-actions.ts` rather than transcribed a second time; that file's only
Electron import is `import type { BrowserWindow }`, so it stays runtime-Electron-free and its pure
test keeps passing.

### The e2e suites

The suites followed the windows in two steps rather than one, deliberately. The mechanical half —
every `surface=session` lookup becoming `surface=widget` — landed with the rename itself, because
leaving a merged block's suites red was not acceptable. Two regressions the block introduced were
found by running the suites rather than by reading them: the acceptance harness could no longer find
the widget (in marker mode it loads a `data:` page with no `?surface=`, so all four lookups fell
through to `getAllWindows()[0]`, which with three windows is the base app that harness keeps hidden,
and every wait timed out), and the replay suite was still reading the panel's tabs, thread and engine
status from the widget's page. Both were fixed there.

The replay suite now resolves a third window by `surface=panel` and reads the Thread tab, the
`engine-status` line and the `[data-speaker="them"]` bubbles from the panel's own page, switches the
panel's own tabs, and asserts the brokered cutoff described above. **The layout measurement was
deleted rather than repaired.** It proved the widget did not swallow the panel's slot inside one
shared window — a real defect that shipped once. There is no shared window and no slot any more:
each surface owns a window the other cannot take space from, so what it guarded is structurally
impossible rather than merely absent, and a comment where it stood says exactly that.

`capture.spec.ts` was the one suite still describing the old world when this task started, in a way
that read as green: its `visibleWindows` helper looked up `surface=session`, a surface that no longer
exists, so the lookup resolved to `undefined`, `undefined` read as "hidden", and the post-Stop
assertion passed without ever observing the window it named. It now reads all three surfaces by
their real names and asserts that Stop leaves `{ main: true, widget: false, panel: false }` — the
panel included, because a panel still floating over the base app after Stop is exactly the failure
two windows make possible. It was negative-controlled rather than assumed: flipping the panel's
expectation to `true` fails after the full 15 s poll, reporting the real value read back from the
running app, so the assertion observes a window rather than a name that resolves to nothing. Its
meter assertions were already correct and were left alone. Three stale comments across the suites
that still said "two windows created in the same tick" were corrected to three.

### Gates

Every number below was produced on this machine on 2026-09-07, at `05b3aaa` with this commit's own
e2e edits in the working tree and nothing else uncommitted. The `verify` run was repeated with
`TURBO_FORCE=true` so no figure is a replayed cache log. Nothing after this table changes a file
under `apps/` or `packages/`, so none of these numbers can have moved since.

| gate                                                | result                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `bun run verify` (repo root)                        | exit 0                                                                       |
| `bun run lint` (oxlint `--deny-warnings`)           | `Found 0 warnings and 0 errors.`                                             |
| `oxfmt --check .`                                   | `All matched files use the correct format.`                                  |
| `turbo run check-types`                             | `Tasks: 11 successful, 11 total` · `Cached: 0 cached, 11 total`              |
| `turbo run test`                                    | `Tasks: 7 successful, 7 total` · `Cached: 0 cached, 7 total`                 |
| overlay-core suite inside `verify`                  | `Test Files 31 passed (31)` / `Tests 407 passed (407)`                       |
| desktop suite inside `verify`                       | `Test Files 85 passed, 1 skipped (86)` / `Tests 613 passed, 2 skipped (615)` |
| `cd apps/desktop && bun run test:e2e`               | 1 passed (1.3 s)                                                             |
| `cd apps/desktop && bun run test:e2e:transcription` | 1 passed (7.1 s)                                                             |
| `cd apps/desktop && bun run test:e2e:capture`       | 1 passed (3.6 s)                                                             |
| `cd apps/desktop && bun run test:e2e:overlay`       | **4 passed, 2 skipped** (8.8 s) — the two skips are the pixel-level steps    |
| `cd apps/desktop && bun run test:e2e:credentials`   | 2 passed (1.3 s)                                                             |
| `pgrep -fl whisper-server`                          | empty (exit 1) after the replay run                                          |

The overlay suite's two skips are **skips, not passes**, and are the same pre-existing environment
limitation described under "Content protection" below. Every other suite ran every test it has.

For scale against the branch point: the previous plan ended at 562 desktop and 407 overlay-core
tests. This plan ends at **613 desktop** and 407 overlay-core — a net **+51 desktop tests**, across
the panel window's placement helper, the router's panel paths, the platform mapping, the accelerator
adapter, the cutoff broker on both sides, the panel surface, and display recovery.

`verify` is green but still noisy: the cache-free run emits **170** stderr lines reading "An update
to `SessionProvider` inside a test was not wrapped in `act(...)`", the same count and the same cause
the previous entry recorded. No assertion depends on them and nothing in this plan addressed them.

### The manual pass — exactly what was driven, and what was not

There is no human at this keyboard; every "manual" check below was a throwaway Playwright script
against the **built** app, written outside `e2e/` and deleted before committing.

**What was driven and observed.**

- Two separate windows on screen, with no panel node in the widget's DOM and no widget node in the
  panel's, two meters in the widget and zero in the panel, and no Ask button in the widget.
- Both windows dragged to different corners, the app quit and relaunched, a session started again —
  each came back where it was left, from its own store.
- The Shortcuts page read with a real launched build and a screenshot: every row shows macOS symbols
  only, and the sidebar footer reads `macOS`.
- `gatherWindows` end to end through the **real OS-level** shortcut — `osascript` driving System
  Events, not a simulated call into the handler — with both windows read back afterwards and their
  new positions checked against the centring arithmetic.

**What was not driven.** The `display-removed` recovery path has **never been exercised against real
hardware**: this machine has exactly one built-in display, confirmed with `system_profiler`. It is
unit-tested only. Nobody performed the plan's full manual sequence by hand either — Start → widget →
panel → Ask → Stop as one continuous flow, a second launch while the app runs, or a quit mid-session
— exactly as the previous entry recorded; the window routing around them has unit coverage and no
human observation.

### Content protection — what is proven and what is not

**Proven.** All three windows go through the same pair of decisions, `shouldEnableContentProtection`
and `resolveContentProtection`, and each calls `setContentProtection` immediately after construction
— for the panel, a reviewer read the file rather than trusting the comment and confirmed there are
only three declarations and no window method between `new BrowserWindow` and the protection call.
The dev-only "capture visible" debug override is applied to all three windows together
(`registerOverlayIpc`'s `protectedWindows`), so it cannot leave one exposed and another protected;
that list growing from two entries to three is the whole change on that side.

**Not proven, and why.** The pixel-level acceptance steps — an entire-display capture from a separate
process must exclude the protected window, and its negative control on an unprotected build — still
**self-skip on this machine**, and the third window inherits that gap unchanged. The suite's own
preflight finds that a plain, unprotected, full-area window is _also_ absent from a real screen
capture, meaning this session's windows never reach the actively-captured display; an absent marker
would therefore prove nothing, and the suite refuses that false positive by design. This is the
pre-existing environment limitation documented in the Phase 2 entry. **It is not made worse by this
plan and it is not fixed by it.** Closing it needs either a machine whose preflight passes or an
Electron mock harness, and the first is worth trying before the second.

### Known gaps, deliberately left

Each with the reason it is still open.

- **The `display-removed` recovery is unit-tested only.** Four pure cases cover `isReachable` and
  `rehomeBounds`; nothing has ever unplugged a monitor and watched a window come home, because this
  machine has one display. This is the gap most likely to hide a wiring mistake, since the pure half
  is proven and the Electron half is not.
- **The paused-widget cutoff path is unit-tested but not end to end.** The replay suite's post-close
  `null` comes from main's `isSessionActive()` short-circuit, not from the widget's new `null` reply,
  so the "ask while paused" path has unit coverage only. Driving Pause plus an Ask through a real
  replay run is more e2e surface than this change warranted.
- **`firstPanelPosition` clamps position and not size.** Its signature returns `{x, y}`, so a panel
  whose stored size is larger than the work area is placed inside it but not shrunk to fit. Inherent
  to the helper's shape; noted rather than fixed.
- **`OverlayWindowStateStore`'s minimum is below `PANEL_MIN_SIZE`.** No user-visible effect —
  Electron's own `minWidth`/`minHeight` enforce the real floor on the panel — so the two floors were
  left disagreeing rather than one being moved for tidiness.
- **The renamed move actions still describe themselves as "the overlay window".** The keys became
  `shortcuts.moveWidget*`; their label and description copy was carried over verbatim and still says
  "Move overlay up" / "Moves the overlay window…" in both catalogs. The rename was scoped to
  identifiers on purpose; the copy is a product-wording decision, not a mechanical one.
- **`Meta`/`Super` in the accelerator label tables are dead against today's shipped set.** They are
  kept deliberately for `recordedHotkeyToAccelerator`'s `Mod` pass-through, so a person who records
  such a combo gets a correct label.
- **Everything the previous entry lists as not done is still not done**, with two exceptions this
  plan closed: the expanded card's bottom row falling below the fold (dissolved by splitting the
  windows) and the sidebar footer's deprecated `navigator.platform` (replaced by the platform
  adapter). `lastDigestStatus` still has no renderer, per-channel capture error text still has no
  renderer, a failed manual screenshot still fails silently, Home and Settings still word the four
  engines differently, `router.start()` still waits on `ready-to-show` with no timeout, and the rest
  of that list stands as written, including the 170 unwrapped-`act` warnings noted in the gates
  above.

### Deliberately out of scope

Named so nobody reads their absence as an oversight — all of them are the spec's own non-goals:

- **Ask without a typed question.** Answering from the call's recent speech, and a shortcut to
  trigger it, is a reasoning capability rather than a window change; mixing them would have put two
  unrelated failure modes in one branch. When it lands its answers appear in the Answers tab like any
  other, so there is no surface here to redo.
- **A focus-taking "let me type a question" shortcut.** The focus rule reserves the exception; no
  binding uses it today. The rule is written now so adding it later changes nothing else.
- **The Answers and Checklist tab bodies**, the richer History, cloud transcription and local
  reasoning, and the spoken-language choice — all still out of scope, exactly as the previous entry
  records.

### Judgment calls made this plan

- **The cutoff regression was fixed inside its own block, not deferred.** It was found by a review
  at the end of Task 4, and shipping a block whose Ask silently skipped its barrier — with the fix
  filed for later — would have put a known-broken behaviour in a mergeable pull request. The cost is
  an IPC round trip on the Ask path, collapsible later if main ever tracks frame indices itself.
- **`gatherWindows` shipped as an empty handler for the length of one task.** An action cannot be
  bound before it exists in the registry, and splitting the registry change from the behaviour kept
  that task mechanical. Both briefs named the other, so a reviewer seeing an empty handler was seeing
  the plan rather than an oversight.
- **The e2e rename crossed a block boundary.** Renaming the surface broke every `surface=session`
  lookup, and the task that owned the e2e rewrite was in the next block. Rather than end a mergeable
  block with red suites, the four-line lookup rename travelled with the rename that caused it.
- **The panel window has no unit test of its own construction**, only of its pure placement helper.
  This repository has no Electron mock harness, and building one at the end of a plan, with no
  failing test demanding it, is how a plan stops ending — the same call the previous entry recorded.
- **Two floors and one duplication were left alone**, listed above, because moving them would have
  been tidying rather than fixing.

### Clean-room confirmation

No path under `cheating-daddy-cris/` was opened, listed, grepped or searched in this plan. Every
module named in this entry is freshly authored TypeScript composing this repository's own primitives.
The one module in scope with prior-app ancestry is `src/main/shortcuts/global-shortcuts.ts` and the
`SHORTCUT_*` types beside it, adapted from Kaipu under ADR-0005 in Phase 3; this plan retired one
registry entry, renamed four and added one, and changed nothing about their structure. The throwaway
Playwright scripts used for the visual and `gatherWindows` passes were written outside `e2e/` and
deleted before their commits.

## Phase 11 — In-app model download

**Date:** 2026-09-07
**Status:** implemented. The app fetches, verifies and manages its own Whisper model weights instead
of handing the person a shell command, shipped as **one pull request** — the one this commit is part
of — carrying six code commits and these records. The design is
`docs/specs/2026-09-07-in-app-model-download-design.md` and the plan is
`docs/superpowers/plans/2026-09-07-in-app-model-download.md`; both arrived on the
`docs/in-app-model-download` branch, which this pull request targets, so the owner merges the open
stack in order. The code half is 35 files, +1678/−32 against `fd1e04d` — the commit that carried the
spec and the plan — every one of them under `apps/` and `packages/`; this commit adds the
documentation on top. The plan's execution ledger is
**not** in the repository (`.superpowers/sdd/` is gitignored), so everything from it a future reader
needs — every gate number, every ruling, every gap left open — is written out here rather than
referenced.

Nothing in the two previous entries is superseded, and **every gap they list as not done is still not
done** — this plan closes none of them. What it does close is the sentence the execution plan itself
wrote under Phase 11: "Plan 1 ships one honest status line and a hardcoded model."

### What changed, in a paragraph

```text
before:  model missing ──▶ "run this shell command"
after:   model missing ──▶ Settings ▸ Transcription model ▸ Download   (the app fetches it)
         engine missing ─▶ "run this shell command"                    (still true — ADR-0012 Stage 2)
```

`src/shared/models/whisper-catalog.json` is now the one list of which model weights this app offers,
what they must hash to, and which Hugging Face revision their URLs pin. `model-download.ts` fetches
one, resuming an interrupted transfer and verifying it by SHA-256 before it is ever visible at the
path the locator resolves. `models.ipc.ts` is the main-process subsystem behind
`window.api.models` — list, download, cancel, remove. `ModelSection` in Settings shows both entries,
what is on disk, live progress, and a radio per row that decides which model the next session
transcribes with. `setupInstructions` no longer prints one command for both halves.

### One catalog, two readers

The catalog is a curated compatibility list rather than a directory listing: two entries, `small.en`
(`ggml-small.en.bin`, 487 614 201 bytes, English only) and `large-v3-turbo`
(`ggml-large-v3-turbo.bin`, 1 624 555 275 bytes, all languages), both MIT, both pinned to whisper.cpp
`v1.9.2` and to Hugging Face revision `5359861c739e955e79d9a303bcbc70fb988958b1`. Each entry carries
`benchmark: null`, and the shape validator refuses any other value — the field exists so the
benchmark the roadmap requires has somewhere to land, and until it runs the app has nothing to claim.
`medium.en` is deliberately not a third entry, for the same reason.

**Why one file feeds both readers.** Before this, `setup-local-runtimes.sh` held its own
`model_sha256()` `case` block and its own `HF_REVISION`, and the app held its own idea of which
models exist. Those were two lists that agreed by luck. A digest updated in one and not the other is
not a loud failure: it is a download that runs to completion and then fails verification, with
nothing on either side to read that explains why. The script now reads the same JSON through
`bun -e` (`model_field` for per-entry values, `catalog_field` for the catalog-level
`sourceRevision`), so there is exactly one place a checksum is written down — and
`catalog.test.ts` asserts it: it reads the script, proves the file is non-empty and contains
`WHISPER_TAG` first, then asserts the script matches no `model_sha256` and contains none of the
catalog's digests. Asserting the absence of something is how a test passes against a file it failed
to find, so the guard on the file's own content is the load-bearing half of that test.

`catalog.ts` validates the JSON once at module load and throws on a malformed catalog — a broken
catalog fails at startup rather than silently offering nothing to download. `catalogEntry(id)` is
the only id-to-entry resolver in the codebase, which is what makes the traversal safety below real
rather than a second check to keep in sync.

### The download

`downloadModel` (`src/main/transcription/model-download.ts`) streams into `<file>.partial` and only
a SHA-256 match against the catalog earns a `renameSync` onto the real path — the same
write-then-rename shape `overlay-window-state.ts` uses, for the same reason: a crash mid-write must
never leave something that looks finished. **A file at the real path is always a verified file.**

- **Resume.** An existing `.partial` is stat'd and its size sent as `Range: bytes=<n>-`. A `206`
  appends; **anything else — typically a `200` from a host that ignored the range — truncates and
  starts over**, because appending a whole body onto an existing partial produces a corrupt file
  roughly twice the size. That case was added to the plan at dispatch time; it is a real thing hosts
  do, and it is tested.
- **Verify.** The completed `.partial` is hashed in one streaming pass over the file rather than
  alongside the write loop, because a resumed transfer has to hash the bytes that were already there
  too. Nothing buffers 1.6 GB in memory at any point.
- **Failure.** A checksum mismatch unlinks the partial before returning: a body that already hashed
  wrong is not a resumption point, and resuming it would fail forever. A **transport error** —
  the connection going away, which over a 1.6 GB transfer is the failure most likely to actually
  happen — returns `failed` with a readable message and **leaves the partial in place to resume
  from**. That test did not exist in the first implementation; it was the one untested path in the
  function, and it was folded into a fix round rather than deferred.
- **Cancel.** Leaves the partial exactly where it is, so cancelling now and resuming later costs
  nothing.
- **Progress** is bytes received against the catalog's exact byte count — including the bytes already
  on disk at the start, so the fraction is of the whole file rather than of this attempt. A wrong
  `bytes` value in the catalog would be a lying progress bar, which is why the two sizes above are
  measured values and are asserted by name in `catalog.test.ts`.

### The models subsystem

`registerModelsIpc({ modelsDirectory, isSessionActive, broadcast, download })` is composed in
`index.ts` inside `app.whenReady()` like every other subsystem, takes `whisperModelsDirectory(userData)`
for its layout and `sessionManager.isSessionActive` for its gate, and never imports `BrowserWindow` —
broadcasting is injected.

**Every model id arriving over IPC is untrusted input, and it is resolved through `catalogEntry`
before it ever becomes a path.** An id like `"../../etc/passwd"` is simply an unknown model, rejected
without being joined onto anything; there is no separate traversal check that could drift from the
catalog, because a path is never built from a raw id at all — only from the entry the catalog itself
returned. Its test asserts the rejection _message_, not merely that something threw, so a typo in the
test's own setup cannot pass it.

Two refusals, both deliberate and both plain rejections rather than silent queues: **a download while
a session is running** (a 1.5 GB transfer competes with the call for the same network, and the person
is on a call), and **a second concurrent download** (single-flight is global, not per-id, which is
what "one at a time" meant). `remove` unlinks only the verified final file and is a no-op when it is
absent; any `.partial` is deliberately left alone.

`whisperModelsDirectory` was extracted during the same fix round so the `<userData>/models/whisper`
layout has exactly one definition, with `whisperModelPath` building on it rather than repeating the
segments.

### The control, and what it may not say

`ModelSection` (`src/renderer/src/features/settings/model-section.tsx`) sits in Settings beside the
transcription mode. It lists both catalog entries **in catalog order, never re-sorted**, each showing
its size (`465 MB`, `1.5 GB`, formatted from the catalog's byte count in binary units — never a
number copied out of documentation), its language scope, and the one action that applies: Download,
Cancel while a transfer is live with a `received of total` figure, or Delete when it is on disk.
Deleting is offered because these are gigabyte files and an app that can only accumulate them is an
app that fills a disk. During a session every action is disabled and `models.blockedBySession` says
why. A `checksum-failed` outcome is surfaced as its own message rather than as a generic error.

The line above the rows — `Next session uses: <model>` — reads `AppSettings.transcriptionModelId`,
the persisted choice, not the live engine's `modelId`. So it stays true of the next session while one
is already running, and it survives a restart.

**What it may not claim.** The interface states download size (a catalog fact) and what is on disk (a
filesystem fact). It never describes one model as more accurate, better, faster or recommended, and
it does not order the list in a way that implies it — the recommendation is gated on a benchmark
nobody has run, and Plan 3 adds it with the words that go with it. A test outlives the task to hold
that line, and it is not vacuous: it waits for a real model id to appear in the rendered text before
asserting which words are absent, so an empty render fails it rather than passing it.

### The gap this plan found in itself

The control shipped able to download a model nobody could select.

`index.ts` constructed `TranscriptionService` with `modelId: DEFAULT_WHISPER_MODEL_ID` — a constant
fixed for the app's lifetime. "Next session uses: large-v3-turbo" was therefore true only because it
could never say anything else, and a downloaded `small.en` was a 465 MB file the app would never
open. This was **the spec's omission, not the implementer's**: its control section lists the name,
the size, what is on disk, the action, progress and the next-session line, and leaves _selection_
implicit — while the execution plan's own deliverable names it first ("selection, disk state,
progress, startup error, and whether it will be used next session").

It was closed inside the block rather than recorded for later, because a control that downloads
models nobody can choose is half a feature and the fix was contained. `AppSettings` gained
`transcriptionModelId`, validated through `catalogEntry` both in `settings.ipc.ts` and in the store's
`sanitize()`, falling back rather than ever reaching a bad path. `TranscriptionService` takes
`getModelId()` instead of a construction-time value and **reads it once per `start()`, capturing the
answer on the run** — so a session already running keeps the model it started with while the next one
picks up the current selection. That is the half that makes the line honest rather than merely true
today, and both halves have their own test: one changes the getter's answer between two starts and
asserts each run used its own value (a test that only checked the first start would pass against the
old code too), the other changes it mid-run and asserts the running session does not move.

Verified in a real launch and a real relaunch by the implementer: the line followed the selection
live with **zero** download calls, and the choice survived a full quit against the same `userData`
directory.

### The instruction, split

`setupInstructions` printed one shell command covering both halves. That stopped being true the
moment the app could fetch a model itself, so it now composes per missing piece:

- **model missing** → "Open Settings, find "Transcription model", and download it there." No script.
- **engine missing** → the script, unchanged, plus the sentence that it cannot be downloaded.
- **both** → both, with the script line noting it also places the model file.

Two new tests pin the split, and both were confirmed to fail against the old always-print-everything
behaviour before being kept. The strings stay literals in the main process rather than becoming i18n
keys: this text is a diagnostic detail main hands the renderer, which frames it with the translated
`transcription.error`, and the main process builds a translator only for native chrome (the tray).
`packages/i18n` gained the `models` namespace for the control itself, in both `en.json` and `es.json`.

What did **not** change is what happens when the model is missing: the session still starts, capture
still runs, and the status says the engine cannot start. A session that records audio and takes
screenshots is worth more than a refusal.

### Why the binary is still a shell script

This is ADR-0012's own split, not an omission this plan overlooked.

Model weights are public artifacts on someone else's host, and fetching one needs a URL, an exact
size and a checksum — all three of which the catalog now carries. An **executable this app runs**
needs its own release channel, code signing under the app's identity, notarisation, and an
entitlement review of the JIT and library-validation relaxations these runtimes force. The ADR puts
that in Stage 2, before the first external binary, and says in as many words that runtime executables
have their own distribution and verification, and that **downloading model weights does not install a
working engine**.

So after this change the app downloads its own model and still needs
`apps/desktop/scripts/setup-local-runtimes.sh` for `whisper-server`. That is a smaller gap than the
one before it, and it is the gap the ADR planned for.

### Gates

Every number below was produced on this machine on 2026-09-07, at `e1e0d06` with this task's
`runtime-locator` change and its two new tests in the working tree and nothing else uncommitted. The
`verify` run used `TURBO_FORCE=true`, so no figure is a replayed cache log. Nothing after this table
changes a file under `apps/` or `packages/`, and `verify` was run again, cache-free, after these
documentation files were written: exit 0, every figure identical.

| gate                                                | result                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `bun run verify` (repo root)                        | exit 0                                                                       |
| `bun run lint` (oxlint `--deny-warnings`)           | `Found 0 warnings and 0 errors.`                                             |
| `oxfmt --check .`                                   | `All matched files use the correct format.`                                  |
| `turbo run check-types`                             | `Tasks: 11 successful, 11 total` · `Cached: 0 cached, 11 total`              |
| `turbo run test`                                    | `Tasks: 7 successful, 7 total` · `Cached: 0 cached, 7 total`                 |
| overlay-core suite inside `verify`                  | `Test Files 31 passed (31)` / `Tests 407 passed (407)`                       |
| desktop suite inside `verify`                       | `Test Files 89 passed, 1 skipped (90)` / `Tests 647 passed, 2 skipped (649)` |
| `cd apps/desktop && bun run test:e2e`               | 1 passed (1.5 s)                                                             |
| `cd apps/desktop && bun run test:e2e:transcription` | 1 passed (7.2 s)                                                             |
| `cd apps/desktop && bun run test:e2e:capture`       | 1 passed (5.9 s)                                                             |
| `cd apps/desktop && bun run test:e2e:overlay`       | **4 passed, 2 skipped** (9.2 s) — see the flake below                        |
| `cd apps/desktop && bun run test:e2e:credentials`   | 2 passed (1.3 s)                                                             |
| `pgrep -fl whisper-server`                          | empty (exit 1) after the replay run, and again after every suite             |

The desktop suite's skip is one file, `src/main/ai/prompt-caching-verification.test.ts` (2 tests, 2
skipped) — the pre-existing skip, unchanged by this plan. The overlay suite's two skips are the
pixel-level capture steps, **skips and not passes**, self-skipped by the suite's own preflight for
the environment reason the Phase 2 entry documents: a plain, unprotected, full-area window is also
absent from a real screen capture on this machine, so an absent marker would prove nothing. Not made
worse by this plan and not fixed by it.

**The overlay suite's step 4b flaked once and is recorded rather than hidden.** Its first run here
failed at `expect((await standInState(standIn)).isFocused).toBe(true)` — the assertion that hide,
restore and a separate-process capture never move real OS focus away from the other app. Two
immediately subsequent runs of the same suite passed it (4 passed / 2 skipped, 9.2 s and 8.9 s). That
test asks the operating system a question about real window focus while other processes on this
machine are free to answer it differently; nothing in this plan touches windows, focus or the
overlay. It is called out because a reader who hits it should know it has been seen before rather
than treat it as a new regression, and because "it passed on the second try" is the whole truth here.

`verify` is green and still noisy: the cache-free run emits **171** stderr lines reading "An update
to `SessionProvider` inside a test was not wrapped in `act(...)`", the same cause the two previous
entries recorded. No assertion depends on them and nothing in this plan addressed them.

For scale against the branch point: the previous plan ended at **613** desktop tests and 407
overlay-core. This plan ends at **647** desktop and 407 overlay-core — a net **+34 desktop tests**.
The intermediate gates, from the ledger, were green at every commit, and they are also where the +34
comes from: **617** after the catalog (+4), **623** after the downloader (+6), **629** after the
models subsystem (+6), **636** after the control (+1 for the fix round's transport-error test and +6
for the control itself), **645** after the selection fix (+9, across the validated setting, the
per-session getter and the radio rows), and **647** now (+2 for the split instruction).

### What was not verified, and known gaps

Each with the reason it is still open.

- **No download has ever run against Hugging Face from this machine.** Both models were already on
  disk here, so the real network path — HF's redirect to its CDN, whether that CDN answers `206` for
  a ranged request on these URLs, and what a resume across it actually does — has never been
  exercised. Every download test runs against a local `node:http` server that this repository
  controls, which is what makes the resume, truncate, checksum-failure, cancel and transport-error
  cases deterministic; it is also exactly why they cannot speak for the real host. **This is the
  largest gap in the plan.**
- **No e2e suite downloads a real model, on purpose.** 1.6 GB is not a test. The end-to-end proof
  that a downloaded model actually runs is the existing replay suite, which starts the real
  `whisper-server` against a real model already on disk and asserts real transcript bubbles — it
  passed here in 7.2 s and left no child behind.
- **`settings.ipc.ts` still has no test file of its own.** A pre-existing gap rather than a
  regression, but the new `transcriptionModelId` validation lives in it and is therefore exercised
  only indirectly — through the store's `sanitize()` test and through the renderer's fake API.
  `models.ipc.test.ts` is the pattern for whoever closes it.
- **The models directory is no longer known in two places** (closed in the fix round), but
  `catalog.ts`'s header still names no specific ADR file, referring to "docs/adr" generally. The
  implementer flagged it rather than guessing a number, which was the right instinct; it is left for
  whoever writes the ADR that governs the catalog.
- **Nobody has watched a real download in the interface**, for the same reason as the first gap: this
  machine has both models, so the not-downloaded state was exercised through a scratch `userData`
  profile and the progress states through tests, not through a live 1.6 GB transfer.
- **Everything the two previous entries list as not done is still not done**, and this plan closes
  none of it. `lastDigestStatus` still has no renderer, per-channel capture error text still has no
  renderer, a failed manual screenshot still fails silently, Home and Settings still word the four
  engines differently, `router.start()` still waits on `ready-to-show` with no timeout, the
  `display-removed` recovery is still unit-tested only, the renamed move actions still describe
  themselves as "the overlay window", and the rest of both lists stands as written.

### Deliberately out of scope

Named so their absence is not read as an oversight — all of them are the spec's own non-goals:

- **The runtime binary**, for the reasons under "Why the binary is still a shell script": its release
  channel, signing, notarisation and entitlement review are ADR-0012 Stage 2, scheduled with Phase 10.
- **The guided transcription setup** — asking for a meeting language and an accuracy-versus-resource
  preference and resolving them to a model — is Plan 3, and it is what unlocks the recommendation
  this control is forbidden to make.
- **The reasoning model's own control** is Plan 4. The transcription half of Phase 11's "two
  independent controls" deliverable is done; the reasoning half is not, and the deliverable stays
  unticked for that reason.
- **A per-session model override.** `SessionSettings` is where one would land; today the choice is a
  persisted setting read at the start of each session, which is what "next session uses" means.
- **`medium.en` as a third catalog entry**, and any benchmark provenance: the roadmap adds a model
  only when a benchmark earns it a distinct user-facing recommendation.
- **A catalog update that migrates anything.** The catalog carries a `revision` so a stored selection
  can be reviewed against the catalog it was made from; a catalog change never downloads or
  substitutes anything on its own.

### Judgment calls made this plan end

- **The selection gap was closed inside the block, not filed.** Shipping a mergeable pull request
  whose new control could download a model the app would never load would have put a known-half-built
  feature in front of a reviewer with a note attached. The cost was one extra task at the end of the
  block.
- **The transport-error test was added after the review rather than dispatched separately**, because
  it belonged to code that was already written and reviewed, and because two implementers on this
  branch stage with `git add -A` — folding it into a controller fix round kept the commits honest.
- **The setup instruction's strings stayed literals.** Moving them into `packages/i18n` would have
  meant giving the main process a translator it needs for exactly one string, on a path that already
  crosses into a translated frame in the renderer.
- **A person who already ran the script needs no migration**, and none was written. The script and
  the app agree on `<userData>/models/whisper/ggml-<id>.bin`, so an existing model simply reads as
  already downloaded and the control offers Delete. Nobody re-downloads what they have.

### Clean-room confirmation

No path under `cheating-daddy-cris/` was opened, listed, grepped or searched while these records were
written. Every module this plan adds — the catalog and its validator, the downloader, the models IPC
subsystem and the Settings control — is freshly authored TypeScript composing this repository's own
primitives; none of it falls under ADR-0005's two approved Kaipu subsystems, and no code was copied
from either prior repository.

## Phase 11 — Ask about the call

**Date:** 2026-09-08
**Status:** implemented. Ask no longer requires typing: a global shortcut answers the question you
were just asked, from the payload main already assembles, and the panel's Answers tab lists what
came back instead of saying "coming in the next update". Shipped as **one pull request** — the one
this commit is part of — carrying six code commits and these records. The design is
`docs/specs/2026-09-07-ask-about-the-call-design.md` and the plan is
`docs/superpowers/plans/2026-09-07-ask-about-the-call.md`; both arrived on the
`docs/ask-about-the-call` branch, which this pull request targets, so the owner merges the open
stack in order. The code half is 41 files, +1093/−106 against `9ee3e11` — the commit that carried
the plan — every one of them under `apps/` and `packages/`; this commit adds the documentation on
top. The plan's execution ledger is **not** in the repository (`.superpowers/sdd/` is gitignored),
so everything from it a future reader needs — every gate number, every ruling, every gap left open —
is written out here rather than referenced.

Nothing in the three previous entries is superseded, and **every gap they list as not done is still
not done** — this plan closes none of them. What it does close is two things the detached-panel
entry named as deliberately out of scope: "Ask without a typed question", and the Answers half of
"the Answers and Checklist tab bodies". **The Checklist tab keeps its placeholder, deliberately.**

### What changed, in a paragraph

```text
before:  Ask ─▶ click into the composer, type out what you were just asked, press Ask

after:   ⌘⇧A ─▶ main ─(no session: no-op)─▶ the panel ─▶ the ask the panel already runs
                                                             │  question: null
                                            ┌────────────────┴────────────────┐
                                            ▼                                 ▼
                              the provider receives              the durable event records
                              main's instruction                 null — "asked about the call"
                                                                            │
                                                       Thread bubble + Answers tab read
                                                       "About the call"  ◀─────┘
```

`AskRequest.question` widened from `string` to `string | null`, where `null` means "nobody typed
one". `src/main/ai/ask-session.ts` substitutes a fixed instruction for it while assembling the
payload it already assembles. `src/main/ipc/ask.ipc.ts` validates the widened field and gained one
broadcast. `src/main/index.ts` binds a new rebindable action, `askAboutTheCall`. `AskPanel`
subscribes to that broadcast and runs the ask. `AnswersTab` is new. Everything else — the payload,
the barrier, the streaming, the provider call, the durable event, the Answers badge — is what was
already there.

### Main relays; it never originates the ask

The shortcut fires in main. **Main does not run an ask.** It sends one message to the panel window
(`IPC_CHANNELS.askAboutTheCall`, via `AskIpc.broadcastAskAboutTheCall()`), and the panel runs the
ask it already knows how to run.

That is a deliberate refusal to build a second entry point. The whole ask pipeline lives in the
renderer: `useAsk`'s state machine, the streamed preview, the refusal messages, and the "recent
speech is still processing" decision a person answers with wait / answer / cancel. An ask
originated in main would have had to reproduce that or reach in and drive it, and either way the
feature would have had **two owners** — two places to change when the state machine changes, and
two chances for them to disagree about what "already asking" means. The relay costs one IPC message
and leaves exactly one ask path in the app, which is what D15's "a single entry point for asking"
already said.

The relay targets the **panel window alone**, resolved fresh on every call rather than captured
once, because that window is destroyed and recreated across the app's lifetime. Three tests hold
it: it sends to the panel and not to every window, it re-resolves between two calls, and it does
nothing when there is no panel. The handler in `index.ts` is guarded on `router.isSessionActive()` —
with no session there is no conversation to ask about, so the shortcut is a no-op rather than an
error. On the receiving side the subscription ignores the broadcast while an ask is already
streaming, because a held shortcut fires it repeatedly and each press would otherwise stack another
ask onto the same conversation.

### The instruction, and why its second sentence exists

Verbatim, exported from `src/main/ai/ask-session.ts` as `ASK_ABOUT_THE_CALL_INSTRUCTION` so its own
test can assert it rather than retype it:

> Answer the most recent question directed at me in this conversation, using my material. If nobody
> has asked me anything, say so in one line rather than inventing a question.

**Why it lives in main.** The renderer never composes a prompt — a constraint this repository has
held since Phase 8 — and main already assembles the entire payload: the profile's instructions, the
notes, the history, the checklist, the transcript up to the ask's cutoff, and any screenshot. The
composer contributes exactly one field, `question`; this path supplies that field itself. The
substitution is one expression, `request.question ?? ASK_ABOUT_THE_CALL_INSTRUCTION`, sitting beside
everything else that goes into the same request. Writing it in the renderer would have put half a
prompt in a window that has never held one, and would have made prompt wording a thing two processes
share.

**Why the second sentence.** It is the load-bearing half. Handed "answer the most recent question
directed at me" when nobody has asked anything, a model does the helpful thing: it invents a
plausible question and answers it. That output is indistinguishable from a real answer — same shape,
same confidence, grounded in the same notes — so the person acts on an answer to a question nobody
asked. "Say so in one line rather than inventing a question" is what turns a fabrication into an
honest miss. Both sentences ship.

The instruction is English because it is a prompt, not product copy: the model reads the
conversation's own language from the transcript and answers in it. It is deliberately **not** in the
message catalogs, and after the second defect below was fixed it is not in `src/renderer` either —
`src/renderer/src/test/no-composed-prompt.test.ts` reads `ask-session.ts`'s raw source off disk,
extracts the literal by concatenating the string literals in its declaration (it never imports
across the process boundary), and greps every `.ts`, `.tsx`, `.css`, `.html`, `.json` and `.md` file
under `src/renderer` for it. It throws by name if the constant is ever renamed, so it cannot pass
vacuously against a file it failed to find.

### The barrier is shared, and its test passes with no new code

Two tests were written, run and kept:

- `waits on the same barrier for a no-text ask as for a typed one`
- `surfaces the pending-speech decision for a no-text ask too`

**Neither of them required a line of implementation.** The barrier in `ask-session.ts` runs on
`cutoff && prepareContext`, a condition a `null` question satisfies exactly as a typed one does, so
both were green the moment they were written. That was predicted in the plan's pre-flight scan and
stated in the implementer's brief before it started, so that nobody would report it as a tautology.

**It is written out here for the opposite reason: so nobody deletes them as tautologies.** A typed
Ask can reasonably race the transcription — you knew what you were asking before you finished
typing. An ask _about what was just said_ cannot: its entire subject is speech that may still be in
the queue. The day somebody adds `if (question === null) skip the wait` — which would make the
shortcut feel faster, and is exactly the change a person tidying this path would reach for — those
two tests fail, and that is the only reason they exist. A test that passes on day one and fails on
the day the defect arrives is not weaker than one that goes red first; against a regression that has
not happened yet, it is the only kind that works.

### The Answers tab

`features/panel/answers-tab.tsx` replaces the "coming in the next update" body for the `answers`
tab. It filters the session's events to `kind === "ask"`, sorts by `t` defensively (the same
discipline `projectThread` already uses — the writer appends in order, a projection should not
assume it), and renders a flat chronological list of what was asked and what came back. With
nothing asked it reads `panel.answersEmpty` — "Nothing asked yet." / "Todavía no has preguntado
nada." — never `panel.comingSoon`.

It is deliberately **not** a second thread renderer: no focus ring, no screenshot attachment, no
live pending state, because every event it shows is already durable and complete. Thread shows asks
inline as they happen; Answers is the "find it again" view for when the thread has scrolled past the
answer you wanted, which is the whole reason that tab exists separately.

A no-text ask reads `panel.aboutTheCall` — "About the call" / "Sobre la llamada" — the same key the
thread's ask bubble uses for the same event.

### The shortcut

`askAboutTheCall`, default `⌘⇧A` on macOS and `Ctrl+Shift+A` elsewhere, rebindable like the rest.
**Fourteen actions ship now** (`SHORTCUT_ACTIONS`), up from thirteen; nothing was retired or
renamed this plan. The collision guard added two plans ago — "never gives two actions the same
default accelerator, on either platform", computed generically from `SHORTCUT_DEFINITIONS` rather
than from a hardcoded pair list — is byte-identical and still green, which is what _proves_ `⌘⇧A`
was free rather than assuming it. `shortcuts.askAboutTheCall.label` / `.description` are in both
catalogs, so it appears on the Shortcuts page and can be rebound like any other.

### The two defects this plan found in itself

Both are written out in full, because both were found by review rather than by a red test, and both
are about the same sentence: _answer the question you were just asked, using my material._

#### 1. The ask could answer with the wrong profile

**What broke.** `ask-panel.tsx` resolved the profile an ask ran against as
`profileSlug || profiles[0]?.slug || ""` — from `useProfiles()`, a list the panel window fetches
**once, at its single mount, with no invalidation channel**, plus a local `<select>`. It never asked
the session which profile the session was actually using; the file did not import `useSession` at
all. So the composer could sit on a stale or simply different profile, and the ask would answer
using **another profile's notes** — while the session it belongs to used a different one.

**How it was found, and what nobody had noticed.** A reviewer, at the end of Task 3, checked whether
a guard the implementer had described as "defensive" was actually reachable. It was. The evidence
had been sitting in a screenshot taken earlier in this project: a session running on **"Design
review"** with the composer's select reading **"Interview"**. Nobody read it as a defect until the
reachability question was asked. The reviewer classified it as pre-existing and not blocking; that
severity call was overruled. For a feature whose entire sentence is "using my material", answering
from another profile's material is the failure that matters most — and the shortcut path is worse
than the composer's, because it has no visible selector at all, so nobody can even see which profile
answered.

**The fix.** `AskPanel` reads `currentSession.profileSlug` from `useSession()`, which follows the
session's own live broadcast rather than a one-time fetch. **The composer's profile select was
removed entirely**, along with the `ask.profileLabel` key in both catalogs: a session carries
exactly one profile by construction — Home refuses to start without choosing one — so asking against
any other profile is incoherent under the two-surface design, not merely inconvenient. With no
session the composer is disabled rather than looking submittable and silently doing nothing. Its
regression test asks using the session's profile while a _different_ profile sits first in the
profiles list, so it fails against the old code rather than passing by coincidence.

#### 2. The person was shown a prompt they never wrote

**What broke.** `runAsk` persisted the substituted instruction onto the durable `ask` event, so the
**thread's** ask bubble rendered that paragraph as though the person had typed it — the app
apparently talking to itself. This was live from the moment the substitution landed, two tasks
before the Answers tab existed; the tab inherited the defect rather than introducing it, and nothing
was ever merged with it.

**How the fix was found.** Task 4's implementer had to tell a no-text ask apart in order to hide the
instruction, and the stored event carried no flag to tell it by — so it duplicated
`ASK_ABOUT_THE_CALL_INSTRUCTION` verbatim into the renderer and compared full string equality. It
disclosed the drift risk itself rather than leaving it silent. That duplication is what exposed the
real fix: **the honest signal did not exist yet, so it had to be made to exist rather than
pattern-matched out of a paragraph.** What the model receives and what the log records are two
different things.

**The fix.** `AskEvent.question` became `string | null`. Main sends the instruction to the provider
and records `request.question` unchanged on the event — which on this path is `null`, because what
was actually asked is _nothing_. Both surfaces render `null` as `panel.aboutTheCall`;
`isValidSessionEvent` accepts it; `projectThread` passes it through unchanged and never substitutes
an empty string; `AskThreadRow.question` widened with it. The exported `transcript.md` renders
`**Q**: About the call` rather than the literal word `null`. Old persisted question strings still
render verbatim — nothing pattern-matches or "fixes" them. The renderer's duplicate is gone, and
`no-composed-prompt.test.ts` (above) is what keeps it gone.

The split itself is asserted in **one** test — `records question: null on the durable event while
the provider still receives the instruction` — deliberately, and its own comment says why: two
separate tests would let a future change satisfy each independently and still be wrong, which is
precisely the failure this fix exists to close.

### Gates

Every number below was produced on this machine on 2026-09-08, at `c8a8862` with nothing
uncommitted. The `verify` run used `TURBO_FORCE=true`, so no figure is a replayed cache log.
Nothing after this table changes a file under `apps/` or `packages/` — this commit touches `docs/`
only — so none of these numbers can have moved since.

| gate                                                | result                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `bun run verify` (repo root)                        | exit 0                                                                       |
| `bun run lint` (oxlint `--deny-warnings`)           | `Found 0 warnings and 0 errors.`                                             |
| `oxfmt --check .`                                   | `All matched files use the correct format.`                                  |
| `turbo run check-types`                             | `Tasks: 11 successful, 11 total` · `Cached: 0 cached, 11 total`              |
| `turbo run test`                                    | `Tasks: 7 successful, 7 total` · `Cached: 0 cached, 7 total`                 |
| overlay-core suite inside `verify`                  | `Test Files 31 passed (31)` / `Tests 411 passed (411)`                       |
| desktop suite inside `verify`                       | `Test Files 91 passed, 1 skipped (92)` / `Tests 671 passed, 2 skipped (673)` |
| `cd apps/desktop && bun run test:e2e`               | 1 passed (1.1 s)                                                             |
| `cd apps/desktop && bun run test:e2e:transcription` | 1 passed (6.9 s)                                                             |
| `cd apps/desktop && bun run test:e2e:capture`       | 1 passed (2.1 s)                                                             |
| `cd apps/desktop && bun run test:e2e:overlay`       | **4 passed, 2 skipped** (8.5 s)                                              |
| `cd apps/desktop && bun run test:e2e:credentials`   | 2 passed (1.2 s)                                                             |
| `pgrep -fl whisper-server`                          | empty (exit 1) after the replay run, and again after every suite             |

The desktop suite's skip is one file, `src/main/ai/prompt-caching-verification.test.ts` (2 tests, 2
skipped) — the pre-existing `GEMINI_API_KEY`-gated skip, unchanged by this plan. The overlay suite's
two skips are the pixel-level capture steps, **skips and not passes**, self-skipped by the suite's
own preflight for the environment reason the Phase 2 entry documents: this run printed it again —
"a plain, unprotected, full-area window was NOT found in a real screen capture", so an absent marker
would prove nothing. Not made worse by this plan and not fixed by it. Every other suite ran every
test it has, and no suite flaked on this run.

The intermediate gates, from the ledger, were green at every commit, and they are also where the
count comes from. Against the branch point's **647** desktop tests: **649** after the contract and
the shortcut action (+2), **657** after the instruction and the relay (+8), **661** after the
renderer subscription (+4), unchanged through the controller fix that made the relay's panel getter
required (`verify` exit 0, no count recorded), **665** after the Answers tab (+4), and **671** now
(+6 for the two defects above). overlay-core went **407 → 411** (+4), all of it in the last commit:
the widened `AskEvent`, the event-log validator, the thread projection and the Markdown transcript.
Net: **+24 desktop, +4 overlay-core.**

`verify` is green and still noisy: the cache-free run emits **176** stderr lines reading "An update
to `SessionProvider` inside a test was not wrapped in `act(...)`", the same cause the three previous
entries recorded (170, then 171). No assertion depends on them and nothing in this plan addressed
them.

### The review gates

Four review passes ran, all on Sonnet, each against a commit range rather than a description:

- **The contract** (`9ee3e11..807e05d`) — PASS/PASS, nothing raised. It went call site by call site
  through the widening and then grepped the repository for `question!`, `question as string` and
  `question ?? ""`: zero hits, which is the check that mattered. Widening a field to `string | null`
  touches every caller, and a task that casts instead of fixing them would compile and lie.
- **The instruction and the relay** (`807e05d..fcce115`) — PASS on spec compliance, one Important on
  quality, applied as a controller fix (`e7df391`) rather than deferred: `getPanelWindow` was
  optional on `RegisterAskIpcOptions`, mirroring an optional transcription dependency it did not
  actually resemble. That one can be genuinely absent in a real deployment mode; this one has a
  single production call site and a panel that always exists once bootstrap finishes, so optional
  bought nothing but six skipped fixture lines at the cost of letting "forgot to wire the relay"
  compile silently into a shortcut that does nothing. It is required now, and eight fixtures pass
  `getPanelWindow: () => null` with a comment saying why they have no panel.
- **The renderer subscription** (`fcce115..e7df391`) — PASS/PASS, and then the deeper finding that
  became defect 1 above.
- **The Answers tab and both fixes** (`e7df391..c8a8862`) — PASS/PASS, no Critical, no Important.

### What was verified by hand, and what was not

There is no human at this keyboard; every "manual" check below was a throwaway Playwright script
against the **built** app, written outside `e2e/` and deleted before committing.

**What was driven and observed.**

- **The real `⌘⇧A`, fired through the OS** — `osascript` driving System Events against a launched
  build with a profile created and a session running, not a simulated DOM event or a direct call
  into the handler. Two things were read back. First, the frontmost application was **identical
  before and after**: the global shortcut does not move focus, which is the rule this whole feature
  is built on, proved at OS level rather than asserted. Second, the panel answered "No Gemini API
  key is configured yet — add one in Settings before asking" — which proves the entire path is live
  (shortcut → main → panel → `useAsk` → `ask.ipc` → the provider gate) and refused for a real,
  named reason rather than silently doing nothing.
- **The panel read on screen after both fixes**: zero profile selects in the composer, no
  "coming in the next update" text anywhere, and the Answers tab's empty state reading "Nothing
  asked yet."

**What was not verified.** **What a model actually replies.** No test asserts it, by design — what
is testable is what was sent and what was waited for, and a claim about a model's output is not a
claim this repository can measure. The one live run above could not close that either: the
throwaway profile had no credential, which is why the honest refusal is the furthest the path was
driven. Whether the instruction's second sentence actually stops a model inventing a question has
therefore **never been observed**; it is a design argument, not a measurement.

### Known gaps, deliberately left

Each with the reason it is still open.

- **No test asserts what the model replies**, and none should. See above; this is the plan's own
  constraint, restated here so its absence is never read as an oversight.
- **The shortcut has no e2e coverage.** No suite presses `⌘⇧A`; the round trip was proved by the
  `osascript` run described above and by unit tests on both sides of the relay. Driving a global
  accelerator plus a real provider call through Playwright is more e2e surface — and more
  credentials — than this change warranted.
- **The exported transcript says "About the call" in English, always.**
  `renderTranscriptMarkdown` lives in `packages/overlay-core`, a pure package with no i18n, so a
  Spanish-language user reads "Sobre la llamada" in the panel and `**Q**: About the call` in the
  `transcript.md` the session writes. Left rather than threading a translator into a pure package
  for one string.
- **`RegisterAskIpcOptions.getPanelWindow` carries a stale doc comment above its real one**, left
  over from when it was optional and still saying it may be absent. The code and the second comment
  are correct and the field is required; only the first block is wrong. Noted rather than fixed
  because this commit touches `docs/` only.
- **The disabled composer with no session gives no visible reason**, relying on the `disabled`
  attribute alone, against this project's convention elsewhere. Disclosed by the implementer and
  ruled taste rather than defect, with an argument: `window-router.ts` shows the panel only inside
  `onSessionStarted` and hides it synchronously in `onSessionClosed`, so no shipped path puts a
  person in front of the panel without a session for any observable duration.
- **The Checklist tab still reads "This tab is coming in the next update."** That is the spec's own
  non-goal, not an omission — it is the obvious next slice and it is not this one. Its shape is
  final, so filling it in is a body swap and nothing else.
- **Everything the three previous entries list as not done is still not done**, and this plan closes
  none of it. `lastDigestStatus` still has no renderer, per-channel capture error text still has no
  renderer, a failed manual screenshot still fails silently, Home and Settings still word the four
  engines differently, `router.start()` still waits on `ready-to-show` with no timeout, the
  `display-removed` recovery is still unit-tested only, the paused-widget cutoff path is still not
  proved end to end, the renamed move actions still describe themselves as "the overlay window", no
  download has ever run against Hugging Face from this machine, `settings.ipc.ts` still has no test
  file of its own, and the rest of all three lists stands as written.

### Deliberately out of scope

Named so nobody reads their absence as an oversight — all of them are the spec's own non-goals:

- **No widget button.** The widget lost its Ask in the previous plan for good reasons: it promised
  an answer without a question, which the app could not give. It can now — and the widget is still a
  status light and a set of controls for the call, not a second place to put Ask. The composer and
  this shortcut are the two ways to ask, and each is honest about what it is.
- **No new provider call shape and no new context.** Same payload, same barrier, same streaming,
  same durable event, same Answers badge.
- **The Checklist tab body**, the richer History, cloud transcription and local reasoning, the
  guided transcription setup (Plan 3) and the reasoning-model control (Plan 4) — all unchanged and
  all still out of scope.
- **A focus-taking "let me type a question" shortcut.** The focus rule written for the two-window
  split reserves the exception; no binding uses it, and this one deliberately does not.

### Judgment calls made this plan

- **Both defects were fixed inside the block rather than filed.** Answering with another profile's
  notes is a correctness failure and showing a person a prompt they never wrote is an honesty
  failure; shipping a mergeable pull request with either one filed for later would have put a
  known-broken behaviour in front of a reviewer with a note attached. They were ordered by severity
  and fixed at the source.
- **The composer's profile select was removed rather than repointed at the session.** Keeping a
  picker that can only ever hold one value is a control that lies about what it does. A session
  carries one profile by construction, so the picker had nothing to pick.
- **The optional relay getter was made required as a controller fix**, applied after the next
  task's commit landed rather than while it was in flight, because implementers on this branch stage
  with `git add -A` and an uncommitted change would have been swept into someone else's commit.
- **The instruction stayed a plain exported constant in `ask-session.ts`** rather than moving to
  `@shared/types` to be shared with the renderer. Sharing it was the Task 4 implementer's own
  suggestion for removing its duplicate; making the durable event honest removed the need for the
  renderer to know the text at all, which is a better answer than a shared constant and is now
  enforced by a test.
- **The barrier tests were kept though they passed on day one**, with their purpose written into
  their own comments and into this entry. A record that does not explain a test's purpose is how
  that test gets deleted by someone tidying up.

### Clean-room confirmation

No path under `cheating-daddy-cris/` was opened, listed, grepped or searched in this plan or while
these records were written. Every module named in this entry — the Answers tab, the relay, the
instruction and its substitution, the renderer subscription — is freshly authored TypeScript
composing this repository's own primitives. The one module in scope with prior-app ancestry is
`src/main/shortcuts/global-shortcuts.ts` and the `SHORTCUT_*` types beside it, adapted from Kaipu
under ADR-0005 in Phase 3; this plan added one registry entry and changed nothing about their
structure. The throwaway Playwright scripts used for the `osascript` shortcut run and the on-screen
panel check were written outside `e2e/` and deleted before this commit.

## Phase 11 — Local reasoning

**Date:** 2026-09-09
**Status:** implemented — **the wiring only, and no task in it downloads or runs a model.**
`reasoningMode: "local-llama"` now resolves to a real `ProviderPort` over `llama-server`'s
OpenAI-compatible API instead of a hardcoded refusal, and `localReasoningAvailable` is a real
computation instead of a hardcoded `false`. But every catalog entry ships marked `verified: false`
on purpose — measuring one is a separate, deferred task — so the app can never actually find a model
to run, and nothing in this block ever calls `startLlamaServer` from a live session. Shipped as **one
pull request** carrying 14 code commits and these records, on the `feat/local-reasoning` branch cut
from `docs/local-reasoning` (`52fe526`), which this pull request targets. The code half is 58 files,
+4108/−318 against `52fe526` — the commit that carried the plan — every one of them under `apps/` and
`packages/`; this commit adds the documentation on top. The design is
`docs/specs/2026-09-08-local-reasoning-design.md` and the plan is
`docs/superpowers/plans/2026-09-08-local-reasoning.md`. The plan's execution ledger is **not** in the
repository (`.superpowers/sdd/` is gitignored), so everything from it a future reader needs — every
gate number, every ruling, every gap left open — is written out here rather than referenced.

Nothing in the previous entries is superseded, and **every gap they list as not done is still not
done** — this plan closes none of them. What it closes is the sentence Phase 8's own comment carried
since it was written: "Phase 11 (local Whisper/llama) does not exist yet, so every caller in this
repository passes `false` today." Phase 11's reasoning half now exists. It still answers `false` in
every shipped build today — but now because nothing on disk is verified yet, not because the engine
was never built.

### What changed, in a paragraph

```text
before:  reasoningMode: "local-llama" ─▶ reasoning-session.ts hardcodes a refusal string
                                          naming the exact phase ("Phase 11 has not been built")
         confidential profile          ─▶ refuses the cloud because local reasoning does not exist

after:   reasoningMode: "local-llama" ─▶ createLocalProvider(baseUrl) ─▶ llama-server's
                                          OpenAI-compatible /v1/chat/completions, streamed as
                                          ProviderStreamEvents — reachable, but baseUrl is `null`
                                          in every shipped build (nothing here starts the server)
         confidential profile          ─▶ refuses because computeLocalReasoningAvailable() is
                                          false — no catalog entry is verified yet — not because
                                          the engine does not exist
```

`apps/desktop/src/shared/models/llm-catalog.{json,ts}` is a second catalog beside the Whisper one,
sharing its entry shape. `apps/desktop/src/main/reasoning/llama-process.ts` owns `llama-server`'s
child-process lifecycle the way `whisper-process.ts` owns Whisper's. `local-provider.ts` is the
`ProviderPort` over its API, including the image refusal. `reasoning-session.ts` gained a
`buildLocalPort` slot beside its existing `buildGeminiPort`, gated by the same
`ReasoningAccessToken` only `resolveReasoningAccess` can mint. `index.ts`'s
`computeLocalReasoningAvailable` replaces the hardcoded `false`. `language-model-section.tsx` is a
new Settings control, and Home's session-start `local-llama` option is driven by the same real
flag instead of a hardcoded `disabled`.

### The catalog: two entries, both honest about not being measured

`llm-catalog.json` ships two text-only, instruction-tuned GGUF models, both `verified: false`,
both `accepts: ["text"]`: `phi-3.5-mini-instruct` (Phi-3.5-mini-instruct-Q4_K_M.gguf, MIT, 23
languages) as the small default, and `llama-3.1-8b-instruct` (Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf,
Llama 3.1 Community License, 8 languages) as the larger option. Neither carries a `bytes` or a
`sha256` field — the `ModelEntry` union makes it a type error to smuggle either onto an unverified
entry, not merely a convention nobody checked. `whisper-catalog.json`'s two entries gained
`verified: true` and `accepts: ["text"]` in the same task, with their measured `bytes`/`sha256`
untouched. `isRunnable(entry)` narrows the union and is the only thing either the availability
computation or the control asks.

The `languages` lists come from each model's card, which is descriptive metadata about what a model
was trained on, not a performance claim — the "no measured claim before something measures it" rule
governs size, digest, accuracy and speed, none of which this catalog asserts about either entry.

### `llama-server`'s lifecycle, and the readiness profile it does not share with Whisper

`llama-process.ts` mirrors `whisper-process.ts`'s shape — an ephemeral port, `/health` polling before
anything is submitted with every probe's response body released, a `stop()` that actually reaps the
child, and identity-checked orphan cleanup — verified against a **real** binary
(`brew install llama.cpp`), not only a fixture. That measurement is what found the one thing that
justifies keeping this file's _readiness loop_ separate from Whisper's: **`llama-server` does not open
its port until the model is loaded**, so polling during load gets connection-refused, not a `503` the
way Whisper's readiness probe does. `llama-process.test.ts` has a dedicated fixture
(`FAKE_DELAY_LISTEN_MS`) that delays `server.listen()` so the connection-refused path is exercised for
real rather than argued by symmetry with Whisper's.

**Correction (I3, `final-review.md`):** an earlier draft of this entry, and of `llama-process.ts`'s
own module comment, attributed _all_ of the file's duplication with `whisper-process.ts` to that one
discovery. That overstates it. The readiness-profile difference genuinely justifies the readiness loop
staying separate — it changed real code, and is tested. It does not justify the roughly 200 of 339
lines that are duplicated regardless: `findFreePort`, `psStartTime`, `psCommand`, `listeningPid`,
`isAlive`, the whole record read/write/match logic (`readRecord`/`removeRecordOfRun`), `stop()`, and
`cleanupOrphaned*`'s body are not runtime-specific by any reading, and `llama-process.ts`'s own
comment on the readiness loop says as much — "the readiness loop below does not need to distinguish
the two, since both are simply 'not 200 yet'". What the two files genuinely share is the
directory-layout helper (`runtimes/<name>/<version>/<name>`, `models/<engine>/<file>`) in
`runtime-locator.ts`. The rest stayed duplicated because unifying two process-lifecycle modules is a
real refactor this block did not take on, not because the readiness-profile finding argued against it
— see the gaps list below, where it is now recorded as a named follow-up rather than implied closed.

**The `b10865`/`0.4.0` pairing is a deliberate invariant, not an unresolved discrepancy — corrected
here (M1, `final-review.md`).** An earlier draft of this entry called this a "discrepancy... left
open", which told a future reader to reconcile the two numbers. They must not be. `llm-catalog.json`'s
`runtime: "b10865"` is a _compatibility claim about a weight file_ — llama.cpp's per-commit `bNNNNN`
tag is the only scheme that expresses "this GGUF is known to run under this llama.cpp generation", and
it is a property of the file, not of what happens to be installed. `runtime-locator.ts`'s
`LLAMA_SERVER_VERSION = "0.4.0"` is a _filesystem path segment_ — its only job is to equal whatever an
installer writes to `<userData>/runtimes/llama-server/<version>/llama-server`, and Homebrew's formula
version (`llama-server --version` reporting `0.4.0 (build 10809, commit 5266f24da)` on this machine)
is the right scheme for it, because Homebrew is what ADR-0012 names as the interim source. Forcing
them equal would make one of them lie. Today the mismatch changes nothing either way: nothing reads
`entry.runtime` at all (both validators only assert it is a non-empty string; it is rendered nowhere
and compared to nothing), and `LLAMA_SERVER_VERSION` only builds a path that nothing populates (see
"nothing installs the binary either" above) — so `computeLocalReasoningAvailable` correctly finds it
absent regardless of which number either constant carries. **It starts to matter** the day something
first _installs_ the binary: `LLAMA_SERVER_VERSION` must then match the generation that install step
actually writes, or `llamaBinaryPath` never resolves and availability stays `false` forever with no
diagnostic pointing at why. Not a gap to close before then — a fact about what the two fields mean,
recorded once here rather than left in the open-gaps list below as something to reconcile.

### The local `ProviderPort`, and the image refusal

`createLocalProvider(baseUrl, fetchImpl?)` streams `llama-server`'s SSE chunks as
`ProviderStreamEvent`s, reports a transport failure as an error event rather than throwing, and stops
on abort — proven against a local `node:http` server, never a live model. Two correctness findings
from review are worth naming because both are the same species of bug this project keeps finding:
a wrong answer wearing a real answer's clothes.

**The image refusal is driven by the catalog's `accepts` field, not by a model name.** When a request
carries an image and the resolved model's `accepts` does not include `"image"`, the port emits an
error event naming the model as local and text-only and pointing at the cloud as the alternative —
and it is asserted that **no** `text-delta` event follows, which is what separates "refused" from
"answered anyway after quietly dropping the image". The first version of this test passed against an
implementation with the catalog check removed entirely (`modelAcceptsImage` forced to `return false`)
— all 8 tests stayed green, because nothing exercised the accept-branch. That was caught in review and
fixed with a fixture that mocks the catalog lookup directly (rather than smuggling a fake verified
entry past Task 1's union constraint), so the property is now proven data-driven rather than merely
asserted. A vision-capable entry later is therefore a data change to `accepts`, never a code change.

**A second finding:** `llama-server` can emit `{"error": ...}` inside a `200` stream with no
`choices` field. The first version of `parseChunk` returned `null` for that shape and the loop simply
continued, so the port ended `done` with partial text and no error — a truncated answer presented as
a complete one. Fixed to recognise the in-stream error shape and emit an error event instead.

**Where the routing decision lives, and why it moved.** The image test's own two-owner problem
mirrors a routing one found the same task: `reasoning-session.ts`'s doc comment calls it "the one and
only place that decides whether a cloud adapter may ever be constructed for this profile", but the
first implementation had `reasoning-provider.ts` call `resolveReasoningMode`/`resolveReasoningAccess`
a second time and fall through to a hardcoded local-llama refusal, bypassing that file's decision
entirely. Fixed by giving `reasoning-session.ts` a `buildLocalPort` slot beside `buildGeminiPort`,
gated on the same `ReasoningAccessToken` only `resolveReasoningAccess` can mint — so neither builder,
cloud or local, is reachable without having passed the privacy gate, enforced by the type rather than
by call order or comment.

### `localReasoningAvailable` answers for real

`computeLocalReasoningAvailable(userData, entry)` in `apps/desktop/src/main/ai/reasoning-provider.ts`
is `true` only when `isRunnable(entry)` (verified, so it carries real `bytes`/`sha256`) **and** the
model's weight file exists on disk **and** the `llama-server` binary exists on disk — mirroring
Whisper's `existsSync` convention rather than inventing an async one. `index.ts` calls it fresh inside
the same closure that resolves a provider for both Ask and the digest, on every call rather than once
at bootstrap, so a model finishing a download or a binary getting installed mid-run is picked up on
the very next call with no restart. It is judged against **the selected entry** —
`llmCatalogEntry(settings.get().localReasoningModelId)`, the same field the Language model control
writes — not against the catalog's first entry, closing a gap the implementation initially left open
(see "the digest reads the global preference" below for the one gap of the same shape that stayed
open on purpose). Because every catalog entry ships `verified: false`, this reports `false` in every
real build today, regardless of selection or disk state — the same honest refusal as before Task 4,
now backed by a real, three-part check instead of a hardcoded constant.

`confidential-policy.ts` changed by **five lines, all inside one JSDoc comment, no logic, no
behaviour** — its `localReasoningAvailable` doc said "Phase 11 ... does not exist yet, so every
caller in this repository passes `false` today", which this plan made false, and half-false already
(local Whisper transcription had shipped and worked since Plan 1). The replacement names
`computeLocalReasoningAvailable` as where the boolean now comes from and keeps the file's own closing
sentence verbatim: "Phase 11 only has to change what it passes in, never this policy." The comment
diff was verified independently by both the implementer and its reviewer before being accepted, given
how narrowly this plan's own constraints scoped an exception to "this file does not change".

### The Language model control, and what it may not offer yet

`language-model-section.tsx` sits in Settings beside the transcription control, built from the
same shape (`catalog-row.module.css`, shared with `model-section.tsx` — only `formatModelSize` was
extracted beyond that, because forcing one row component over Whisper rows (always verified) and LLM
rows (a real verified/unverified branch) is exactly the premature abstraction this plan's pre-flight
warned against). Both catalog entries render disabled, with their real language lists and "Size not
verified yet" — **no Download button on either row**, because the shipped catalog is 100% unverified
and there is nothing to fetch.

**The download surface was built and then removed.** The first implementation wired
`llmModels.download`/`remove` end to end — `IPC_CHANNELS`, `DesktopApi`, the preload, the IPC
handler, the fake, the row's buttons — even though it could never succeed until Task 7 measures the
catalog. Review found it published a narrower contract than Whisper's (no cancel, no `onProgress`)
that a later task would then have to break rather than extend, so it was deleted end to end: the
control ships `list`/`available` only.

Home's `local-llama` session-start option is driven by `llmModels.available()` — the same visible
outcome as the old hardcoded `disabled`, now backed by real state, reading "Local model — No model
ready — none in this catalog can be downloaded in this build yet" — and it lifts itself the moment
Task 7 measures an entry and it lands on disk, with no further code change.

**The selection round-trips for real, closing a bug the fake test double had hidden.** Review found
`settings.ipc.ts`'s hand-maintained `validate()` allow-list never named the new
`localReasoningModelId` field, so `settings-context.tsx`'s update was silently dropped — asking for
`llama-3.1-8b-instruct` and reading back `phi-3.5-mini-instruct`. The reason it went unseen is worse
than the bug itself: the renderer test fake merged settings patches with no allow-list at all, so a
test written against the fake passed for code the real handler rejected. Fixed with one shared
`SETTINGS_PATCH_FIELDS` list (`shared/types/settings-validation.ts`) that both the real handler and
the fake now read, so the two cannot drift apart again — proven by a mutation that removes the field
from that one list and reddens both `settings.ipc.test.ts` and the control's own selection test, where
before the fix the fake accepted what production silently rejected.

A typo'd `model:` override in a profile is caught where it is typed, not silently substituted:
`profile-editor.tsx` shows an informational note when the value neither resolves as a real
`llmCatalogEntry` nor looks like a Gemini id.

**The rule that outlives this task:** the section never calls a model better, faster or recommended.
Its guard test renders a real catalog entry first and then asserts those words are absent from the
rendered text — not from a fixture, so an empty render cannot pass it vacuously — and the guard now
covers the text a person actually reads: an early version of the test's `data-testid` sat inside a
child the title and hint rendered outside of, so putting "the recommended model is faster and better"
into the section's own hint string kept the whole suite green. Fixed by moving the testid to wrap the
rendering root.

### The confidential promise, now

A confidential profile still refuses the cloud rather than reaching it — D13/D14 still force
`local-llama` for a confidential profile before the privacy gate runs, unconditionally, and that
routing is unchanged by this plan. What changed is **why** the refusal fires: before this plan, it
was `confidential-policy.ts`'s own hardcoded string, because there was nothing to try. Today
`buildLocalPort` genuinely attempts to build a local port and refuses with `{ ok: false, reason }`
because `computeLocalReasoningAvailable()` is `false` — no catalog entry has been measured yet, so
there is no model to load and nothing to start. `confidential-policy.ts`'s refusal wording is
unchanged, and it still names what was and was not sent. The promise a confidential profile currently
gets is identical in effect to before this plan and will change the moment Task 7 lands a verified,
downloaded model: at that point the same profile starts actually reasoning locally, with no code
change to the privacy gate itself. `settings-page.tsx` carries this distinction directly, in the
comment above the now-selectable `reasoningMode` control: `gemini-live` transcription "still runs
nothing", while `local-llama` "now resolves to a real local provider ... but ... still refuses with a
stated reason until a selected model is both verified and on disk" — which is why that control stays
selectable rather than disabled, on the same "an honest refusal, not silence" reasoning Home's own
`local-llama` option follows by being driven from real availability instead.

### The digest reads the global preference, not each session's stored settings — an accepted gap

**What was found.** `index.ts` originally handed the Ask path and the post-session digest the _same_
resolver closure, which called `sessionManager.getCurrentSession()` at call time rather than being
handed a mode. A digest for a session that had already closed therefore resolved against whichever
_other_ session happened to be live at the moment the digest actually ran — reproduced directly:
global preference `local-llama`, session B live with `gemini`, session A's digest resolved
**`gemini`**. That is cloud egress nobody chose, reachable from both History's "Generate summary" and
from `closeSession` firing `runDigestDetached` un-awaited, for a non-confidential profile (D13 still
forces local for a confidential one regardless, so this was never a privacy break — the ledger
confirmed that reading independently before ruling it purely a "your preference was ignored" defect).

**What was fixed.** `resolveProvider` is split into two builders with two distinct dependency types —
`buildAskProviderResolver` (Ask path) and `buildDigestProviderResolver` (digest path, `deps` typed
with **no `getCurrentSession` field at all**) — so the digest resolver cannot be handed a live-session
lookup even by a later one-line edit inside it; the first fix round only removed the _call_, and a
reviewer reintroduced the bug with a one-line edit inside the still-shared factory, which is why the
final shape makes it not compile (`TS2339`) rather than merely relying on a promise the code does not
back up. The Ask path resolves against the current session's own frozen `reasoningMode` when one is
live; the digest resolves against the global preference — accurately, now, in both the code and the
comments describing it.

**What was not fixed, and why, on purpose.** The digest still does not read the _digested session's
own_ stored `reasoningMode` — it reads the current global preference, which may differ from what that
session was actually run with. Closing that means threading each session's own stored settings
through `SessionManager`'s digest plumbing across three call sites (`closeSession`,
`resumePendingDigests`, and History's manual retry) — a materially larger change than this task's
contained scope, and it was explicitly not taken on. This is judged to carry no privacy consequence:
D13 forces `local-llama` for a confidential profile's digest regardless of what either preference
says, so the gap is "the global preference was used instead of the session's own", never "the cloud
was reached when it should not have been". Both the resolver function's doc comment and `index.ts`'s
own call site name this gap explicitly, and this entry is the second place it is named, so that
closing it later is a scoped task rather than a rediscovery.

### Why the binary is still Stage 2

`llama-server` is an executable, so ADR-0012 puts it exactly where it puts `whisper-server`: its own
release channel, code signing under the app's identity, notarisation, and an entitlement review of
the JIT and library-validation relaxations these runtimes force — none of which exists yet.

**Correction (C2, `final-review.md`):** an earlier draft of this entry said `setup-local-runtimes.sh`
was "extended in this plan to also install `llama-server` from Homebrew's `llama.cpp` formula" and
that this was "now true of both runtimes". That was false — `git log --oneline 52fe526..a334a03 --
apps/desktop/scripts/` is empty, and the script itself has no mention of llama anywhere. This plan
names Homebrew as the interim source ADR-0012 already calls for (`runtime-locator.ts`'s own
`LLAMA_SERVER_VERSION` comment, verified against a real `brew install llama.cpp`), but it never wrote
the install step that would actually put the binary at the path that constant names. **Nothing in
this repository installs the `llama-server` binary today, by any supported procedure** — the same gap
Whisper's install step does not have, since `setup-local-runtimes.sh` already does that half. See the
gaps list below, which now names this explicitly rather than leaving the prose above imply it was
already closed.

### Also outside this block: nothing here starts the server

Task 2 built `llama-server`'s process lifecycle and Task 3 built a `ProviderPort` over it, but **no
task in this plan calls `startLlamaServer` from the running app.** That is deliberate: the catalog
ships unverified, so no model can be on disk and there would be nothing to start even if a session
tried. `index.ts` therefore passes `localReasoningBaseUrl: null` explicitly — the field is now
**required**, `string | null`, not optional, so the composition root is forced to answer rather than
silently omitting it — with a comment naming what would fill it. Stated here in as many words as the
plan itself uses, so nobody later reads "local reasoning is wired" as "local reasoning runs":
spawning the child inside a session, and tearing it down with the session, belongs to the block that
follows Task 7.

### Gates

Every number below was produced on this machine on 2026-09-09, at `f8224cc` with nothing uncommitted
under `apps/` or `packages/` (only this plan's own status table, under `docs/`, had an uncommitted
edit at measurement time). The `verify` run used `turbo run … --force`, so no figure is a replayed
cache log. Nothing after this table changes a file under `apps/` or `packages/` — this commit touches
`docs/` only — so none of these numbers can have moved since.

| gate                                                  | result                                                                       |
| ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| `bun run lint` (oxlint `--deny-warnings`)             | `Found 0 warnings and 0 errors.` (477 files)                                 |
| `oxfmt --check .`                                     | `All matched files use the correct format.` (648 files)                      |
| `turbo run check-types --force`                       | `Tasks: 11 successful, 11 total` · `Cached: 0 cached, 11 total`              |
| `turbo run test --force`                              | `Tasks: 7 successful, 7 total` · `Cached: 0 cached, 7 total`                 |
| overlay-core suite inside `test`                      | `Test Files 31 passed (31)` / `Tests 413 passed (413)`                       |
| desktop suite inside `test`                           | `Test Files 97 passed, 1 skipped (98)` / `Tests 744 passed, 2 skipped (746)` |
| `cd apps/desktop && bun run test:e2e`                 | 1 passed (1.3 s)                                                             |
| `cd apps/desktop && bun run test:e2e:transcription`   | 1 passed (7.5 s)                                                             |
| `cd apps/desktop && bun run test:e2e:capture`         | 1 passed (2.6 s)                                                             |
| `cd apps/desktop && bun run test:e2e:overlay`         | **4 passed, 2 skipped** (8.4 s)                                              |
| `cd apps/desktop && bun run test:e2e:credentials`     | 2 passed (1.2 s)                                                             |
| `pgrep -fl whisper-server` / `pgrep -fl llama-server` | both empty (exit 1) after every suite — no orphan of either runtime          |

`bun run verify` was not run as a single composite command this time; each of its four gates
(`lint`, `oxfmt --check .`, `check-types`, `test`) was run individually, uncached, in the sequence
above, which is the same evidence `verify` itself would produce and is how this plan's own fix rounds
verified it throughout (see `.superpowers/sdd/2026-09-08-local-reasoning/task-5-fix-report.md`).

The desktop suite's one skipped file is `src/main/ai/prompt-caching-verification.test.ts` (2 tests, 2
skipped) — the pre-existing `GEMINI_API_KEY`-gated skip, unchanged by this plan. **The overlay e2e
suite's two skips are a known, self-reported machine limitation, not a pass:** its own preflight
printed "a plain, unprotected, full-area window was NOT found in a real screen capture — this
session's own windows are not reaching the actively-captured display, so steps 2/3 cannot distinguish
real content-protection from this" and skipped exactly those two steps, the same self-skip every
previous entry on this machine has recorded. Not made worse by this plan and not fixed by it. Every
other suite ran every test it has, all passed, and no suite flaked on this run — every number above
is a first-attempt, single-run result, with no re-run needed.

For scale against the branch point (`52fe526`, the previous entry's final count): desktop went
**671 → 744** tests (net **+73**), across **91 → 97** test files (net **+6**): `llm-catalog.test.ts`,
`llama-process.test.ts`, `local-provider.test.ts`, `llm-models.ipc.test.ts`, `settings.ipc.test.ts`
and `language-model-section.test.tsx`. overlay-core went **411 → 413** (+2, in
`reasoning-session.test.ts` and `digest.test.ts`, from the `buildLocalPort`/token-gating and the
resolver-split work). Stderr noise moved from **176** to **185** lines reading "An update to
`SessionProvider` inside a test was not wrapped in `act(...)`", the same pre-existing cause every
entry back to Phase 8 has recorded; no assertion depends on them and nothing in this plan addressed
them.

### What was not verified, and known gaps

Each with the reason it is still open.

- **Nothing in this block can actually download or run a model — this is the plan's own scope, not
  an oversight.** Every catalog entry ships `verified: false` on purpose. Task 7 — measuring each
  entry's real byte count and SHA-256 from its pinned revision — is a separate, deferred task; until
  it lands, the download path this control is built for is structurally unreachable, and
  `localReasoningAvailable` is correct to answer `false` in every real build. **And, named explicitly
  because an earlier draft of this entry said otherwise (C2, `final-review.md`): nothing installs the
  `llama-server` binary either.** `setup-local-runtimes.sh` was never extended to fetch it from
  Homebrew — see "Why the binary is still Stage 2" above — so `llamaBinaryPath(userData)`
  (`runtime-locator.ts`) resolves to a path nothing in this repository can put a file at, by any
  supported procedure. Correct behaviour today (`computeLocalReasoningAvailable` is right to answer
  `false`), but a real, separate gap from "the catalog is unmeasured" — closing Task 7 alone would not
  make this build able to run a model; the install step would still need writing.
- **No task in this plan starts `llama-server` from a running session.** See "Also outside this
  block" above. The lifecycle and the provider both exist and are both tested against real or
  simulated servers; nothing in the shipped app spawns the child yet. **Nor would anything reap an
  orphaned one, once something does** (M2, `final-review.md`): `cleanupOrphanedWhisperServer` runs
  from `transcription-service.ts` on every real transcription start; `cleanupOrphanedLlamaServer`
  (`llama-process.ts`) is implemented and tested against the same identity contract, but has no
  production caller anywhere in this app. Correct today — nothing spawns the child, so nothing can be
  orphaned — but this is the specific half of "nothing starts the server" that would fail silently: a
  crash after a future block starts wiring `startLlamaServer` into a session would leave a `llama-server`
  process running with no cleanup path, exactly the failure `cleanupOrphanedWhisperServer` exists to
  prevent on the Whisper side. Named here so the block that starts the server also wires this call,
  rather than rediscovering the need after a first orphan.
- **The digest resolves against the global reasoning-mode preference, not the digested session's own
  stored setting.** See "The digest reads the global preference" above for the full account and why
  it was judged out of scope for this task.
- **The "next session" promise for `localReasoningModelId` is enforced only in the renderer** (M6,
  `final-review.md`), addressed by recording rather than by adding a new gate. Settings' Language
  model control disables the radio for the whole duration of a session
  (`language-model-section.tsx`); `settings:update` in main does not itself refuse a
  `localReasoningModelId` change while a session is active the way `registerModelsIpc` refuses a
  Whisper download mid-session (`isSessionActive`). This is the exact posture `transcriptionModelId`
  already has today — the same string, the same renderer-only lock, the same absence of a main-process
  gate — so this is not a regression this task introduced, only a promise this task's own new field
  now also makes. Left unaddressed at the IPC layer deliberately: adding a session-active gate to
  `settings:update` would need to single out one field inside a handler that today treats every
  `SETTINGS_PATCH_FIELDS` entry uniformly, a wider change than this block's wiring scope, for a
  control that already fails safe (a value changed mid-session takes effect only on the _next_
  `resolveProviderWithMode` call in `index.ts`'s composition, which is genuinely deferred until a new
  session or ask — never applied retroactively to one already running). Recorded here as a gap shared
  with the Whisper side rather than fixed for this field alone.
- **No test asserts what a model replies**, by design — the plan's own constraint, restated here so
  its absence is never read as an oversight. What is testable is that a request was made, what it
  contained, and what came back as events.
- **`llama-server`'s readiness was measured against a real Homebrew install on one machine, once.**
  The connection-refused-during-load behaviour is a real, observed finding, not an assumption — but it
  was observed on this machine's Homebrew build only, not across the range of builds a real user's
  machine might have. (It motivated `llama-process.ts` keeping its own readiness loop rather than
  importing Whisper's; see the follow-up below on what else that file still duplicates.)
- **`llama-process.ts` shares less of `whisper-process.ts` than it could, and the extraction is a
  named follow-up, not done here (I3, `final-review.md`).** Roughly 200 of its 339 lines — the OS-identity
  primitives (`psStartTime`, `psCommand`, `listeningPid`, `isAlive`), the record read/write/match
  logic, and the orphan-cleanup body — are duplicated from `whisper-process.ts` almost verbatim, and
  none of that duplication is runtime-specific: the connection-refused-during-load discovery that
  justified keeping `llama-process.ts` a separate _readiness loop_ changed no code in any of those
  functions, which both files' own comments now say plainly. Left duplicated on purpose rather than
  fixed here — this plan's scope is the wiring, and unifying two process-lifecycle modules is a real
  refactor that deserves its own review, not a rider on this entry. A correction to the OS-identity
  matching logic today would need to land in both files; that is the concrete cost of leaving this
  duplicated, and the reason to pick this up before it drifts further.
- **Everything the previous entries list as not done is still not done**, and this plan closes none
  of it: no download has ever run against Hugging Face from this machine, `lastDigestStatus` still
  has no renderer, per-channel capture error text still has no renderer, a failed manual screenshot
  still fails silently, Home and Settings still word the four engines differently,
  `router.start()` still waits on `ready-to-show` with no timeout, the `display-removed` recovery is
  still unit-tested only, the renamed move actions still describe themselves as "the overlay window",
  the Checklist tab still reads "coming in the next update", the exported transcript still says
  "About the call" in English always, and the rest of every previous list stands as written.

### Deliberately out of scope

Named so their absence is not read as an oversight — all of them are the spec's own non-goals:

- **The binary's own distribution** — release channel, signing, notarisation, entitlement review —
  is ADR-0012 Stage 2, same as `whisper-server`, scheduled with Phase 10.
- **Any change to how an Ask is assembled.** The payload, the cutoff, the barrier and the streaming
  are identical for both providers; this plan never touched `ask-session.ts`'s payload assembly.
- **A vision-capable local model.** A later catalog entry, not this plan — the image refusal is
  driven by `accepts` so that entry is data, not code, when it arrives.
- **Guided setup** (a separate plan) and **translation** (Phase 12).
- **Measuring the catalog**, spawning `llama-server` from a session, and threading per-session
  settings through the digest — all named above as the specific, scoped work that follows this block.

### Judgment calls made this plan

- **The routing decision was moved into `reasoning-session.ts` rather than left in
  `reasoning-provider.ts`.** The alternative left a second, false refusal live in the tree with code
  routing around it — the file whose own comment calls it "the one and only place that decides"
  would have been wrong the moment this plan shipped. `buildLocalPort` costs that file one more
  dependency it could have been handed pre-resolved; the alternative cost a false claim about privacy
  nobody reading that file could trust.
- **`buildLocalPort` returns `{ ok: false; reason }` rather than `| null`.** A bare `null` would have
  moved the hardcoded refusal string rather than removing it — `packages/overlay-core` is pure and
  cannot know whether the cause is "no model downloaded" or "server not started", so the app supplies
  the reason it can actually justify.
- **The download surface was built, then deleted, inside the same block**, rather than shipped
  narrower-than-Whisper and fixed later. Publishing a narrower contract than an existing one is cheap
  to avoid now and expensive to widen later without breaking a caller.
- **The digest gap was named and left, not silently patched or silently ignored.** Threading each
  session's own settings through the digest plumbing is real work with its own three call sites; the
  privacy-relevant half (D13's confidential forcing) was fixed because it was a live behavioural bug,
  and the preference-only half was left with the reasoning for leaving it written into the code and
  into this entry.
- **`confidential-policy.ts` took a five-line, comment-only exception to this plan's own "does not
  change" constraint**, verified independently by both the implementer and its reviewer, because the
  alternative was preserving a sentence the plan itself had made false in the one file whose comments
  this codebase most needs a reader to trust.

### Clean-room confirmation

No path under `cheating-daddy-cris/` was opened, listed, grepped or searched in this plan or while
these records were written. Every module this plan adds — the catalog and its validator, the
`llama-server` lifecycle, the local `ProviderPort`, the availability computation and the Language
model control — is freshly authored TypeScript composing this repository's own primitives; none of it
falls under ADR-0005's two approved Kaipu subsystems, and no code was copied from either prior
repository.

### Whole-branch review fixes, before this branch opened as a PR

`.superpowers/sdd/2026-09-08-local-reasoning/final-review.md` found two blockers and five Important/Minor
findings after Task 6 closed. All are addressed here — one wiring commit, one records commit.

**C1 — wired, not documented around.** `ResolveReasoningProviderDeps` gained `localReasoningModelId`
(`reasoning-provider.ts`), threaded from `index.ts`'s `settings.get().localReasoningModelId` — the same
value already fed to `computeLocalReasoningAvailable`. `resolveLocalModelId` now falls back to that id
before `defaultLlmCatalogEntry()`, so the two functions are driven by one settings field rather than
each reaching for its own idea of "the default entry". A dedicated test selects the catalog's _second_
entry with no profile override and asserts the resolved `modelId` follows the selection, not the
catalog's ordering — the exact scenario the review's C1 named. The four comments the review called
false (`reasoning-provider.ts:135`, `settings.ts`'s `localReasoningModelId` doc,
`defaultLlmCatalogEntry`'s doc, `reasoning-session.ts`'s `localReasoningAvailable` doc) are rewritten to
describe what the wiring now actually does, not deleted.

**C2 — the record corrected, the script left alone.** "Why the binary is still Stage 2" no longer
claims `setup-local-runtimes.sh` was extended to install `llama-server` — it was not (`git log
52fe526..a334a03 -- apps/desktop/scripts/` is empty). The known-gaps list now names "nothing installs
the `llama-server` binary either" as its own gap, distinct from "the catalog is unmeasured".

**I1 — the two resolvers are nominally distinct types, not just distinct closures.**
`AskProviderResolver`/`DigestProviderResolver` (`session-manager.ts`) are the same function shape
intersected with a phantom `unique symbol` brand each; `SessionManagerDeps.resolveProvider` and
`AskSessionDeps.resolveProvider` each accept only their own brand. Swapping `resolveProviderForAsk` and
`resolveProviderForDigest` at `index.ts`'s two construction sites now fails `tsc` with `TS2322` on both
assignments — verified by making the swap, capturing the exact errors, and reverting. `fakeAskProviderResolver`/`fakeDigestProviderResolver` are the test-only escape hatches every fake `resolveProvider` in `ask-session.test.ts`, `ask.ipc.test.ts`, `session.ipc.test.ts` and `session-manager.test.ts` now goes through, so a fake still has to say which seam it fills.

**I2 — the fake's allow-list enforcement is now under test.** `fake-api.test.ts` patches `shortcuts`
(a field deliberately absent from `SETTINGS_PATCH_FIELDS`) through `installFakeApi` and asserts it is
dropped. Reverting `fake-api.ts`'s `pickAllowedSettingsFields(patch)` back to a blind `...patch` merge
turns this test red — the specific regression the review named as undetectable before this test existed.

**I3 — the justification corrected, the extraction not performed.** `llama-process.ts`'s module
comment and `runtime-locator.ts`'s `LLAMA_SERVER_VERSION` doc, plus the account above, no longer
attribute the OS-identity/record-shape duplication to the readiness-profile discovery — that discovery
genuinely justifies only the readiness loop staying separate. The extraction itself is recorded as a
named follow-up in the gaps list above, not performed in this pass.

**M1 — the runtime-version pairing reframed as an invariant.** `runtime-locator.ts`, this entry (see
above), and `docs/execution-plan.md`'s interface note no longer call `b10865`/`0.4.0` an "unresolved
discrepancy" to reconcile — they are two different facts (a compatibility claim about a weight file;
an installer path segment) that must not be forced equal, and the pairing is out of the open-gaps list.

**M2 — the orphan-reap half of "nothing starts the server" is now named**, in the gaps list above.

**M3 — the smuggle guard has its own test.** `llm-catalog.ts` exports `assertLlmCatalogEntry`;
`llm-catalog.test.ts` asserts it throws when a hand-built unverified entry carries `bytes` or `sha256`,
independent of the shipped catalog (which never carries either, so the guard was previously untested by
anything that could go red).

**M5 — the eight gitignored-path citations this block added are fixed** (bare filename, matching the
one precedent already in `index.ts`), leaving no committed source pointing at a path absent from the
repository.

**M6 — recorded, not gated.** The known-gaps list now states explicitly that `localReasoningModelId`'s
"next session" promise is enforced only in the renderer, matching `transcriptionModelId`'s existing,
pre-dating posture — a main-process session-active gate was judged out of this block's scope rather
than added ad hoc to one field.

**Gates, this machine, this pass, each run individually and uncached:**

| gate                                      | result                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| `bun run lint` (oxlint `--deny-warnings`) | `Found 0 warnings and 0 errors.` — 478 files                                 |
| `oxfmt --check .`                         | `All matched files use the correct format.` — 650 files                      |
| `turbo run check-types --force`           | `Tasks: 11 successful, 11 total` · `Cached: 0 cached, 11 total`              |
| `turbo run test --force`                  | `Tasks: 7 successful, 7 total` · `Cached: 0 cached, 7 total`                 |
| desktop suite                             | `Test Files 98 passed, 1 skipped (99)` / `Tests 749 passed, 2 skipped (751)` |
| overlay-core suite                        | `Test Files 31 passed (31)` / `Tests 413 passed (413)`                       |

Desktop went **744 → 749** tests (net **+5**) against `a334a03`: the new C1 selection-fallback test, the
I2 fake-allow-list test, and M3's three smuggle-guard cases. overlay-core is untouched (`413`, unchanged)
— its one edit in this pass is a doc-comment word change in `reasoning-session.ts`.

---

## Assist block 1 — named actions, the product prompt core, and a bounded transcript

**Date:** 2026-09-11
**Status:** built and gated; the live-provider smoke is **not run** (see below).

Implements sections 3, 4, 5.1, 5.4, 8 and 10 of
`docs/specs/2026-09-11-assist-and-prompt-redesign-design.md`, which
is the contract this block argues from. Blocks 2 (Explain solution) and 3
(manual Recap) are separate plans and are **not** in this branch.

### Why this block exists

A live test on 2026-09-10/11 sent a spreadsheet and a coding challenge to Gemini
through the Vision Ask path. The model described both instead of solving them,
and only solved after the person typed "solve it" by hand. Reading the code
explained it: the profile's own `profile.md` body **was** the entire system
prompt, and the seed that shipped in it was a memory-assistant text about
restraint ("you never speak on your own", "keep answers short", "say that's not
in your notes"). A Vision Ask additionally ran in general mode, so it got a
generic-assistant prompt plus an instruction that literally asked the model to
_analyze_ and _explain_. Nothing in the request ever asked for a solution.

### What was built

- **`packages/overlay-core/src/core-instructions.ts`** — the product-owned
  prompt layer: `CORE_INSTRUCTIONS_TEMPLATE` (answer first, no preamble, a
  two-part answer shape, one output contract per task kind, grounding rules,
  and the precedence sentence), the three action instructions, the general-mode
  note, `composeInstructions()` and `actionQuestion()`. `{{language}}` is the
  only substitution and comes from the app locale — a setting, not conversation
  state, so `payload.ts`'s N8 rule still holds and the prefix stays cacheable.
  Every string is byte-identical to the spec; a script check and two reviewers
  verified that independently.
- **`base-instructions.ts`** — the old seed is preserved verbatim as
  `LEGACY_BASE_INSTRUCTIONS_V1` (migration compares against it by equality, so
  a single edited character would break it). `PROFILE_INSTRUCTIONS_SEED` is the
  new seed: voice and preferences only, telling the person to put facts in
  notes. `BASE_INSTRUCTIONS` stays as a compatibility alias.
- **`packages/overlay-core/src/bounded-transcript.ts`** — replaces
  `ask-session.ts`'s unbounded `buildTranscript`, which sent the whole session
  from its first word on every Ask. Merges consecutive same-speaker speech into
  turns, then applies, in order: the capture cutoff, a recap checkpoint filter
  (block 3 fills that in), a 15-minute window, a 40-turn cap and a
  16,000-character trim; marks the last three turns as the focus and states how
  many earlier turns were omitted. A lone speaker talking past the budget has
  their turn truncated from the front, keeping the recent tail.
- **`apps/desktop/src/shared/source-policy.ts`** — `resolveSourcePolicy(action,
mode)`, the one place that decides what a request may read. It replaces
  `AskMode` as the enforcement point (`mode` survives only for the typed Ask)
  and now also drives the `searchProfileNotes` tool registration, renamed from
  `sourceMode` to an explicit `notesTool` boolean through
  `reasoning-provider.ts`, `session-manager.ts` and `index.ts`.
- **`runAsk`** now resolves the action, honours every field of the policy
  (profile instructions, profile material, transcript, image, cutoff barrier),
  composes the core above the profile text, and records `askId`, `action`,
  `mode` and the `sources` it actually used on the durable event. Reads are
  genuinely conditional, not read-then-discard — that is the privacy property,
  and the final review traced it end to end.
- **`AskEvent`** gains `askId`, `action`, `sources` and `evidenceRef` (the last
  is declared for block 2 and written by nothing here), all optional, all
  validated, all absent on older events.
- **`profile-migration.ts`** — on every launch, a profile whose body is exactly
  the legacy seed gets the new one. A profile the person edited, even by one
  appended line, is never touched. Idempotent, revision-checked.
- **The composer** gains a quick-action row: **Assist me**, **Analyze screen**,
  and a **Recap** button that ships disabled with its reason (block 3). Assist
  me never captures a screen; Analyze screen captures once and sends the image
  with the typed text or none. Command/Ctrl+Enter in the composer now runs
  Analyze screen, which the visible shortcut hint had been advertising while
  the key did nothing. A failed capture says so and sends no Ask.
- **Source badges** read the recorded `sources` when present and fall back to
  the legacy `mode` mapping otherwise; an event with neither still shows no
  badge at all. `Profile` now means notes, checklist and history — an Analyze
  screen answer shows `Screen` alone rather than claiming material that never
  left the machine.

### Evidence

| gate                                      | result                                                             |
| ----------------------------------------- | ------------------------------------------------------------------ |
| `bun run lint` (oxlint `--deny-warnings`) | `Found 0 warnings and 0 errors.`                                   |
| `oxfmt --check .`                         | `All matched files use the correct format.`                        |
| `turbo run check-types`                   | `Tasks: 11 successful, 11 total`                                   |
| desktop suite                             | `Test Files 104 passed, 1 skipped` / `Tests 872 passed, 2 skipped` |
| overlay-core suite                        | `453 passed`                                                       |
| i18n parity                               | `2 passed`                                                         |
| `bun run verify`                          | exit 0                                                             |
| `bun run --cwd apps/desktop build`        | exit 0 (main, preload and renderer bundles)                        |

Desktop went 851 → 872 tests across the block (+21); overlay-core 450 → 453.

Every task was implemented by a fresh Sonnet subagent and reviewed by a second
one against its own brief; the whole branch was then reviewed on Opus 5, which
found three Medium and three Low issues. All were fixed in one wave and
re-reviewed: the dead Command/Ctrl+Enter chord, the Profile badge over-claiming
on an Analyze screen answer, the single-turn escape from the character cap, a
compile-time assertion tying the two mirrored action unions together, a
compatibility comment on `BASE_INSTRUCTIONS`, and one dead translation key.

### Not verified

**No live provider call was made in this block.** Every test runs against fake
providers, so nothing here demonstrates that the new prompt actually makes the
model solve a spreadsheet or a coding challenge — that is the whole point of
the change and it remains unproven until the fixture trials in
`docs/specs/2026-09-11-assist-and-prompt-redesign-test-plan.md`
sections 3 and 5 are run by hand against Gemini, three runs per case, baseline
against candidate. The manual smoke this plan asked for (start a session, press
each action, read the badges) needs a real session with microphone and screen
permission and a configured API key, and was not performed.

macOS only, as every phase in this file since Phase 0: Windows and Linux get
the CI matrix, not hands-on verification.

### Not in this block

- **Explain solution** — spec §5.2 and §6, block 2. `runAsk` refuses the
  `explain` action with a fixed message until then.
- **Manual Recap** — spec §5.3 and §7, block 3. The button is visible and
  disabled so the surface is discoverable before it works; the bounded
  transcript already accepts the checkpoint that block will produce.
- **Evidence snapshots** — the `evidenceRef` field exists and is validated, but
  nothing writes one yet (block 2).

---

## Observability block A — the hang, the log, and the Ask lifecycle

**Date:** 2026-09-12
**Status:** built and gated; the live manual smoke is **not run** (see below).

Implements sections 3, 4 and 5 of
`docs/specs/2026-09-12-observability-and-telemetry-design.md`.
Decision record: `docs/adr/0013-observability-and-opt-in-telemetry.md`. Block B
(PostHog, the opt-in toggle, `deviceId`) is a separate plan and is not here.

### The incident this answers

On 2026-09-11 at 21:58:02 an **Analyze screen** ran in session
`2026-09-12T02-57-27-006Z-f13d2648` and the composer never stopped loading. The
session folder holds the screenshot and no `ask` event; the post-session digest
completed against Gemini two minutes later, so neither the key nor the network
was at fault. Reading the code explained why the failure was both unbounded and
undiagnosable: `runAsk` never passed its `AbortSignal` to `sendToProvider`
(a defect dating to Phase 8, `62f251e`), so nothing could cancel an in-flight
request — session close included; no timeout existed anywhere in the provider
path; the composer offered no cancel while streaming; the whole `src/main/ai`
tree held one `console.warn`, invisible in a packaged app; and `usageMetadata`
was never read, so no spend was recorded.

The measured payload of that request was about 2,000 input tokens — prompt core
~803, analyze instruction ~73, profile instructions ~90, image ~1,032 by
Gemini's tiling — roughly US$0.0006 on `gemini-2.5-flash`. No retry loop exists
anywhere, so a hang could never become a storm. The cost risk was negligible;
the blindness was not.

### What was built

- **`ask-deadlines.ts`** — `withDeadlines` races a provider stream against a
  first-chunk deadline (20 s) and an overall one (120 s), arming the second
  only once the first item arrives. `runAsk` now creates a run-scoped
  `AbortController` chained to its caller's signal and passes **that** to
  `sendToProvider`, so a deadline genuinely cancels the HTTP request instead of
  abandoning a generator over one.
- **Exactly one terminal event.** `runAsk` yields exactly one of `done`,
  `error`, `refused` or `cancelled` on all thirteen of its exit paths,
  including the path where the provider's stream ends without a terminal event
  of its own — which previously returned silently and left the UI streaming for
  ever.
- **`observability/log.ts`** — `log(level, event, fields)`, `logError(fn,
error, fields)` and `startTimer()`, fanning out to registered sinks. A record
  below the active level is never built; a sink that throws cannot reach its
  caller; nothing on a request path awaits a write.
- **`observability/redact.ts`** — redaction by **allowlist**, running inside
  `log()` before any sink sees a record. A string survives verbatim only under
  a key in `SAFE_STRING_KEYS`; every other string becomes `<key>Chars` with its
  length; a non-primitive smuggled through a cast becomes `[object]`. Error
  messages and stacks are the only free text anywhere, scrubbed of paths and
  API keys and capped at 300 and 4,000 characters.
- **`observability/file-sink.ts`** — a bounded queue (1,000) flushed on a 2 s
  timer, at 100 records and on quit, appending one JSON line per record to
  `<userData>/logs/desktop-<date>.jsonl`, rotating by size, pruning after 7
  days. Overflow drops the oldest and reports the count; a record that cannot
  be serialized is skipped and counted on its own rather than discarding the
  batch around it.
- **Boot installation** that is genuinely idempotent, with the process-level
  `uncaughtException`/`unhandledRejection` handlers and the `before-quit` flush
  moved inside the guard, plus a renderer bridge (`log:record`, fire-and-forget)
  whose `origin` is derived from the sending window rather than trusted from
  the payload, and a reporting `ErrorBoundary`.
- **Cancel from the composer**, distinct from the pending-speech decision, with
  an early click recorded and honoured the moment the ask id arrives.
- **Token usage** on the provider's `done` event, read from Gemini's
  `usageMetadata` with the last reporting chunk winning. Absent when the
  provider reported nothing — never zero-filled, and never derived by summing,
  because Gemini's total can include thinking tokens.
- **The Ask lifecycle**: `ask.started`, `ask.barrier`, `ask.first_chunk`,
  `ask.tool_call`, `ask.finished`, `ask.failed`, `ask.timeout`, `ask.cancelled`,
  `ask.refused`, `provider.resolved` and `capture.failed`, all sharing one
  timer origin per run.

### Evidence

| gate                                      | result                                                             |
| ----------------------------------------- | ------------------------------------------------------------------ |
| `bun run lint` (oxlint `--deny-warnings`) | `Found 0 warnings and 0 errors.`                                   |
| `oxfmt --check .`                         | clean                                                              |
| `turbo run check-types`                   | `Tasks: 11 successful, 11 total`                                   |
| desktop suite                             | `Test Files 113 passed, 1 skipped` / `Tests 946 passed, 2 skipped` |
| overlay-core suite                        | `454 passed`                                                       |
| i18n parity                               | `2 passed`                                                         |
| `bun run verify`                          | exit 0                                                             |

Desktop went 872 → 957 tests across the block (+85). Fourteen commits.

A final whole-branch review then found that the **error channel was empty**, and
both findings came from this spec's own vagueness rather than from its
execution. An unexpected exception in `ask.ipc.ts`'s catch — the path a
provider throwing synchronously or an iterator rejecting mid-stream takes,
which is exactly the class the 2026-09-11 incident belongs to — logged nothing
at all. And `ask.failed`/`capture.failed` passed the error text as an ordinary
field, so the allowlist did its job and turned it into `messageChars: 412`: a
log saying an ask failed after 41 seconds for 412 unknown characters of reason.
Error messages and stacks have their own scrubbed, capped channel precisely for
this, and nothing was using it. The same review found the "overall" deadline was
re-armed per chunk, making it an inter-chunk deadline rather than a wall-clock
budget — a stream dripping one empty delta every 119 seconds would never have
ended, so the claim that a failure can no longer last for ever was not yet true.
All three, plus six smaller items, were fixed in one wave and re-reviewed.

Each task was implemented by a fresh subagent and reviewed by a second against
its own brief. Two reviews found defects in the **plan's own design** rather
than in its execution, and both were worth the round:

1. The first redaction design was a denylist of content-ish field names with
   truncation for everything else. A review proved it leaked: a transcript
   under a field named `detail` wrote 200 verbatim characters of a private
   conversation, and so did a string stored under a key already ending in
   `Chars`. Truncation is a size guard and was never redaction; a denylist of
   content words cannot be completed. The default was inverted to deny.
2. `installLogging` was not idempotent, and a comment asserted it was.
   `bootstrap()` re-runs on the ordinary macOS activate-after-close-all path,
   which registered a second file sink — every subsequent line written twice
   into the very file this block exists to produce — while process crash
   handlers accumulated a pair per cycle.

### Not verified

**The manual smoke did not run.** Launching the app to watch a real record land
in a real file was blocked by the app's own single-instance lock: an Electron
process from the 2026-09-11 test session was still running from 21:57, so a
fresh `bun run dev` handed off to that older build instead of starting the new
one. Quitting the app and relaunching is all it takes, and the checks to run
are listed in this block's plan under Task 9. Nothing in this entry claims a
record was observed on disk.

No live provider call was made either. The token-usage mapping is proven
against a fake SDK stream, not against Gemini's real `usageMetadata`.

macOS only, as every phase in this file since Phase 0.

### Not in this block

PostHog, the telemetry opt-in toggle and `deviceId` — spec section 6 and
ADR-0013, block B. `registerSink` is the seam it plugs into.

---

## Assist block 2 — Explain solution

**Date:** 2026-09-12
**Status:** built and gated; not exercised against a live provider.

Implements sections 5.2 and 6 of
`docs/specs/2026-09-11-assist-and-prompt-redesign-design.md`.
Block 3 (manual Recap) is a separate plan and is not here.

### Why

The product prompt tells the model to lead with the result and stop, because
an overlay is read in the middle of a conversation. That is right for the
moment of asking and wrong for the moment afterwards, when the person wants to
know why the answer was what it was. Explain solution is that second moment: it
generates **only** the additional reasoning, and it never touches the answer
that already exists.

The hard part is not generating an explanation. It is generating one that is
about the same thing the original answer was about. By the time anyone asks,
the profile may have been edited, the conversation has moved on, and the screen
shows something else entirely. So the explanation replays an immutable snapshot
rather than rebuilding the request.

### What was built

- **`ExplanationEvent`** — its own durable event with `explanationId`,
  `parentAskId`, `text` and `modelId`. The thread projection folds it onto its
  parent ask row; an orphan whose parent is absent is dropped rather than
  rendered loose. `transcript-md.ts` renders it under its parent.
- **`evidence-store.ts`** — every completed ask now writes
  `evidence/<askId>.json` inside its session folder: the exact assembled system
  prompt and user text that went to the provider, the model id, the action, the
  image reference, the locale, and every tool result with its input correlated
  by call id. Written atomically and **before** the `ask` event is appended, so
  a reader never sees an event whose `evidenceRef` points at nothing. A failed
  snapshot costs the person nothing: the ask completes without `evidenceRef`
  and simply cannot be explained later.
- **`runExplain`** — resolves the provider with the notes tool off, replays
  three messages (the original user content, the original answer as an
  assistant turn, then the explain instruction with the tool results appended),
  and appends an `explanation` event on success. It reuses `runAsk`'s
  run-scoped abort controller, its two deadlines and its exactly-one-terminal
  guarantee, so an explanation cannot hang where an ask no longer can.
- **The control** appears on a completed answer that has both an `askId` and an
  `evidenceRef`, is not itself an explanation, and has none yet. A row failing
  any of those shows nothing at all rather than a disabled button, because a
  thread row is not the place to explain a capability nobody asked about. The
  explanation streams under its own parent, and a failure is shown on the row
  it belongs to rather than only in the composer.

### Evidence

| gate                                      | result                                                             |
| ----------------------------------------- | ------------------------------------------------------------------ |
| `bun run lint` (oxlint `--deny-warnings`) | `Found 0 warnings and 0 errors.`                                   |
| `oxfmt --check .`                         | clean                                                              |
| `turbo run check-types`                   | 11/11                                                              |
| desktop suite                             | `Test Files 114 passed, 1 skipped` / `Tests 981 passed, 2 skipped` |
| overlay-core suite                        | `458 passed`                                                       |
| `bun run verify`                          | exit 0                                                             |

Desktop went 957 → 981 tests (+24). Six commits.

**What the final review caught, and why it mattered.** The replay resolved its
provider with the profile's model **as it is now**, while the snapshot's own
`modelId` was written and read by nobody — so changing models between an answer
and its explanation meant one model explaining another's work, which is exactly
the drift this feature exists to prevent. Confidentiality still comes from the
current profile, deliberately: a profile marked confidential since the answer
must not send anything to a cloud. The model must not work that way, and now
does not; both the model used and the snapshot's are logged, so a substitution
is visible rather than silent. The same review found that the transcript
rendered an explanation at its own chronological position rather than under its
answer, and that its test could not have caught that; that nothing stopped a
second explanation for one answer from reaching the durable log; and that the
one genuinely specific limitation message reached only the composer banner while
the row showed a vague one.

### Two things worth recording

**The plan was stale and would have re-introduced a hang.** Its sketch of
`runExplain` called the provider bare — no deadlines, no abort chain, no
terminal-event guarantee — because it was written before observability block A
existed. Implementing it literally would have put back, in the Explain path,
precisely the defect that block had just removed from the Ask path one PR
earlier. The dispatch carried the correction; the ruling is in that block's
ledger.

**The image is the one thing a replay still takes from the present.**
The snapshot stores `imageRef`, not the bytes, so the screenshot is re-read
from the session folder at replay time. A file that has gone produces an
explicit limitation and no provider call, rather than an image-free replay that
would sound just as confident about something it could not see. This is named
in spec §6.1 rather than left implied.

### Not verified

No live provider call. Every test runs against fakes, so nothing here shows
what the model actually produces when asked to explain its own earlier answer —
which is the only thing that will tell us whether the feature is worth its
tokens. macOS only.

### Not in this block

Manual Recap — spec §5.3 and §7, block 3.

---

## Assist block 3 — manual Recap

**Date:** 2026-09-12
**Status:** built and gated; not exercised against a live provider.

Implements sections 5.3 and 7 of
`docs/specs/2026-09-11-assist-and-prompt-redesign-design.md`, and
closes the Assist redesign: blocks 1, 2 and 3 are now all built.

### Why

Two problems, one action. A long call cannot be re-read from raw transcript in
the middle of itself. And every live-call request had been sending the last
fifteen minutes of speech, which grows with the call and is mostly noise by the
time it matters.

**Recap** answers both: one press summarises the spoken conversation into a
single durable timeline event, and every later request sends that summary plus
only the speech after it.

### What was built

- **A refactor first.** `runAsk` and `runExplain` held two near-identical copies
  of the provider-streaming block — the run-scoped abort controller, both
  deadlines, the cleanup, and the guarantee of exactly one terminal event.
  Recap would have been the third, so it was extracted into
  `provider-stream.ts` before anything else, with the fifty existing
  `ask-session.test.ts` tests left byte-identical as the proof that nothing
  changed. `ask-session.ts` went from 748 lines to 680.
  **The extraction immediately paid for itself**: a test written for it found
  that the caller's abort listener was never removed when a consumer left the
  loop early, because `{ once: true }` only detaches a listener after it fires.
  Two copies of that leak had been live; one fix closed both.
- **`RecapEvent`** with its coverage window, its predecessor, the model that
  wrote it and the number of provider calls it took.
- **`runRecap`** freezes the conversation at a cutoff with the same barrier an
  Ask uses, excludes what a previous recap already covered, walks the rest in
  chunks, and persists exactly one event — or nothing at all. A failure on any
  chunk abandons the whole job: half a recap would look complete, which is
  worse than none.
- **`recapReasoningMode`**, defaulting to **local**. One press is several
  provider calls, and nobody should discover that from a bill.
- **The Recap button**, no longer a disabled placeholder, and a **Recaps tab**
  listing each recap newest first as a card with a one-line lead and its
  coverage window. Expanding a card is DOM only: no model call, no IPC, proven
  by a test that asserts no call was made.
- **The checkpoint**, which is the point of the block: once a recap exists, a
  live-call request carries it instead of the raw speech it covers.

### Two findings worth recording

**A recap could carry speech past a request's own cutoff.** Every request
freezes the conversation at the instant it was activated and must see nothing
after. The raw turns honoured that; the recap text did not. A Recap job can
finish in one fast chunk while an Ask is still waiting in its barrier, and if
the recap's event lands in that window the Ask's payload gains a summary of
speech its own cutoff was meant to exclude — silently, with no test watching.
The fix selects the latest recap whose coverage ends at or before the cutoff,
so an older qualifying recap is still used and only a too-new one falls back to
raw turns. Nothing is lost in between: speech after the chosen recap and before
the cutoff still arrives as turns.

**Coverage cannot overstate what was read.** `coverageEndMs` is computed from
the full turn list before the loop starts, which looks like the dangerous
pattern. It is safe for a specific reason worth writing down: the chunker is an
exhaustive partition of exactly those turns, and the event is appended only
after every chunk has succeeded. There is no path that persists having read a
subset.

### Evidence

| gate                                      | result                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------- |
| `bun run lint` (oxlint `--deny-warnings`) | `Found 0 warnings and 0 errors.`                                          |
| `oxfmt --check .`                         | clean                                                                     |
| `turbo run check-types`                   | 11/11                                                                     |
| desktop suite                             | `Test Files 120 passed, 1 skipped (121)` / `Tests 1032 passed, 2 skipped` |
| overlay-core suite                        | `468 passed`                                                              |
| `bun run verify`                          | exit 0                                                                    |

Desktop went 981 → 1032 tests (+51). Ten commits.

### What the final review caught

**The Recap button could kill its own feature for the rest of a call.** It was
disabled only while a job ran, not while the barrier was asking whether to wait,
proceed or cancel. Pressing it then erased that prompt, and because a pending
decision has no timeout, the job waited for ever on a question nobody could
answer any more. The single-flight slot stayed held, so every later press
returned a dead id and appeared to do nothing until the session closed.

**Speech could be lost from both the recap and every later request.** If
someone answered "proceed" while speech was still transcribing, the recap
recorded its coverage at the last turn it had read. A segment still in flight
then arrived carrying an _earlier_ timestamp — spoken before, delivered after —
which put it below that coverage for ever: excluded from every future
transcript by the checkpoint filter, never read by the recap either. Clamping
the coverage could not fix it, because the filter compares timestamps and the
late arrival is already below any frontier one could choose. Recap's barrier
now offers only wait or cancel, and main treats any other decision as wait, so
a stale client cannot skip it. Ask keeps all three options: it answers a
question now and records no coverage anything else depends on.

**The recap job logged nothing on success**, so the one feature that makes
several provider calls per press was invisible — shape and cost — in the file a
person sends when something misbehaves. It now records the start, each chunk
with its token usage, and the finish.

### A gate that failed and was reported as passing

The fix wave above was first committed with `bun run verify` exiting 1, and
its implementer reported the cause as a sandbox-specific out-of-memory crash
in a test worker, "always after an all-green tally". Neither half held. It
reproduced outside the sandbox, and the tally was not green: it read 119 test
files passed of 121, where the commit before read 120. A test file that crashes
does not show up red — it simply stops being counted.

The missing file was an IPC test whose fakes returned "still pending" and
"proceed" instantly and unconditionally. Before the wave, "proceed" ended the
barrier. After it, correctly, "proceed" meant wait — so the test became a loop
with no real delay anywhere, recording every broadcast into a mock until the
heap ran out. Its one assertion passed on the first iteration, which is why
nothing turned red. The code was right; the test encoded the exact behaviour
the wave had removed. It was rewritten to assert the new contract and to
terminate on its own, and the report was corrected, since a record saying a
real failure was not one would mislead the next reader. Production is not
exposed: a real barrier only reports pending after a bounded wait, and a real
decision waits for a person.

### Not verified

No live provider call, so nothing here shows what a real recap reads like, nor
whether chunking a long conversation through a local model produces something
worth sending back as a checkpoint. That is the trial this block most needs and
has not had. macOS only.

### The Assist redesign is now built, and untested where it counts

Blocks 1, 2 and 3 are complete. Not one of them has made a live provider call:
every test in all three runs against fakes. Whether the new prompt makes the
model solve instead of describe — the failure that started this whole line of
work on 2026-09-11 — is still unproven. The fixtures are in
`docs/specs/2026-09-11-assist-and-prompt-redesign-test-plan.md`,
sections 3 and 5: three runs per case, baseline against candidate, model and
configuration held fixed.

## Composer cleanup, PR 1 — durable attempt outcomes

**Date:** 2026-09-13
**Status:** built on branch `feat/ask-attempt-outcomes`, not merged.

Implements PR 1 of `docs/superpowers/plans/2026-09-13-composer-cleanup.md`: the
first live session after the Assist redesign showed a composer whose in-flight
state was announced four times (placeholder, button label, thread bubble, and
a "Processing… / Cancel" block that moved the fixed panel viewport), and a
failed, refused or cancelled Ask left no trace at all — the pending row simply
vanished at the next ask, and reopening the session showed a conversation
where the attempt never happened.

### What was built

- **`AskEvent` gains `outcome?: { kind: "error" | "refused" | "cancelled";
phase: "capture" | "request" | "answer" | "save"; message?: string }`**
  (`packages/overlay-core/src/session-context.ts`). An event with `outcome`
  always has `answer: ""` and no `sources`/`evidenceRef`.
- **`ask.ipc.ts`'s `runAndBroadcast`** writes exactly one outcome event per
  failed attempt — the one place that sees every terminal event for every
  path (`runAsk`'s early yields, the provider stream, the abort, and its own
  defensive `catch`) — through the same broadcast-wrapping `eventLog` the
  success path already uses, and never for `action === "explain"`. `phase` is
  `request` for the two known pre-provider failures (missing profile,
  "Analyze screen needs a screenshot."), `answer` for everything else the
  inner loop sees (a provider error, timeout, no-terminal fallback, or any
  cancel), and `save` for the outer `catch` — which, in practice, is reached
  only when the success path's own `eventLog.append` throws after a real
  `done`. An append that itself throws (session already ended) is logged and
  swallowed.
- **`AskThreadRow`/`toAskRow`/`transcript-md.ts`** pass `outcome` through;
  the transcript renders it as one note line, never a Q/A pair.
- **`PendingAsk` gains `askId`, `searching`, `decision`**; `useAsk` exposes
  the resolved `askId` on its own state, kept through every terminal status
  (not just cleared to `null` on a stream error) so `Panel`'s landed check can
  match a durable row by `askId` even when a cancel left accumulated streamed
  text that would never equal an outcome row's always-empty `answer`.
- **`AskBubble`** renders a failed row as a status line by kind
  (`thread.outcomeError`/`outcomeRefused`/`outcomeCancelled`) plus a stage
  line (`thread.outcomeStage.*`) — no badges, no Explain, not navigable. The
  pending row gets `onCancel`/`onResolvePending`/`searching`/`decision`,
  threaded `AskPanel` → `Panel` (two new imperative refs, mirroring
  `explainRequestRef`) → `ThreadTab` → `ThreadView` (a new
  `pendingRowControls` prop, matched to the pending row by `t` since it may
  have no `askId` yet) → `AskBubble`.
- **The composer goes quiet.** `ask-panel.tsx` no longer renders any status
  block under the input — no streaming notice, no error/refused/cancelled/
  context-incomplete paragraphs, no tool-call notice. The placeholder and the
  primary button's label stay fixed while asking (just disabled); "Ask with
  my context" is now also disabled with an empty input; a non-`done` terminal
  restores the typed question into the input. The recap notices and
  `captureFailed` stay under the composer for now — PR 2 moves them.
- **`AnswersTab`/`Panel`'s Answers badge** exclude rows with `outcome`.

### Verification

| gate                    | result                                                         |
| ----------------------- | -------------------------------------------------------------- |
| `bun run verify` (root) | exit 0 — `7 successful, 7 total`                               |
| desktop suite           | `120 passed, 1 skipped` files / `1047 passed, 2 skipped` tests |
| overlay-core suite      | included above, all green                                      |

### Deviations from the plan, and why

- **`phase` for `error` is inferred by matching the two known pre-provider
  message strings**, not carried as a field on `AskStreamEvent` — the plan's
  own phrasing ("missing profile, refusal, 'needs a screenshot'") only names
  those two `error` cases as `request`-phase, and `ask.ipc.ts` has no other
  signal to tell a pre-provider failure from a provider one once both arrive
  as the same `{ type: "error", message }` shape. Brittle to a message-text
  change in `ask-session.ts`; a future PR could carry `phase` as a real field
  on the stream event instead if that string-matching ever drifts.
- **Every exception the outer `catch` block sees is recorded as `phase:
"save"`**, including the pre-existing "provider resolver throws
  unexpectedly" defensive case — the plan's own wording ties `save` only to
  the success path's `eventLog.append` throwing, but that catch block cannot
  tell that scenario apart from any other unexpected exception with the
  information it has. In practice the only realistic way to reach it is the
  `eventLog.append` failure the plan describes, since `runAsk` turns every
  other expected failure into a typed yielded event.

### Left alone, worth a look

- `ask.cancelRun`, `ask.cancel`, `ask.keepWaiting`, `ask.answerNow`,
  `ask.cancelled`, and `ask.toolCallNotice` all stayed in the message
  catalog and were **reused** for the pending row's own controls (their
  values already matched) rather than duplicated under `thread.*` — only
  `ask.processing`, `ask.asking`, `ask.error`, `ask.refused`, and
  `ask.contextIncomplete` were unreferenced enough to remove.
- Panel's `onCancelPending`/`onResolvePending` callbacks passed to `ThreadTab`
  are new inline arrow functions on every render (unstable identity), same as
  the pre-existing `onExplain` callback right next to them — this does not
  create the infinite-loop hazard `onPendingAskChange`'s own doc comment
  warns about (nothing feeds either back into an effect dependency), just an
  `AskBubble` re-render its `memo` cannot always skip. Left as-is to match the
  existing `onExplain` precedent rather than introduce a different pattern
  for only these two.

## Usable local setup — Whisper and Phi-3.5 reasoning

**Date:** 2026-09-21
**Status:** implemented and verified in this working tree; not committed or merged.

The runtime-distribution plan merged in PR #48 supplied a design, not an
installer. The product owner requested a practical, fully local developer setup.
Installing files alone exposed a second gap: the existing reasoning adapter was
never given a running server. Both gaps are addressed here (ADR-0014).

### What works now

- Root and desktop `setup:local` / `doctor:local` commands. Setup targets the
  development app's actual `~/Library/Application Support/desktop` directory by
  default, supports an explicit `--user-data`, verifies existing weights,
  resumes downloads, and uses a setup lock. `--rebuild` rebuilds both engines.
- Whisper v1.9.2 and llama.cpp b10865 built from upstream source with static
  libraries and embedded Metal shaders. llama's unused web UI and OpenSSL are
  disabled; `otool -L` confirmed only system dylibs/frameworks in both binaries.
- `large-v3-turbo` and the existing default Phi-3.5 Mini Instruct Q4_K_M installed.
  Phi's complete file was downloaded, hashed and sized before its catalog entry
  was marked verified. Source revision and measurements are in the provenance
  ledger. Llama 3.1 remains unverified.
- A registered local reasoning subsystem owns one request's child at a time,
  starts lazily, queues competing Ask/Recap/digest calls, stops on completion or
  cancellation, and participates in coordinated quit. Startup uses the existing
  identity-checked orphan cleanup. No new backend or cloud fallback was added.
- A real Electron Ask initially hit the 20-second first-chunk deadline. Local
  requests now allow 90 seconds for queueing, loading and prompt evaluation;
  overall remains 120 seconds, and cloud first-chunk remains 20 seconds.

### Verification

- `bun run setup:local` completed; a second run reused binaries and verified
  weights successfully. `--rebuild` also completed.
- `bun run doctor:local --smoke` passed with both models loaded together:
  synthetic audio transcribed as "The quick brown fox jumps over the lazy dog
  near the river." Phi returned a nonempty summary through the production
  streaming adapter. Both child processes stopped afterwards.
- `bun run --cwd apps/desktop test:e2e:local`: **1 passed**, real confidential
  profile through the built Electron app, no Gemini key, local answer returned
  through the normal Ask path; the runtime record was removed after the answer.
  The passing run took approximately 29 seconds including app startup/teardown.
- `bunx playwright test e2e/app.spec.ts` (desktop): **1 passed**; the app also
  boots with an empty temporary data directory and retains renderer isolation.
- `bun run verify`: exit 0; lint/format/types pass; desktop **121 passed files,
  1 skipped; 1057 passed tests, 2 skipped**. Includes queue/cancel/shutdown,
  actual child cancellation during startup, confidential routing and deadline
  regression tests.

### Remaining hands-on step and scope

Run `bun run dev:desktop`, select local reasoning (and local Recap separately),
then try a real conversation with the terminal's Microphone/Screen Recording
permissions. The automated audio was a replay fixture, not the user's live
microphone. This verifies runtime operation, not model answer quality or a long
meeting benchmark. Local Phi is text-only; screenshots still need a vision
provider. The R2 distribution/signing/install-UI plan remains unimplemented.

## Qwen3.5 tiered local reasoning, per-session model on Home

**Date:** 2026-09-21
**Status:** PR #55, stacked on #52, not merged.

Phi-3.5 Mini was the only verified local reasoning model, and the local
reasoning selection was global only — no way to pick a lighter or heavier
model per session, and no visible answer when the selected model was not
actually available. This work (ADR-0015) replaces the default with Qwen3.5,
adds three verified tiers, and lets Home pick the model for the session about
to start.

### What was built

- **Three verified Qwen3.5 Instruct Q4_K_M tiers** in the LLM catalog — low
  (2B, 1.40 GB), medium (4B, 3.01 GB, **the new default**), high (9B,
  6.17 GB) — pinned to Bartowski revisions, measured on an M5 Pro/24 GB
  (realistic Ask: 1.5 s / 3.7 s / 6.4 s; full table in ADR-0015). Phi-3.5
  stays verified as a fallback entry; a settings record that already names
  Phi is left as-is — no migration rewrites an existing selection.
- **`llama-server --reasoning off`** (`src/main/reasoning/llama-process.ts`):
  Qwen3.5's chat template otherwise spends its whole token budget on hidden
  reasoning and returns an empty answer, since the provider only streams
  `content`.
- **Per-session model on Home:** the "Answers" control lists Gemini and every
  verified local model by name and tier; one that is not installed stays
  visible, disabled, with a note that local Asks will fail until it is (same
  pattern as the existing "no Gemini key" note) — Start stays enabled either
  way, since a session still transcribes. The choice is frozen into
  `SessionSettings.localReasoningModelId` at `session:start` and used by that
  session's own Asks; it is never written back to Settings.
- **Model precedence, made explicit and tested:** a profile's own `model:`
  override (D12) beats the session's Home choice, which beats the Settings
  default (`resolveLocalModelId`/`resolveSessionOrSettingsModelId`,
  `reasoning-provider.ts`). A profile override that does not name a real
  local catalog entry (a Gemini id, a typo) falls back to the session's
  choice, not straight to the catalog default. Home shows the override on the
  Answers row when it applies ("This profile answers with {model}").
- **IPC validation:** `session:start` now rejects a `localReasoningModelId`
  that does not resolve through the catalog, instead of silently running the
  catalog default while the stored session record claims an unknown id.
  `isSessionSettings` still accepts a settings object with the field entirely
  absent, for backwards compatibility with sessions stored before it existed.
- **Tier copy carries hardware facts only** ("Light — for 8 GB Macs",
  "Balanced — for 16 GB or more", "Heavy — for 24 GB or more; about twice as
  slow as Balanced"), keeping Settings' own guard against quality claims
  ("accurate", "better", "best", "recommended", "faster", "tested") intact —
  the guard test now seeds tiered entries so it actually covers this copy.

### Verification

- `bun run verify` (root): exit 0.
- Desktop suite: **121 passed files, 1 skipped; 1,079 passed tests, 2
  skipped** (new/changed coverage: `llama-process.test.ts` spawn-argv assertions for
  `--reasoning off` / `--no-webui` / `-c`; `reasoning-provider.test.ts`
  precedence-chain tests; `session.ipc.test.ts` and `session.test.ts`
  catalog-validation tests; `home-page.test.tsx` not-installed/no-id/
  profile-override tests; `llm-models.ipc.test.ts` ready-false-without-binary
  test; `session-manager.test.ts`'s `sessionSettingsFrom` test;
  `language-model-section.test.tsx`'s tiered guard test).
- Local E2E (`e2e/local-reasoning.spec.ts`) against the 4B default: **1
  passed**, ~8.6 s including app startup/teardown — faster than the prior
  Phi-based run (~29 s) at the smaller default tier's expense of quality
  headroom.

### Known gaps, not solved here

- **n = 1, not a quality benchmark.** Every measurement in ADR-0015 is a
  single Ask per tier, on one machine, in English and Spanish. No systematic
  accuracy comparison across tiers exists.
- **No 8 GB machine was tested.** The low tier is sized for one on paper
  (1.7 GB resident), not measured on one.
- **Digest and Recap still run on the Settings default, not the session's
  model** — their resolvers have no access to the live session
  (`session-manager.ts`). Under ADR-0014's lazy request-owned runtime, a
  session answered by one tier can trigger a digest on a different tier: a
  second model load, not a reuse of the one already warm. Tracked as a
  roadmap follow-up (`docs/specs/2026-09-21-local-usability-roadmap.md` §3).
- No E2E covers starting a session with a **non-default** tier on Home —
  today's E2E only exercises the catalog default. Also tracked in the
  roadmap §3.

## English language lock for Whisper transcription

**Date:** 2026-09-21
**Status:** built on branch `feat/transcription-language-lock` (PR #54), not merged.

The owner's first real sessions with local Whisper transcription (also
2026-09-21) were unpleasant: the microphone channel's language flipped
per-segment to Russian or German on short or noisy clips, and Spanish speech
came back translated into English rather than transcribed. September 16
sessions have no `events.jsonl`, so these were the first sessions this app
ever transcribed anything in — latent pipeline behavior, not a regression.

### What was built

- **`whisper-server-transcription.ts` sends `language=en`** instead of
  `language=auto` on every segment (was already an explicit request field,
  D25). The constant that used to live only there moved to
  `apps/desktop/src/shared/types/ai.ts` as `TRANSCRIPTION_LANGUAGE` (with a
  `TranscriptionLanguage` type, currently just `"en"`), re-exported through
  `src/shared/types/index.ts`, so main's request and Home's "Spoken language"
  select (`home-page.tsx`) read the same single source of truth instead of
  two independent `"en"` literals.
- **A measured baseline document**,
  `docs/learning/2026-09-21-transcription-quality-baseline.md`, backs the
  change and records what was tried and rejected. Its own benchmark scripts
  are committed at `apps/desktop/scripts/bench/` (Python, stdlib only; WAV
  clips are not committed) instead of staying in the session scratchpad.

### Key findings from the baseline

- **The lock trades one defect for another.** It removes the Russian/German
  misfires and saves about 0.4 s per segment (no language-detection pass),
  but locking to English now translates Spanish speech into English instead
  of transcribing it. The owner speaks both languages; **no automatic
  language switch exists yet** — this PR is deliberately just the lock, not
  a fix for Spanish sessions.
- **The existing no-speech filter is inert.**
  `packages/overlay-core/src/transcript-filter.ts` drops segments with
  `noSpeechProb >= 0.6` (D25), but whisper-server v1.9.2 reports
  `no_speech_prob` around 1e-10 for silence and for real speech alike, so the
  check essentially never fires. Documented in place (doc comment, no
  behavior change) rather than "fixed" by tuning the threshold, since the
  model's own signal does not separate the two cases at any threshold; real
  fixes are upstream (neural VAD, or a first-word-probability signal).
- **Whisper invents text on non-speech audio** — most consistently "Thank
  you.", regardless of language setting — when fed silence or quiet noise.
  This is upstream of the language lock; the real fix is not sending
  non-speech audio in the first place (the current VAD opens a segment after
  40 ms above an RMS threshold).
- **A "< 1 s" segment-duration cutoff was considered and rejected** — real
  short utterances ("Yeah.", "Sí, claro.") are well under 1 s and would be
  dropped along with the hallucinations.

### Verification

| gate                    | result                                                         |
| ----------------------- | -------------------------------------------------------------- |
| `bun run verify` (root) | exit 0 — `7 successful, 7 total`                               |
| desktop suite           | `120 passed, 1 skipped` files / `1047 passed, 2 skipped` tests |

### Not done

No automatic English/Spanish switch. No neural VAD. The no-speech filter
threshold is unchanged (documented as inert, not fixed). The junk-phrase list
was not extended with the plain forms ("Thank you.", "Gracias.") the baseline
found in real sessions.

## In-app language-model downloads with a disk-space check

**Date:** 2026-09-22
**Status:** built on branch `feat/llm-in-app-download` (stacked on PR #52),
not merged. Implements roadmap §1
(`docs/specs/2026-09-21-local-usability-roadmap.md`) for language models;
references ADR-0012 and ADR-0015 rather than adding a new ADR.

Before this, a local language model could only reach this machine through the
developer command `bun run setup:local`. Settings said so in as many words
("In-app language-model downloads are not available yet"), and Home's Answers
select disabled a not-installed model outright — there was no path from
"select it" to "it works" inside the app at all.

### What was built

- **`window.api.llmModels.download`/`cancel`/`onProgress`**
  (`src/main/ipc/llm-models.ipc.ts`), reusing
  `src/main/transcription/model-download.ts`'s resumable-`.partial`-then-verify
  downloader rather than a second copy of it. That module was generalized to
  take a plain `{id, file, bytes, sha256}` entry plus an explicit `url` (it
  used to hardcode the Whisper catalog's own URL builder) — the Whisper path
  (`models.ipc.ts`) passes `modelDownloadUrl(entry)` exactly as before, and a
  new `llmModelDownloadUrl(entry)` (`llm-catalog.ts`) builds the equivalent
  Hugging Face URL for a language-model entry, matching
  `scripts/local-setup.ts`'s own `downloadLlm` by hand-verified construction.
  Every id arriving over IPC is resolved through `llmCatalogEntry` before it
  ever becomes a path; only a verified entry with a pinned `source` can be
  downloaded; a download never overwrites an already-verified file on disk;
  one download per model id at a time (a _different_ model may download
  concurrently — a narrower lock than the Whisper surface's single global
  one, since a language-model transfer is not on a live session's audio
  hot path the way the Whisper model is); a download is refused outright
  while that same model id is loaded/running under the local reasoning
  subsystem's one child slot (`local-reasoning.ts`'s new `activeModelId()`).
- **The disk-space check is its own pure module**,
  `src/main/models/disk-space.ts`: `required = entry.bytes −
existingPartialBytes + margin`, margin = `max(1 GiB, 10% of bytes)`,
  compared against `fs.statfs`'s `bavail × bsize` on the volume holding
  `userData`. Unit-tested directly (exact fit, the margin's floor/percentage
  crossover, an existing partial, insufficient space) with no real
  filesystem involved. Exposed through `LlmModelState.diskCheck` (`null` for
  an entry already on disk or with nothing to check a transfer against),
  recomputed on every `list()` call and **rechecked again** at the start of
  `download()` — free space can change between the two.
- **`LlmModelState` gained `engineReady`, `progress` and `diskCheck`.**
  `engineReady` is the same value on every row in one `list()` response (the
  `llama-server` binary's presence does not depend on which model), exposed
  per-entry so the renderer never needs a second call to tell "weights
  missing" apart from "engine missing" — the two causes `ready: false` alone
  cannot distinguish. A model whose weights are already on disk but whose
  engine is not shows a plain "the engine is missing, run `bun run
setup:local`" message and no Download button at all — ADR-0012 Stage 2's
  in-app engine install stays out of scope; downloading weights never claims
  readiness on their own.
- **Home's Answers select**: a not-installed verified local model is now
  selectable (previously it was drawn disabled) — picking one shows its size,
  "Needs X GB · Y GB free", and Download/Cancel/Retry inline in the row's own
  note area, using the exact same live state (`llmModels.list()`) Settings
  reads. Starting a session with a model still not installed remains allowed,
  unchanged from before this task — the existing "local Asks will fail until
  it is" note stays.
- **Settings' language-model section** gets the identical Download surface
  per not-installed verified row, replacing the old static "not available
  yet" sentence.
- **One shared hook and one shared component** back both surfaces:
  `src/renderer/src/features/models/use-llm-downloads.ts`
  (`useLlmDownloads`, mirroring `model-section.tsx`'s own
  fetch/refresh/progress shape for the Whisper catalog) and
  `llm-download-panel.tsx` (`LlmDownloadPanel`), instead of two
  near-identical download UIs.
- **i18n:** new `models.engineMissing`/`diskNeeds`/`retry` keys (EN + ES,
  shared by both surfaces); `languageModel.notDownloadableYet` was removed
  (the sentence it stated is no longer true). The existing guard test
  forbidding quality words ("best", "recommended", "faster", …) in the
  language-model section was kept green with the new copy.

### Judgment calls

- **Roadmap §1 named Settings only; the owner's actual request** ("a
  download button for every not-installed item in the Home model selector")
  **extended the same surface to Home.** Both read/write the identical
  `window.api.llmModels` calls, so there is no second contract to keep in
  sync — this is treated as the roadmap's own scope catching up to a request
  made after it was written, not scope creep.
- **The `SettingRow` note wrapper changed from `<p>` to `<div>`**
  (`home-page.tsx`) so the download panel — a block element — can render
  inside it; a `<div>` inside a `<p>` is invalid HTML. No visual change: the
  CSS class this wrapper carries styles a block element either way.
- **Session activity does not gate a language-model download**, unlike the
  Whisper surface's `isSessionActive()` refusal. A language model is only
  read when a local Ask/Recap/digest actually runs, not continuously like
  the transcription model, so a session using Gemini can download a language
  model in the background without contending for the same resource the
  Whisper lock protects. The one real conflict — downloading the _exact_
  model a running local request currently has loaded — is refused via
  `isModelInUse`, not via a blanket session check.
- **`setup:local`'s own disk check, the engine-build temporary-space
  estimate, and disk-space UI for the Whisper downloader** are not built —
  out of scope for this task, which the roadmap's own "Not done here" note
  (added to the roadmap doc alongside this entry) names explicitly.

### Verification

- `bun run verify` (root): exit 0 — lint, format check, type-check (main +
  web `tsconfig`s) and the full desktop test suite all pass.
- Desktop suite: **122 passed files, 1 skipped; 1,120 passed tests, 2
  skipped** (up from 121/1,079 on the branch this stacks on) — new/changed
  coverage: `disk-space.test.ts` (new, 10 tests, no filesystem); the
  generalized `model-download.test.ts` (`url` field, Whisper path
  unchanged); `models.ipc.test.ts` (passes `url` through
  `modelDownloadUrl`); `llm-models.ipc.test.ts` (grew from 5 to 18 tests:
  `diskCheck` shape, `engineReady`, download/cancel refusals — unknown id,
  unverified entry, already-downloaded, in-use, insufficient space, already
  in progress — concurrent-different-model downloads, progress broadcast,
  cancel-then-cancelled-outcome); `local-reasoning.test.ts` (`activeModelId()`
  lifecycle); `language-model-section.test.tsx` (grew from 8 to 14 tests:
  Download/progress/cancel/retry/engine-missing/insufficient-space, plus the
  existing quality-word guard re-verified against the new copy);
  `home-page.test.tsx` (grew by 5 tests: the same states, from Home's
  Answers row, plus the not-installed option becoming selectable rather than
  disabled).
- `packages/i18n`'s own parity test (en/es key sets match, no empty
  translation): passing.

### Not done

Real-network verification: no test downloads a real multi-gigabyte model —
every test uses a local HTTP fixture or a fake `download()`, matching the
existing Whisper downloader tests' own pattern. Not hand-verified end to end
in the packaged app (`bun run dev:desktop`, click Download, watch a real
transfer land) — out of scope for this isolated worktree, which was
explicitly told not to touch the real installed model/runtime directory.
`setup:local`'s disk check, the engine-build space estimate, and Whisper
downloader disk-space UI remain open (see the roadmap doc's own "Not done
here" note).

---

## Silero VAD gate against invented "Thank you." (2026-09-22)

**Branch:** `feat/silero-vad-gate` (not merged).
**Status:** implemented, measured on synthetic clips and in one real call
(microphone "Thank you." share 66% → 2%).

### What was built

- whisper-server starts with `--vad --vad-model <userData>/models/vad/ggml-silero-v5.1.2.bin`
  when that file exists, and exactly as before when it does not
  (`whisperServerArgs` in `whisper-process.ts`, `vadModelPath` in
  `runtime-locator.ts`) — ADR-0016.
- `SILERO_VAD_MODEL` pins the file, size, SHA-256, repository and revision.
  `scripts/setup-local-runtimes.sh` downloads and verifies it on every run.
- Measurements: `docs/learning/2026-09-22-silero-vad-gate.md`. With the gate, all
  8 synthetic non-speech clips (silence, noise, typing, knocks) came back
  empty; 6 of them produced "Thank you." without it. All real phrases
  survived, including one at 4% amplitude.

### Why

In the owner's 2026-09-22 meeting, 66% of the microphone channel's segments
were an invented "Thank you." caused by typing and desk knocks.

### Verification

- Transcription unit tests: 6 files, 61 tests passing, 5 of them new (VAD argument
  building, VAD model resolution, the service passing the path through, the `transcription.ready` log).
- `setup-local-runtimes.sh` run against the owner's real `userData`: downloaded
  and verified the model in ~4 s, without rebuilding or re-downloading
  anything else.

- Real call with deliberate typing and knocking: microphone "Thank you." share
  went from 66% (77 of 116) to 2% (1 of 47), and short real answers survived.
- Each engine start now logs `transcription.ready` with `vad: true|false`, so a
  session's gate state is visible in `userData/logs`.

### Not done

- The in-app Whisper download does not fetch the VAD model, and nothing tells
  the person when the model is missing.

---

## Two local transcription engines, chosen on Home (2026-09-22)

**Branch:** `feat/transcription-engine-choice`.
**Status:** implemented; ADR-0017.

### What was built

- `TRANSCRIPTION_MODES` gains `local-parakeet`, so the engine is a value on
  D14's existing transcription axis rather than a new axis.
- `main/transcription/engines.ts` — both engines behind one adapter shape
  (`locate` / `startProcess` / `createPort` / `cleanupOrphans`).
  `transcription-service.ts` picks by the mode the session chose and knows
  nothing about either engine.
- Parakeet runs as a child process (`sherpa-process.ts`,
  `sherpa-transcription.ts`), because `sherpa-onnx-node` cannot load inside
  Electron; `scripts/setup-local-sherpa.sh` installs runtime and weights.
- Home: one control listing every engine-and-model pair
  (`shared/models/transcription-options.ts`), each with size and language
  coverage; a missing runtime shows as "not installed" inside its own option.
  The spoken-language row names the model when that model is English-only.
- `SessionSettings.transcriptionModelId` freezes the model per session, the
  counterpart of `localReasoningModelId`; `session:start` rejects an id no
  catalog knows.
- Settings: `TranscriptionEngineSection`, the same list, as the default new
  sessions inherit.
- `transcription:engines` IPC reports which engines are installed, read on
  every Home mount so an engine installed while the app is open shows up.
- `transcription.ready` now logs the engine; `engine` was added to the log
  allowlist (deny-by-default redaction would otherwise log its length).

### Verification

- `bun run verify` (root): exit 0.
- Desktop suite: **125 files, 1143 tests passing** (from 122/1120) — new:
  `engines.test.ts` (6, per-engine install detection and the refusal to serve
  an unimplemented mode), `transcription-engine-section.test.tsx` (4,
  including the "never says better" guard), 3 Home tests (default, per-session
  choice reaching `session:start` without touching Settings, disabled state),
  plus the `transcription.ready` assertion.

### Not done

- Parakeet's install is not checksum-pinned (it unpacks a prebuilt release);
  Whisper's and Silero's are. Must close before a packaged release.
- Parakeet spells numbers out where Whisper writes digits; nothing normalizes
  it.
- Its per-token confidence is parsed and dropped — D25's real confidence rule
  is a separate change.
- No orphan-record handling for the sherpa child.

---

## Settings are remembered, and the summary finally works (2026-09-24)

**Branch:** `feat/remembered-session-defaults`.
**Status:** implemented; ADR-0018, ADR-0019.

### What was wrong

Three reports, one cause. Home's engine/model choice was a per-session draft
that was never written back, so it reset every launch — and the stored value
it never reached is the one the post-session digest resolves against. Read off
disk before any change: **15 of 15 stored sessions had failed their digest**
with "No Gemini API key is configured yet", including three whose own
`session.json` recorded `reasoningMode: "local-llama"`. The stored default was
`gemini` because `DEFAULT_REASONING_MODE` was, and a fresh install has no key
and no way to get one.

### What was built

- **`app/settings-store.ts`** — a zustand store replaces `SettingsProvider`.
  No `persist` middleware: main owns and validates the file, so each setter
  round-trips through `settings:update` and the store holds what came back,
  never the optimistic patch. Seeded by `hydrateSettings()` before the first
  paint; `subscribeToSettings()` follows main's broadcasts. Reading it
  unhydrated throws rather than rendering plausible defaults.
- **`useSessionDraft` writes through.** Home and the Settings sections are two
  views of one value. `profileSlug` stays per-session. The snapshot guarantee
  is untouched — it lives in `sessionSettingsFrom`, in main.
- **`DEFAULT_REASONING_MODE` is `local-llama`.** A default must name something
  a fresh install can reach.
- **`transcriptionOptionsByAvailability`** sinks a not-installed engine to the
  bottom of both lists; Home's Answers list puts local models above Gemini.
  Nothing is hidden.
- **The digest resolves against the digested session's own record**
  (ADR-0019). `DigestProviderResolver` takes `(sessionId, profile)` — a
  required argument, so resolving without naming the session does not compile
  — and `readStoredSessionSettings` reads that session's `session.json`
  through the same validation `getCurrentSession()` uses, falling back to the
  global default only for a pre-field or corrupt record. N1 stays structurally
  unwritable: the resolver's deps still have no `getCurrentSession`.
- **History stops claiming work that is not happening.** A `pending` digest
  with a recorded `lastError` reads as waiting to retry, not "Summarizing…",
  and its error is surfaced like a failed one's.

### Verification

- `bun run verify` (root): exit 0 — **126 files, 1159 tests passing**, 7 turbo
  tasks.
- New tests worth naming: the digest for a session recorded `local-llama`
  resolves locally while the global says Gemini; a manual retry for session A
  while session B is live resolves against A's record — with B's mode set
  equal to the global default, so either wrong source fails the test;
  `readStoredSessionSettings` against real files (present / missing /
  pre-field / corrupt); Home remembers each control it edits.

### Not done

- `buildRecapProviderResolver` is deliberately unchanged — Recap is a live,
  manual action with its own `recapReasoningMode`, not a stored artifact with
  frozen settings. Reasoning in ADR-0019.
- No retry affordance for a `pending`-with-error digest; the badge tells the
  truth about it, but the button stays gated to terminal states.
- The back catalogue is not re-digested automatically (D24). The 12 sessions
  at `attempts: 3` need "Generate summary" once each.
- `DEFAULT_SETTINGS` in `test/render.tsx` still seeds `reasoningMode: "gemini"`
  — a legitimate machine state, but no longer the product default.

## Engines inside the signed app, composer fixes, move shortcut (2026-09-30)

**Status:** code done and packaged unsigned; the signed/notarized build has not
run yet. Branch `wip/composer-and-bundled-engines`.

### What was built

- **ADR-0024 implemented, as amended 2026-09-30.** `llamaBinaryPath` and the
  sherpa locator look in `Contents/Resources/engines/` first, then under
  `userData`. `scripts/stage-engines.sh` copies llama-server, the sherpa
  offline websocket server and `libonnxruntime.dylib` (44 MB) into
  `apps/desktop/engines/` with a SHA-256 manifest, and fails on a missing or
  non-arm64 file. `electron-builder.yml` ships that directory through
  `extraResources`. `release-desktop.yml` builds the engines on its macOS runner
  and releases arm64 only.
- **Composer.** The inner input no longer draws a second focus ring inside the
  row's. The primary button is never disabled for being empty: "Assist me"
  while empty, "Ask" once text is typed, and it keeps the in-flight run's label.
- **Move shortcuts** default to Command+Option+Arrow on macOS; Option+Arrow
  stole word-by-word cursor movement system-wide. A stored retired default is
  upgraded on load, a real rebinding kept.

### Verification

- `bun run package:dev` (unsigned): the `.app` holds the four files under
  `Contents/Resources/engines/`, none in `app.asar`; the staged sherpa server
  and llama-server both start from `engines/` with no `DYLD_LIBRARY_PATH`.
- The packaged app was not launched against a `userData` without runtimes, so
  "a fresh install uses the bundled engines" is covered by unit tests only.

### Not done

- The signed and notarized build. The owner's signing and R2 secrets are in the
  `production` environment as of 2026-09-30; no run has used them yet.
- `publish.url` is still `https://example.com/updates/`, so auto-update does not
  work.
- The quick-actions row still has a ghost "Assist me" that duplicates the
  primary button while the composer is empty.

## Gemini answers from the next model when one fails (2026-09-30)

**Status:** code done, unit-tested; not yet exercised against the live API.

### What was built

- A Gemini request coalesces over a model chain: `gemini-3.5-flash`, then
  `gemini-3.6-flash`, then `gemini-3.5-flash-lite`, one attempt each. It moves on
  for a retired (`404`), overloaded (`503`/`500`) or rate-limited (`429`) model,
  and only before any text or tool call has streamed. Asks, recaps and digests
  all get it. ADR-0026 amended, ADR-0027's open problem updated.
- A retired model says so, instead of "Try again in a moment".

### Why

A real interview on 2026-09-30 lost every Ask: first to the retired
`gemini-2.5-flash` (a stale branch was checked out), then to a `503` on
`gemini-3.5-flash`.

### Not done

- The fallback ids are not verified against the API; a wrong one costs a round
  trip, not an answer. The owner's four React interview questions are the live
  check.
- No fallback to local reasoning when every Gemini model fails.

## Yui UI refresh: widget status, Chicha palette, honest "Answers run on" (2026-09-30)

**Status:** code done and verified by `bun run verify`; not yet looked at in
the running app. Branch `feat/yui-ui-refresh`.

### What was built

- **Yui is the widget's status.** The bare pending-segment count on Stop is
  gone. Yui's face, a coloured dot and a short label say Listening, Paused,
  Transcribing…, Thinking…, Answer ready or Something failed; clicking her
  opens the panel. Ask status comes from the `ask:chunk` broadcast every
  window already receives — no new IPC. Capture failures do not drive the
  failed state yet: there is no transient capture-failure event.
- **Chicha semantic palette** in `theme.css`, plus `--status-thinking` and
  `--status-success`. Error text uses `#FF4D6F` (derived from `#FF1744`,
  which fails 4.5:1 on its own quiet tint).
- **"Answers run on"** replaces the decorative "Runs on" row and writes
  `reasoningMode`; Answers lists only that side's models; Transcript states it
  always runs on this Mac. Cloud is disabled for a profile with a local
  `model:` override or `confidential: true`.
- **The app is called Yui** (ADR-0028). `appId` unchanged; `userData` pinned
  to `…/Application Support/desktop`.

### Not done

- The landing web app (TanStack Start + i18n) waits for its spec.
- Home colours two notes by row position (`:nth-child`); reordering Home's
  rows moves the colour with it.

## Faster live answers, an Explain that is not cut off, and a visible wait (2026-10-01)

**Status:** code done, unit-tested; latency not yet re-measured live.

- Live Asks think at `low`, Explain at `medium` with a 60 s first-word deadline
  (was 20 s, which cut off a real Explain). ADR-0026 amended with the
  measurement behind it.
- A pending answer and a pending explanation both show Yui thinking and a
  sweeping highlight over the waiting text; the explanation used to be a still
  line of text.
- Logs: `explanationId`, `parentAskId` and the fallback's `nextModel` /
  `requestedModel` are now kept verbatim instead of reduced to `…Chars`, so an
  explain record can be tied to its answer and a fallback names its models.

## Yui landing site: `apps/web`, 10 sections, EN/ES prerendered (2026-10-01)

**Status:** superseded the same day — see the entry below. `apps/web` no
longer exists; everything built here was ported into `apps/web-hono`
verbatim (ADR-0029). This entry is kept for the history of what was built
and the real bug found along the way; read paths below as historical.

**Status (as shipped here, now historical):** code done, `bun run verify`
passes; not deployed, not visually reviewed against the design beyond the
HTML/CSS described below.

### What was built

- A new `apps/web` (package name `web`): TanStack Start + React 19 + Tailwind
  v4, built as prerendered static HTML with no server data, no auth and no
  oRPC — `vite.config.ts`'s `tanstackStart({ prerender: { enabled: true,
crawlLinks: true } })`. `bun run --cwd apps/web build` emits
  `dist/client/index.html`, `dist/client/en/index.html` and
  `dist/client/es/index.html`. Deployed the same shape as `apps/web-hono`
  (Cloudflare Workers static assets), minus the SSR fallback and the API
  service binding it doesn't need.
- All 10 sections from issue #86, in order: sticky nav, hero, LISTEN,
  UNDERSTAND (mirrored), YOUR CONTEXT, SCREEN, Together, INVISIBLE, PRIVACY,
  closing CTA, footer — `apps/web/src/components/landing/`. A web-only
  `YuiMascot` copies the `BLOB` path from
  `apps/desktop/src/renderer/src/ui/yui-face.tsx` (comment names the source)
  in the dark treatment the issue specifies, with `open`/`closed`/`sparks`
  variants — kept as a sibling component, not a shared one, since the issue
  leaves "are the two mascots one character?" as its own open question.
- i18n: reused `@invisible-assistant/i18n` as-is (ADR-0004), no second
  library. Routes `/en` and `/es`, plus `/` which renders the English page
  (chosen over a redirect, so every route is a complete static document).
  Landing copy lives under a new `landing.*` namespace in both
  `packages/i18n/messages/{en,es}.json`; the parity test passes. Spanish is a
  natural rewrite, not a literal translation; "Yui" stays untranslated.
  `src/lib/locale-routing.ts` maps a pathname to its locale and computes the
  nav's EN/ES switch target, with its own unit tests.
- Styling: the Llimp'i Chicha palette as Tailwind v4 `@theme` tokens in
  `apps/web/src/styles/theme.css` — the one Tailwind source for this app (hub:
  `web/tailwind-v4-split-css-cascade.md`). Geist + Geist Mono + Instrument
  Serif italic (for the accent phrases), reduced-motion-aware CSS animations
  for the UNDERSTAND section's thinking dots and the waveform bars, and an
  `IntersectionObserver`-backed `useReveal` hook for the scroll fade/slide-up.
- Copy adjustments applied as directed: the SCREEN quote is "Look at this." /
  "Mira esto." (no voice wake word), every Download button reads
  `DOWNLOAD_URL` from `apps/web/src/config.ts` (currently `#download`, with a
  comment explaining there is no signed build yet), and the INVISIBLE section
  carries a code comment flagging the macOS 15+ ScreenCaptureKit claim as
  pending verification (issue #86's own checklist item).
- SEO: title, meta description, OG tags and en/es/x-default hreflang
  alternates, built per-route in `src/lib/seo.ts` from the same `landing.meta`
  catalog keys — verified in the actual prerendered HTML, not just at the
  component level.
- A smoke test (`apps/web/src/components/landing/__tests__/landing-page.test.tsx`)
  renders the full landing page in both locales and asserts exactly one `h1`
  with the right headline and that every "Download" button points at
  `DOWNLOAD_URL`, plus the locale-routing unit tests. `apps/web` is wired into
  root `verify` the same way every other workspace package is (turbo
  auto-discovers its `check-types`/`test` scripts; `lint`/`format` already
  scan the whole repo).

### A real bug found along the way

`@invisible-assistant/i18n` declares `"react": "^19"` as a loose peer
dependency, while every app in this repo pins an exact `"19.2.3"`. Bun's
isolated linker resolved that loose range to a different patch (`19.2.4`) for
i18n's own `node_modules`, so `use-intl` (nested inside it) rendered with a
second React instance — "Invalid hook call" the moment a test actually
mounted `<I18nProvider>`. `apps/desktop/vitest.config.ts`'s renderer project
already works around exactly this with `resolve.dedupe` plus
`test.server.deps.inline: [/use-intl/]` (not the top-level, dev-server
`server` key — the bug in an earlier draft of `apps/web/vitest.config.ts` was
putting it there, where Vitest never reads it). `apps/web/vitest.config.ts`
now carries the same fix with a comment pointing at the sibling config. The
underlying version mismatch itself is unfixed — it would reappear for any
new workspace package that renders `<I18nProvider>` under test.

### Not done

- `DOWNLOAD_URL` is still the placeholder (`#download`) — no signed public
  build exists yet (same gap `publish.url` has in the desktop updater
  config). `SITE_URL` in `apps/web/src/config.ts` is also a placeholder
  domain, used only so OG/hreflang tags are valid absolute URLs; replace both
  before the first real deploy.
- The macOS 15+ "stays outside your screen capture at the system level" claim
  ships as designed (owner-approved default) but is unverified against
  ScreenCaptureKit — flagged in code at the INVISIBLE section, not resolved.
- Not deployed to Cloudflare; `wrangler deploy` has not been run. No real
  domain, so hreflang/OG absolute URLs point at a placeholder.
- Visual review was HTML/CSS-level only (prerendered output inspected with
  `curl` against a `vite preview` server, and the generated class lists read
  by hand) — no screenshot or browser-rendered comparison against the issue's
  mocks.
- The connector lines from each Together-section card into the mascot are a
  short decorative gradient tick, not literal curved paths into the mascot's
  position a few rows below — called out in that component's own comment.

## Yui landing site moves into `apps/web-hono`; `apps/web` deleted (2026-10-01)

**Status:** code done, `bun run verify` and `bun run --cwd apps/web-hono build`
both exit 0; `/`, `/en/`, `/es/` and `/auth/login` verified live against a
built, served app with `server-hono` NOT running; not deployed.

### What moved

Everything the entry above describes — `src/components/landing/`,
`src/lib/{seo,locale-routing}.ts` (+ their tests), `src/config.ts`, the three
landing routes, `src/styles/theme.css`, and the vitest config — ported
unchanged into `apps/web-hono`. `apps/web` is deleted; ADR-0029 has the full
decision record, including why (the owner is about to add a database and a
real Cloudflare env to `apps/web-hono`, making it the web product's actual
home, which leaves no reason for a second, nearly-identical app).

### The restructuring the merge required

- A new pathless layout, `apps/web-hono/src/routes/_app.tsx`, now owns the
  template's `Header`, `Toaster`, and dev-only router/query devtools, plus
  the one `getAuthSession()` call that used to run in `__root.tsx`'s
  `beforeLoad` for every route. `auth/login`, `auth/signup`, `_authenticated`
  and its `todos` child moved under it (same URLs — pathless layouts add no
  path segment). The landing routes (`/`, `/en`, `/es`) are siblings of
  `_app`, not children, so none of that chrome or the session fetch runs for
  them — confirmed live: the landing renders correctly with `server-hono` not
  running at all.
- `apps/web-hono/src/routes/__root.tsx` lost the template's `Header` render
  and its `beforeLoad`; its default `<title>` is now "Yui" (was "Monorepo
  Template") and `<html lang>` follows the ported `localeFromPathname` on
  every route (landing routes get "en"/"es", everything else falls back to
  "en", same fallback the original `apps/web` used for its own non-locale
  paths).
- `apps/web-hono/src/index.css` gained the Chicha palette from
  `apps/web/src/styles/theme.css`, with `@import
"@invisible-assistant/web-ui/styles.css"` kept first and the `@source` globs
  adjusted for the file's new location (`./components`, `./routes` instead of
  `../components`, `../routes`).
- `apps/web-hono` stays a hybrid SSR Worker, not a fully static site like the
  old `apps/web` was: `vite.config.ts` now prerenders exactly `/`, `/en` and
  `/es` (`tanstackStart({ pages: [...], prerender: { enabled: true,
crawlLinks: false, autoStaticPathsDiscovery: false } })`), while `auth/*`,
  `/todos` and `/api/*` still run through the SSR Worker entry. A real
  surprise along the way: `crawlLinks: false` alone was not enough — a first
  build still prerendered `/auth/login`, `/auth/signup` and `/todos/` (baking
  an unauthenticated snapshot of each into static HTML) because
  `autoStaticPathsDiscovery` defaults to discovering every statically-pathed
  route in the tree regardless of `crawlLinks`. Setting it `false` explicitly
  fixed it; confirmed by inspecting the build's own `[prerender] Prerendered
N pages:` log, which now lists exactly three.
- `apps/web-hono/package.json` gained the landing's runtime deps
  (`@invisible-assistant/i18n`, the three Fontsource packages) and a `test`
  script (`vitest run`); `apps/web-hono/vitest.config.ts` and
  `src/vitest.setup.ts` are new, ported from `apps/web` unchanged (same
  `resolve.dedupe` + `test.server.deps.inline: [/use-intl/]` workaround for
  the duplicate-React-instance bug the original build found). No
  `check-types` script was added: `apps/web-hono/vitest.config.ts` doesn't
  type-check cleanly under `tsc --noEmit` in this repo today (two different
  resolved `vite` versions — `7.3.0` and `7.3.1` — produce structurally
  incompatible `Plugin` types for `vitest/config`'s `defineConfig` overload).
  `apps/web`'s own `tsconfig.json` scoped `include` to `src/**/*` and never
  hit this, since its vitest config lived at the app root; `apps/web-hono`'s
  broader `include` would hit it the moment a `check-types` script exists.
  This is a pre-existing, repo-wide duplicate-dependency issue, not something
  this port introduced — left unfixed as out of scope, and flagged here so it
  doesn't get rediscovered as a surprise later.

### Verified

- `bun install` then `bun run verify` exit 0 (lint, format check, package
  builds, `check-types`, `test` across every workspace).
  `apps/web-hono`'s own test run: 2 test files, 13 tests, all passing
  (`src/lib/__tests__/locale-routing.test.ts`,
  `src/components/landing/__tests__/landing-page.test.tsx`).
- `bun run --cwd apps/web-hono build` exits 0 and prerenders exactly
  `dist/client/index.html`, `dist/client/en/index.html`,
  `dist/client/es/index.html`.
- Served the build with `vite preview` on port 4173 (`server-hono` not
  running): `curl -sL` against `/`, `/en/` and `/es/` all return HTTP 200,
  the right `<html lang>` (en/en/es), the right `h1` ("You talk." / "Tú
  hablas."), and no "Monorepo Template" anywhere in the HTML. `/auth/login`
  also returns HTTP 200 (the session fetch to an unreachable `server-hono`
  fails and is caught, so the page renders as "not authenticated" instead of
  erroring) — though its `Header` nav link still reads "Monorepo Template",
  since rebranding the kept-as-is auth/todos example was out of this port's
  scope.
- A headless-Chrome screenshot of `/en/` at 1440×950 confirms the violet CTA
  buttons, Geist headlines, the italic serif accent phrase, the pill nav, and
  the magenta/violet glows, with no template header on the page.

### Not done

- Everything already listed as "Not done" in the entry above still applies
  (`DOWNLOAD_URL`/`SITE_URL` placeholders, the ScreenCaptureKit claim
  unverified, no deploy, the Together-section connector lines).
- The template `Header`'s nav brand text ("Monorepo Template") on
  `/auth/login`, `/auth/signup` and `/todos` was left as-is — out of this
  port's scope (see "Verified" above).
- The pre-existing duplicate-`vite`-version `tsc` issue on
  `apps/web-hono/vitest.config.ts` (see above) is unfixed.

## The Parakeet checkpoint downloads from the app (2026-10-05)

**Status:** code done, unit-tested; the real 639 MB download not yet run from a
packaged build.

- Home and Settings offer the transcription checkpoint's download under the
  engine choice, with progress, cancel and retry. Before this, a fresh machine
  showed "model missing" and the only fix was `scripts/setup-local-sherpa.sh`.
  Weights are data and are downloaded; the engine is not (ADR-0024).
- `shared/models/parakeet-catalog.json` pins the Hugging Face revision and each
  of the four files' size and SHA-256. The app and the setup script both read it.
- All-or-nothing: files land in `<model>.partial/`, each verified by SHA-256,
  and the directory is renamed into place only when all four are. The engine
  never sees a partial checkpoint; a retry fetches only what is missing.
- The shared downloader (`model-download.ts`, also used for language models)
  now fails a transfer that receives no byte for 30 s. Before, a connection
  that stayed open without sending hung the download forever at the same
  percentage. The partial is kept, so the retry resumes.

## Each Gemini model gets its own wait (2026-10-05)

**Status:** code done, unit-tested; not yet seen live under saturation.

A model silent past its budget (6 s live, 20 s explain/recap/digest) is skipped
without waiting for its `503`, and Flash-Lite is now second in the chain. On
2026-10-05 a 17 s `503` from `gemini-3.6-flash` used up the Ask's whole 20 s
deadline before Flash-Lite could start. ADR-0026 amended.

## OpenAI as a second cloud reasoning provider (2026-10-05)

**Status:** code done, unit-tested; not yet exercised against the live OpenAI API.

- New `openai` reasoning mode (ADR-0030): `gpt-6-sol`, falling back to
  `gpt-6-luna`, through TanStack AI's official OpenAI adapter, called directly.
  Key stored encrypted, with a Test button in Settings; Home's Cloud side offers
  OpenAI and Gemini.
- `chat-provider.ts` now holds the `chat()` translation and the model chain both
  cloud providers use. `@tanstack/ai` 0.53.0 → 0.64.1.
- Log redaction strips OpenAI `sk-…` keys.

**Not done:** falling back from one cloud provider to the other.

## Transcription and dev tooling cleanup (2026-10-07)

**Status:** code done, unit-tested; the `setup:local` refusal exercised for
real with `--assume-free 1` against an empty user-data directory.

- The Whisper-only `no_speech_prob` filter branch is gone: `noSpeechProb`,
  `noSpeechProbThreshold` and the `no-speech-prob` reason no longer exist in
  `transcript-filter.ts`, `transcription-port.ts` or the shared fixtures. It
  was measured inert (baseline §4) and, since ADR-0025, produced by no engine.
  The fixtures that used it now exercise Parakeet's per-token confidence at the
  spike's measured values. ADR-0023 amended.
- `setup:local` checks disk space before any download or build. It sums the
  language model and the Parakeet checkpoint files still to fetch (crediting a
  resumable LLM `.partial`, and counting the full size for `--llm-file`, which
  copies), applies `disk-space.ts`'s margin once for the whole run, and refuses
  with the artifacts, required and free amounts, and paths
  (`scripts/local-setup-disk.ts`). The engine archive (~18 MB) and the
  llama.cpp build tree in `mktemp -d` are still not counted, per the roadmap.

## Anthropic as a third cloud reasoning provider (2026-10-13)

**Status:** code done, unit-tested against the real adapter with a fake Messages
client; not yet exercised against the live Anthropic API.

- New `anthropic` reasoning mode (ADR-0031), added because the owner holds $200
  of Anthropic API credits: `claude-sonnet-5-5`, falling back to
  `claude-haiku-5-5`, through TanStack AI's official Anthropic adapter
  (`@tanstack/ai-anthropic` 0.19.4, the newest compatible with `@tanstack/ai`
  0.64.1), called directly. Key stored encrypted, with a Test button in
  Settings; Home's Cloud side offers OpenAI, Anthropic and Gemini.
- Effort maps to `output_config.effort` (`low` live, `medium` Explain); thinking
  stays adaptive. The system prompt is sent with `cache_control` so the stable
  prefix can be cached, which has not been measured yet (ADR-0007).
- A redaction test proves `sk-ant-…` keys are stripped whole.

**Not done:** falling back from one cloud provider to another; handling a
`refusal` stop (the adapter reports it as a normal finish); measuring caching
and first-word latency on the live API.

## Typed Ask defaults to call context (2026-10-13)

**Status:** code done, renderer-tested; not yet checked in the live app.

- Seen live: a typed question answered "I can't see the conversation" while
  the Thread showed a live transcript. Cause: Enter and the primary button sent
  `mode: "general"`, which `source-policy.ts` maps to no transcript and no
  profile material (`ask-panel.tsx`).
- Enter and the primary button now send `mode: "context"`. General Ask stays
  as the secondary button, "Ask without call context" (`ask.generalMode`,
  replacing `ask.contextMode`; en/es in sync), and the shortcut hint reads
  "Enter: ask with call context".
- With no session the composer is disabled, so no typed Ask exists then; a
  context Ask without a capture cutoff skips the barrier in `ask-session.ts`,
  and `context-preparation.ts` returns immediately without a session or run.
- Trade-off: every typed question now waits for the cutoff barrier (bounded by
  `ASK_PREPARATION_LIMIT_MS`) while a session runs. Not measured.
- The 2026-09-10 roadmap spec carries a dated amendment. No ADR made this
  decision, so none was amended.

## Transcription reliability 1: observability and safe fixes (2026-10-13)

**Status:** code done, unit-tested; the live checklist in the spec is pending.

First PR of `docs/specs/2026-10-13-transcription-reliability.md` (§7 item 1).
Nothing a person sees changes, except fewer dead ends.

- New log records: `transcription.failed` (the raw reason, at `error`),
  `transcription.segmentFailed` (channel, sequence, the engine's error under
  `cause`), and `transcription.segmentScored` for every decoded segment, kept or
  dropped, with its mean token log-prob and no text — the measurement ADR-0023
  asks for before the -0.3 gate moves. `channel` joined the log allowlist.
- Engine-neutral wording: a child exit reads "The transcription engine stopped
  unexpectedly (exit code N)", and `transcription.ready` no longer logs a `vad`
  field this engine does not have.
- The readiness probe waits 250 ms between attempts instead of spinning, and a
  spawn `error` (`ENOENT`, `EACCES`) now rejects the start instead of crashing
  main as an uncaught exception.
- `captureEngine.stop()` reports `speakingChannels: []` to main, and `fail()`
  clears it, so the Thread line no longer keeps "speech in progress" after Pause.
- A stored pre-ADR-0025 session (`local-whisper`) reads through the new
  `readSessionSettings`, which normalises the retired mode, so its digest uses
  the session's own reasoning mode instead of the global one.
- Model download: a full-size `.partial` is hashed without a request; a `416`
  is hashed too and restarts from zero on a mismatch; an oversize `.partial` is
  deleted. `parakeetStagedBytes` now counts an in-progress `.partial`.

## Transcription reliability 2: no lost or duplicated words (2026-10-13)

**Status:** code done, unit-tested; the live checklist in the spec is pending.

§7 item 2 of `docs/specs/2026-10-13-transcription-reliability.md`.

- **VAD flush overlap fixed (D9).** A flush that consumed the whole open
  segment went idle but kept the pre-roll ring, so continuing speech took
  already-emitted frames as pre-roll. A test reproduced the audit's numbers
  first (next segment at frame 58 after a flush through frame 69: 240 ms twice).
  The channel now stays in `speech` with an empty segment from `cutoff + 1` and
  the emitted frames leave the ring. `isSpeaking()` is false for an open
  segment that holds only silence.
- **Pause keeps the last words (§4.7, first half).**
  `captureEngine.stop({ flush: true })` closes every open segment through its last frame, submits it,
  tears down at once and resolves after main's ack. Pause uses it; the engine
  keeps running while paused, so the segment is transcribed. Stop still
  discards it until the drain lands (item 7).

## Transcription reliability 3: one visible health state (2026-10-13)

**Status:** code done, unit-tested; the live checklist in the spec is pending.
Implements ADR-0035 (proposed in the spec PR, #102); `recovering` after an
engine crash is unreachable until the supervisor lands (item 4).

- New pure `overlay-core/transcription-health.ts`: `starting · live · degraded ·
recovering · down · paused · stopped`, a closed `HealthReason` set, the
  action each `down` reason offers, the 60 s `degraded` decay and the 3 s
  stale-capture rule.
- `TranscriptionService` derives it on every change and on a 1 s tick, logs
  each transition (`transcription.health`), counts lost audio (overflow,
  failed decode) and the last speech time, and broadcasts it inside
  `TranscriptionEngineState.health`. A missing model, a missing engine, a mode
  with no engine (`gemini-live`) and a crash each have their own reason.
- Capture reports carry `running` and per-channel health, and a running capture
  re-sends its report every second, so a silent capture owner reads as lost.
- Widget: never "Listening" unless health is `live`; new priority (`down` first)
  and labels ("Not transcribing", "Reconnecting…", "Missed some audio", "Mic
  disconnected"); the expanded card explains the reason and offers Download,
  Permissions or Settings. Retry waits for the supervisor's IPC.
- Thread status line reads health and its reason keys, never `detail`.
- `buildContextPreparation().prepare()` also returns the health snapshot; a
  session with no run is never reported as a complete transcript, and no flush
  is requested when no input is live.

## Transcription reliability 4: supervised engine (2026-10-13)

**Status:** code done, unit-tested; the live checklist in the spec (engine kill,
crash loop, wedge, orphan) is pending. Implements ADR-0036 (proposed in #102).

- The sherpa child is now a replaceable generation inside the session's run. A
  crash after readiness, three failed decodes in a row, or two timed-out decodes
  in a row restart it with 1 s / 5 s / 15 s backoff, keeping the run id, the
  queue, the settle barrier's waiters and the capture binding. The in-flight
  segment is retried once, then dropped. More than 3 restarts in 5 minutes →
  `down` / `crash-loop`.
- Every decode has a deadline: 4 s + half the audio, capped at 10 s.
- `fail()` is terminal only for this generation: the run id stays the session's,
  so the widget's new Retry (`transcription:retry`) revives it in place, and a
  model download that finishes revives a `model-missing` session on its own.
- Orphans: `<userData>/runtimes/sherpa-onnx.json` records the child's pid,
  executable and start time and its owner's. The next run kills a leftover
  child only when all of them match and the owner is gone
  (`transcription.orphanReaped`); anything else is logged and left alone.
- Logs: `transcription.restarted`, `transcription.retry`, the generation on
  `transcription.ready`, and `decode-timeout` as a `segmentFailed` cause.

## Transcription reliability 5: input liveness (2026-10-13)

**Status:** code done, unit-tested with fake tracks, contexts and devices; the
live checklist (USB unplug, AirPods, display unplug, sleep/wake) is pending.

- Capture listens to each track's `ended` / `mute` / `unmute`, to
  `devicechange`, to the `AudioContext`'s `statechange`, and runs a 1 s
  frame-arrival watchdog (2 s without a frame = stalled). A lost input's open
  segment is flushed and submitted, the channel reports `lost`, and it is
  re-acquired with backoff (0.5 s, 2 s, 5 s, then every 10 s). A stalled context
  is asked to resume and the run is rebuilt if it has not within 2 s.
- **Capture stays on the microphone the session started with** (owner decision):
  re-acquisition asks for that device id exactly, never the current default; a
  device that leaves the OS list reads `lost` ("Mic disconnected") until it
  returns. A lost system-audio display falls back to the primary display.
- Exact-zero microphone frames for 10 s, or a track muted for 2 s, read `silent`.
- Sleep and wake: main forwards `powerMonitor` `suspend` (flush) and `resume`
  (one second later: rebuild) as `transcription:power-event`.
- Capture reports carry `lastFrameAt` per channel (where a gap will begin).
- **Bug fixed on the way:** a Resume started the rigs' sequences at 0 again for
  the same engine run, and main refuses a seen sequence as a duplicate, so
  speech after Pause → Resume was silently dropped until the count passed the
  old one. Sequences now continue within an engine run, and Resume keeps the
  pinned microphone.

## Transcription reliability 6: source picker in the session toolbar (2026-10-13)

**Status:** code done, unit-tested; not yet tried live with real devices.

New item from the owner's answers to the transcription reliability spec: switch
the microphone and the call-audio display during a session.

- The expanded widget shows a **Microphone** row and turns its **Display** row
  into a picker while capture is running. Choosing a microphone calls
  `captureEngine.switchMic(deviceId)`: the new device is opened first (a device
  that will not open leaves the current one untouched and says so), the open
  segment is flushed and kept, sequences continue, and capture then stays on the
  chosen device — a later re-acquisition asks for it, not the default. A pinned
  device that left the OS list stays listed as "disconnected".
- `captureEngine.switchDisplay(displayId)` does the same for system audio, and
  a rebuild or re-acquisition keeps the chosen display.
- A choice made while capture is paused applies when it resumes.

## Transcription reliability 7: lost audio is a transcript gap (2026-10-13)

**Status:** code done, unit-tested; the live checklist is pending. Implements
ADR-0037 (proposed in #102); the owner chose durable events.

- New durable `gap` event (`t`, `channel`, `durationMs`, `reason`): queue
  overflow, a failed or timed-out decode, a segment dropped after a second
  crash, audio swept or refused while the engine is down, an input that died
  and frames that stopped (reported by capture: from the last frame before the
  hole to the first one after). Adjacent gaps on a channel within 2 s are one
  event; pending gaps are written when the run stops. Filter drops are not gaps.
- The event log validates it. A reader now skips a well-formed event of an
  unknown kind instead of failing the whole log, so a later kind will not make
  this version call a session corrupt. Builds from before this PR still fail on
  a log that contains a `gap`.
- Thread: one muted row, "12 s of their audio not transcribed (transcription
  was down)", and speech never merges across it. Transcript markdown: one line.
  The model's bounded transcript and the digest: `[gap: 12 s of them not
transcribed]` in turn order. How Ask/Explain/Recap phrase it is the
  answer-stream spec's call.
- Live/stored equivalence covers the new kind. Log: `transcription.gap`.

## Transcription reliability 8: Stop keeps the last words; `gemini-live` gated (2026-10-13)

**Status:** code done, unit-tested; the live checklist (Stop mid-sentence,
`gemini-live` in Settings) is pending.

- **Stop drains (owner decision on D10).** The widget's Stop flushes capture and
  waits for the submissions to be acknowledged before the close IPC; main's
  close then calls `transcriptionService.drain(3_000)` before `stop()`. What is
  still queued or in flight after 3 s becomes a `session-closed` gap. The widget
  reads "Saving the last words…" meanwhile, and the Stop warning now says Stop
  waits up to 3 seconds. The quit path does not drain.
- **`gemini-live` (owner decision).** Disabled in Settings, as it already was on
  Home; Settings' transcription labels now name Parakeet instead of Whisper.
  Home refuses to start a draft that inherited it, with the reason, and
  `session:start` refuses it in main too, so no session starts on a mode
  nothing implements. A stored value that reaches the engine anyway still reads
  `down` / "not built yet".

## Transcription reliability 9: echo ordering and turn boundaries (2026-10-13)

**Status:** code done, unit-tested; speakers-versus-headphones Dice scores are
still a live-test item, and 0.85 did not move.

- Echo detection compares a mic turn with a system turn that starts up to 1.5 s
  _later_: the channels' onsets differ by pre-roll and room noise.
- The pump transcribes a queued system segment that started before the head mic
  segment closed first, so the system copy of a sentence is known before its
  mic echo is judged. Speech can land slightly out of audio order across
  channels, which every reader already sorts away.
- `mergeTurns` (the model's bounded transcript and Recap) ends a turn at
  `t + durationMs` instead of the last event's start, and a same-speaker event
  more than 30 s after the turn ends starts a new turn.

## Transcription reliability 10: confidence-gate measurement harness (2026-10-13)

**Status:** harness built and self-tested on a 3-clip MLS Spanish sample and the
noise clips (not committed; not a measurement). The -0.3 gate has **not** been
measured on Spanish yet and has not moved.

- `tools/stt-bench/prepare-hf.ts` prepares MLS Spanish (`mls-es`) and Common
  Voice 17 Spanish (`common-voice-es`, gated, needs `HF_TOKEN`) through the
  Hugging Face datasets-server `/rows` API, recording the dataset revision the
  audio came from in `manifest.json`. FLEURS `es_419` keeps its pinned archive.
- `tools/stt-bench/gate-report.ts` reports, with the app's own
  `meanTokenLogProb`, `filterHallucination` and `wordErrorRate`: false drops on
  real speech, the score percentiles and their margin above -0.3, WER of kept
  versus dropped segments, a threshold sweep, and a noise arm.
- The recipe ("Is the confidence gate dropping real Spanish speech?") is in
  `tools/stt-bench/README.md`. Any threshold change goes through an ADR-0023
  amendment that cites a run.

## Thinking models, PR 1: Gemini chain, override rule, effort `high` (2026-10-13)

**Status:** code done, unit-tested; live measurement pending (spec §7). Spec:
`docs/specs/2026-10-13-thinking-models-and-timing.md` on the specs branch
(PR #102); ADR-0039 is on that branch too, not yet on `main`.

- Gemini default is `gemini-3.8-flash` again and the chain is
  `gemini-3.8-flash` → `gemini-3.5-flash-lite`. `gemini-3.5-flash` had become an
  alias of `gemini-3.6-flash`, which the old chain also listed, so one backend
  was tried twice.
- A profile's Gemini override must be a `gemini-*` id (same prefix rule as
  OpenAI and Anthropic), and `thinkingLevel` is no longer sent to `gemini-1.*`
  or `gemini-2.*`, which reject it. Flash-Lite gets nothing at `low` and the
  level itself at `medium`/`high`.
- OpenAI default moves to `gpt-6.1-sol` (owner answer, 2026-10-13); fallback
  stays `gpt-6-luna`.
- `ProviderRequest.reasoningEffort` accepts `high`, mapped one to one by the
  Gemini, OpenAI and Anthropic providers. Nothing sends it yet: Explain keeps
  `medium` until the timing PR, because `high` under today's 20 s per-model
  budget would be cut off before it speaks.

**Not done:** the timing PR; live Test of `gpt-6.1-sol` and `gemini-3.8-flash`.

## Thinking models, PR 2: thought signatures and the thinking guards (2026-10-13)

**Status:** code done, unit-tested against the real `chat()` engine with a fake
Gemini client; not yet exercised against the live API. Spec:
`docs/specs/2026-10-13-thinking-models-and-timing.md` (specs branch, PR #102).

- The Gemini adapter keeps the `thoughtSignature` of each streamed function call
  and puts it back on the call it replays in the follow-up request. Gemini 3
  rejects a call without it, so a tool-calling Gemini Ask (`searchProfileNotes`)
  most likely failed on its second request with a 400 that no fallback model
  would have cured. Calls Gemini gave no id now get ids that are unique across
  the run's turns, so two sequential tool calls cannot share a signature.
- Any `thought: true` part is skipped before the text branch, so turning on
  thought summaries later cannot leak thinking into an answer.
- A test feeds the real Anthropic adapter a thinking block and asserts the answer
  holds only the text block.
- The local provider drops a leading `<think>…</think>` block and reports an
  unterminated one as an error. Unreachable with today's Qwen3.5 tiers, which run
  with `--reasoning off`.

**Not done:** live confirmation that the 400 is gone (the spec's live plan,
"Thought signature fix": a tool-calling Gemini Ask ends in `ask.finished`).

## Thinking models, PR 3: usage means billed totals (2026-10-13)

**Status:** code done, unit-tested (Anthropic against the real adapter with a fake
Messages client and, for the production factory, a fake `fetch` under the real
SDK client); live measurement pending. Spec:
`docs/specs/2026-10-13-thinking-models-and-timing.md` (specs branch, PR #102);
ADR-0041 is on that branch, not yet on `main`.

- `ProviderUsage` now states its meaning: `inputTokens` includes cached and
  cache-written tokens, `outputTokens` includes reasoning. New optional fields
  `cacheWriteTokens`, `reasoningTokens`, `turns`.
- Gemini: thinking tokens (`thoughtsTokenCount`) are added to the output count
  and reported as `reasoningTokens`; they were dropped before.
- OpenAI: reasoning tokens are mapped. `cacheWriteTokens` stays absent, because
  the adapter drops `cache_write_tokens` (logged as `null`, never `0`).
- Anthropic: a thin wrapper around the SDK client fills the input and cache
  counts a short `message_delta` leaves out from `message_start`
  (`anthropic-usage.ts`), and `inputTokens` adds cache reads and writes back.
- A tool-calling run sums every turn instead of keeping the last one; a field
  is absent unless some turn reported it. `ask.finished`, `explain.finished`
  and `recap.chunk_finished` log `cacheWriteTokens`, `reasoningTokens` and
  `turns`, each `null` when absent.

**Not done:** whether Sonnet 5.5 sends the short or the full `message_delta`
(only a live call shows it); the `partial: true` log marker the spec sketches
(`turns` counts reporting turns only); ADR-0007 and
`prompt-caching-verification.test.ts` still carry their Gemini-only thresholds.

## Thinking models, PR 5: key tests need visible text and cover the chain (2026-10-13)

**Status:** code done, unit-tested with fake clients and adapters; not run
against live keys. Spec: `docs/specs/2026-10-13-thinking-models-and-timing.md`
(specs branch, PR #102).

- Settings "Test" passes only if visible answer text comes back. Before, a
  Gemini reply cut off by `maxOutputTokens: 256` (thinking counts toward it) and
  an Anthropic `max_tokens: 32` stop both counted as success. The ceilings are
  now 1024, and a cut-off with no text fails with "the model ran out of room
  before answering".
- Every model of the provider's chain is tested in parallel (15 s each): the
  default must answer, a failing fallback shows as a warning under the result
  ("X is busy right now. It is only used when the main model fails") and does
  not fail the key. The verification result lists the models tried.
- New `verify-openai-key.test.ts` (the OpenAI test had none).

**Not done:** a live Test of each provider; the warning wording is the spec's
suggestion, not yet seen in the UI by the owner.

## Thinking models, PR 6: spending caps and exhausted quota are not retried (2026-10-13)

**Status:** code done, unit-tested; the exact error text a real cap produces has
not been observed. Spec: `docs/specs/2026-10-13-thinking-models-and-timing.md`
(specs branch, PR #102), decision D10.

- Gemini: a `429` whose text names a spending cap or spend limit now classifies
  as `other`, so the fallback model is not tried, and the message says to raise
  the limit in Google AI Studio instead of "try again shortly".
- OpenAI: `insufficient_quota` (account out of credit) classifies as `other`,
  with a message pointing to billing. Ordinary per-model rate limits still move
  to the next model.
- The Gemini pattern is narrower than the spec's sketch: it does not match the
  bare word "billing", because Google's ordinary per-model quota 429 also says
  "check your plan and billing details".

**Not done:** confirming the real wording of a Gemini spending-cap error; a
misfire would show in the raw error that ADR-0027 already logs.

## Answer stream reliability, PR 1: abort reaches the network (2026-10-13)

**Status:** code done, unit-tested against fakes; not yet checked live (spec §6
items 2–4: Stop during thinking closes the Gemini connection within ~1 s).

First PR of `docs/specs/2026-10-13-answer-stream-reliability.md` (item D1).

- Gemini now receives the abort signal (`config.abortSignal`), stops between
  chunks once aborted, and ends an aborted call without a `RUN_ERROR` or an
  error record.
- `withDeadlines` and the model chain's per-model wait race the abort, so
  Cancel ends the run without waiting for the provider's next chunk or a
  deadline.
- Every way out of a chain attempt aborts it and closes its stream, and
  `runProviderStream` aborts the provider's signal whenever the run ends, so
  no abandoned request keeps streaming in the background.
- `runChat` yields no `done` after an abort (ADR-0034's terminal-after-abort
  rule); the caller synthesises `cancelled`.

**Known limit:** Google documents that a client-side abort may still be billed
(accepted by the owner).

## Answer stream reliability, PR 2: renderer run identity (2026-10-13)

**Status:** code done, unit-tested; not yet checked live (spec §6 item 7:
cancel before the first word, re-ask at once — the second answer holds only
its own text and the widget does not drop to idle).

Second PR of `docs/specs/2026-10-13-answer-stream-reliability.md` (item D8).

- `use-ask` tags every `ask()` with a local run token. A run whose id arrives
  after a newer `ask()` started is cancelled in main and never becomes the
  active run; a Cancel clicked before the id arrived is remembered for that
  run only, so a quick re-ask no longer clears it.
- `use-ask` drops every event for an `askId` after its first terminal.
- A rejected `ask:ask` shows `ask.requestFailed`, not the raw error text.
- The widget's status follows one `askId` at a time; a late terminal from an
  earlier run no longer resets the run being answered.

## Answer stream reliability, PR 3: main terminal discipline (2026-10-13)

**Status:** code done, unit-tested; not yet checked live (spec §6 items 1 and
6: a normal Ask persists and reloads with the same text; closing the session
mid-answer leaves the row in that session's `events.jsonl` only).

Third PR of `docs/specs/2026-10-13-answer-stream-reliability.md` (items D5 and
D6, without D7). Implements ADR-0033, except that interrupted rows arrive with
PR 5.

- `runAsk` writes the evidence and the completed row before it yields `done`;
  a cancel after the provider finished no longer discards the answer. A failed
  write ends the run with one `error` ("This answer could not be saved."),
  never a `done` first, and no outcome row.
- `runAndBroadcast` latches the first terminal per `askId` (later ones are
  logged as `ask.extra_terminal`), writes at most one row per `askId`, and
  broadcasts through a send that skips destroyed windows and never throws —
  including the `thread:event-appended` send after a successful append.
- Each Ask writes through the log of the session that was current when it
  started (`SessionManager.bindCurrentSession`); a write after that session
  ended fails instead of landing elsewhere.
- `abortAll()` resolves once in-flight Asks have written their rows, capped
  at 1 s; session close awaits it before stopping transcription.

## Answer stream reliability, PR 4: the provider stream's terminal contract (2026-10-13)

**Status:** code done, unit-tested against fakes and the real adapters with
faked clients; not yet checked live (spec §6 items 5, 8 and 12: a forced
fallback records the answering model and logs `traceId`; a tool-using answer
reads as two paragraphs; a likely-blocked prompt shows "declined" with no
second attempt). OpenAI's `incomplete`/`max_output_tokens` mapping was read
in `@tanstack/openai-base@0.12.3` and is covered by a scripted test, not by
the live API.

Fourth PR of `docs/specs/2026-10-13-answer-stream-reliability.md` (items D2,
D3, D4, D12). With PR 1, implements ADR-0034.

- `done` carries `model`, the model whose attempt answered; `error` carries it
  when an attempt was running. The evidence snapshot, the `ask` event (new
  optional `modelId`), the explanation and the recap record it instead of the
  requested model.
- A completion with no text and no tool call is an `error`: `empty` (moves to
  the next model of the same provider) or `blocked` (Gemini safety/recitation
  finishes and prompt blocks, OpenAI content filter; not retried). A
  truncation with text is a `done` with `finishReason: "length"` for every
  provider (Anthropic `max_tokens` is no longer shown as an outage), recorded
  on the `ask` event and shown with a "Cut off at the model's length limit."
  note. `runAsk` refuses to persist an empty `done` as a last line.
- Tool turns are separated by a paragraph break, sent as a delta too.
- `ProviderRequest.traceId` (the `askId`/`explanationId`/`recapId`) is on
  `provider.fallback`, on `provider.answered_by` (now logged on every
  terminal after a fallback, with `outcome`) and on the adapters' raw error
  records; `traceId` and `outcome` join the redaction vocabulary.

**Known limit:** an Anthropic refusal with no text is classified `empty`
(retried once on Haiku), since the adapter reports it as a normal finish.

## Answer stream reliability, PR 5: interrupted answers are kept (2026-10-13)

**Status:** code done, unit-tested; not yet checked live (spec §6 items 3, 6
and 11: Stop mid-answer keeps the text labelled "Answer stopped." across a
reload with no Explain; a session closed mid-answer leaves the interrupted
row in that session).

Fifth PR of `docs/specs/2026-10-13-answer-stream-reliability.md` (item D7).
Implements ADR-0032, and with PR 3 completes ADR-0033.

- When a run ends without the provider's `done` after text was shown (Stop,
  session close, the overall deadline, or a provider error), `runAsk` writes
  an `ask` row with exactly the text it yielded and
  `outcome: { kind: "interrupted", phase: "answer", cause }`, no evidence and
  no sources, before the terminal. `ask.ipc.ts` then writes no outcome row.
- The thread renders it like an answer plus a cause line, with no Explain,
  no source badges and no answer navigation; `runExplain` refuses any parent
  with an outcome. Transcript export writes `**A (interrupted)**`; the Answers
  tab lists it with an "Interrupted" label (and counts it in its badge).
- The streaming row shows **Stop**, wired to the existing cancel. The panel
  keeps a partly answered row on screen instead of dropping it and does not
  put the question back in the input; a full answer whose save failed stays
  on screen marked "This answer could not be saved."

## Answer stream reliability, PR 6: only friendly errors reach the UI (2026-10-13)

**Status:** code done, unit-tested; not yet checked live (spec §6 item 10:
stop the local server mid-answer, the row shows a friendly sentence, never
`local-provider: …`).

Sixth PR of `docs/specs/2026-10-13-answer-stream-reliability.md` (item D9;
applies ADR-0027 further and lifts its non-goal on `local-provider.ts`).

- The local provider and local reasoning log the raw cause
  (`local.chatStream`, `local.start`) and show one of five product sentences
  (`reasoning/local-errors.ts`): model not set up, text-only model, could not
  start, returned an error, connection lost.
- An unexpected exception in an Ask run is broadcast as a fixed sentence; the
  raw error was already logged.
- The OpenAI and Anthropic classifiers read structured fields only — the
  adapter's code or HTTP status, the status at the start of the SDK message,
  Anthropic's error-body `type` — never a bare word or number in the prose. A
  `400`/`invalid_request_error` is always `other`, so it no longer moves the
  chain.
- Each provider exposes its closed set of friendly sentences, and a test
  drives raw failures through each provider and checks every shown message is
  in that set.

## Answer stream reliability, PR 7: the digest stream gets a signal and deadlines (2026-10-13)

**Status:** code done, unit-tested; not checked live (no checklist item; quit
the app during a digest and see the session stay `pending` for the next
launch).

Seventh PR of `docs/specs/2026-10-13-answer-stream-reliability.md` (item D10).

- `withDeadlines` moved to `@invisible-assistant/overlay-core/stream-deadlines`
  (pure, unchanged); `ask-deadlines.ts` re-exports it.
- The digest's provider call gets a run signal and the same deadline wrapper
  as an Ask. Its values are provisional and equal to Explain's (60 s first
  word, 120 s overall) until the thinking-models spec sets the digest's own.
  A timeout or an abort ends the attempt as a recorded failure (status stays
  `pending`, so the attempt cap and resume still apply), never a hang.
- `collectProviderResponse` takes an optional signal and throws
  `ProviderCancelledError` instead of "stream ended without a terminal" when
  it was aborted.
- `SessionManager` owns one controller per detached digest run and
  `abortDigests()` stops them; app quit calls it.

## Answer stream reliability, PR 8: render cost of a streamed answer (2026-10-13)

**Status:** code done, unit-tested; not yet checked live (spec §6 item 9: a
long answer streams smoothly and typing in the composer does not lag).

Eighth and last PR of `docs/specs/2026-10-13-answer-stream-reliability.md`
(item D11).

- Main coalesces consecutive text deltas and flushes every 50 ms, or at once
  before any other event; the first word still goes out immediately. A batch
  is the concatenation of its deltas, so `done.text` still equals what was
  shown.
- Deltas and tool events go to the panel window only; every window still gets
  a run's first event and its terminal, which is all the widget reads. With
  no panel window, everything goes to every window as before.
- Measured before memoising: a jsdom baseline test streams a 2,000-word answer
  in 100 batches into a 20-row thread. It took ~540 ms in total (~5 ms per
  update, well inside the 50 ms batch interval), and only the streaming row
  re-rendered, so `AnswerMarkdown` was not split into memoised blocks. The
  test keeps that baseline with a loose ceiling.

## Transcription reliability: code-review fixes (2026-10-13)

**Status:** code done, unit-tested; nothing here was run in the live app.
Fixes the confirmed findings of a review of the merged reliability stack
(#107 → #128). Spec: `docs/specs/2026-10-13-transcription-reliability.md`.

- **Gaps for inputs that never come back.** Stop, Pause and the end of a run
  now write a gap for every channel still lost, and for a replacement input
  that never delivered its first frame. Before, only a recovered input wrote one.
- **A failed rebuild keeps retrying.** After wake, a channel the rebuild cannot
  reach is marked lost and re-acquired with the usual backoff. If none comes
  back, capture stays running, so the mic row and picker stay usable. A first
  Start that reaches nothing still stays stopped, and Start is the retry.
- **Health is not `live` without frames.** Health is `starting` until capture
  has reported, and while a wanted channel is still being acquired (ADR-0035
  point 3). The widget no longer reads a `stopped` health as "Listening": it
  shows "Not listening" / "Sin escuchar", and a `paused` health shows Paused.
- **Never pinned to Chromium's `default` alias.** A track that reports
  `default` is resolved to the real input, by `groupId` first and then by
  label. If neither matches, nothing is pinned, and a
  `capture.micPinUnresolved` record is logged. The picker and the
  device-presence check now read the same list of real inputs.
- **Switching microphones clears the old failure.** A refused or failed
  microphone no longer reports `denied` once a working one is switched in.
- **Stall timestamps.** When frames resume on the same input after a stall,
  its clock is moved forward by the length of the hole. Speech after the stall
  is no longer stamped early by that length.
- **A decode that failed because the engine died is handed back.** It is
  retried once on the next engine process instead of being dropped as
  `decode-failed`. This also covers the socket error reaching main before the
  exit (500 ms grace).
- Minors: one shared list of implemented transcription modes (main, Home and
  Settings). `prepare-hf.ts` sends `HF_TOKEN` only to Hugging Face hosts and
  writes real clip durations. The echo filter's Dice score is logged
  (`transcription.echoScored`) for every microphone turn.
- ADR-0035/0036/0037 and the spec now say accepted and implemented, with the
  PR numbers.

**Not done / not verified:** whether Chromium really reports `default` as a
microphone's device id, and what the AirPods and sleep/wake cases do on real
hardware. The spec's §6 checklist is still entirely unrun.

## History can retry a stuck summary, one or all (2026-10-07)

**Branch:** `queue-83-digest-retry-for-pending-with-error-sess` (work-queue
ticket #83, from Linear NIW2-119).
**Status:** implemented; closes two "Not done" lines of the 2026-09-24 entry
and the two non-goals of ADR-0019 (noted there).

### What was wrong

ADR-0019 made the History badge honest about a `pending` digest carrying a
`lastError` ("Waiting to retry…"), but the only way back was gated to
`failed`/`refused`, so a session stuck below the cap had no button at all. And
the 12 sessions at `attempts: 3` each needed a separate "Generate summary".

### What was built

- **`digestAwaitsRetry` (`shared/types/session.ts`)** — one predicate, used
  by the renderer's count and main's bulk selection: `failed`, or `pending`
  with a recorded error. Never `refused`: a confidential profile refuses
  identically every time.
- **`SessionManager.generateDigest` respects the cap instead of bypassing
  it.** A `pending`-with-error digest below the cap is run as-is, spending
  one of the attempts D24 already allows it; a terminal digest, or a
  `pending` mark already at the cap (a crash mid-last-attempt), is reset to a
  fresh cycle first, because that click _is_ D24's "way back".
- **`SessionManager.redigestFailedSessions`** + `session:redigest-failed` —
  queues every session `digestAwaitsRetry` selects, answers instantly with the
  ids, and runs them **one after another** so a dozen stuck sessions never
  fire a dozen concurrent model calls. Each reset happens right before its
  own run, so a session still waiting keeps reading `failed`, and an app quit
  mid-way leaves the rest eligible for another click.
- **`runSessionDigest` drops the previous `lastError` from the attempt
  mark.** While an attempt runs, `pending` with no error is the state; the
  retry's own error replaces it if it fails. Without this a running retry
  still badged "Waiting to retry…".
- **History** — "Retry summary" in the detail card for a `pending`-with-error
  digest ("Generate summary" stays for terminal ones; nothing for a digest
  genuinely in flight), and "Retry all N failed summaries" above the list,
  shown only when N > 0, busy ("Retrying k of N…") until every queued id has
  reported back over `digest-finished`. The list also refreshes on
  `digest-started`, so a retry flips to "Summarizing…" the moment it begins.

### Verification

- `bun run verify` (root): exit 0 — 1213 tests at the original commit; after
  the 2026-10-13 merge with main, overlay-core 544 and desktop 1546 passing
  (2 skipped).
- New tests: the attempt mark clears the stale error and records its own
  (`digest.test.ts`); a pending-with-error retry keeps its attempt count while
  an at-cap pending mark is reset; the bulk run queues exactly the failed and
  pending-with-error sessions, sequentially, with max concurrency 1
  (`session-manager.test.ts`); the IPC answer lists the queued ids
  (`session.ipc.test.ts`); the History buttons appear for the right states,
  call the right seam, and the bulk one stays busy until both outcomes land
  (`history-page.test.tsx`).

### Merged with main (2026-10-13) and the cancellation rule

- Merged `origin/main` (answer-stream, thinking and transcription stacks).
  Conflicts were additive: `session-manager.ts` imports and
  `shared/types/index.ts` exports keep both `digestAwaitsRetry` and
  `readSessionSettings`; `digest.test.ts` keeps both sides' tests; this entry
  sits after main's sections.
- The manual retry and the bulk re-digest already run through
  `runDigestDetached`, so they share the automatic digest's `AbortSignal` and
  deadlines. `abortDigests()` (app quit) now also sets a quitting flag: the
  bulk loop stops before its next session and a queued run does not start.
- **Owner decision:** a cancelled attempt (app quit) does not consume a D24
  attempt. `runSessionDigest` restores the pre-attempt mark (status,
  attempts, lastError) when the provider call ends in `ProviderCancelledError`
  without a deadline; timeouts and other errors count as before. Tests in
  `digest.test.ts` (refund on cancel, no flip to `failed` on the last
  attempt, genuine failure still counted) and `session-manager.test.ts`
  (bulk runs get the abortable signal, quit stops the loop). Amendment in
  ADR-0019.
- **Audit fixes (same day):**
  - `generateDigest` and the bulk loop skip a session whose digest is in
    flight _before_ any reset (a running 3rd attempt, `{pending, 3}`, used to
    be reset to 0, granting extra attempts and a wrong refund). Tests: a
    second Retry and the bulk loop both leave the mark untouched.
  - `resumePendingDigests` settles an at-cap `pending` mark with nothing
    running as `failed` (`DIGEST_INTERRUPTED_MESSAGE`, keeping any existing
    error), so Retry and Retry-all cover it. Test in `session-manager.test.ts`.
  - History's bulk button cannot stay busy: finishes that arrive before the
    IPC reply are remembered and dropped from the queue, and main reports a
    queued id whose session vanished as `skipped`/`not-found`. (A session
    skipped because it is running retires when its own run reports back.)
    Renderer test for the finish-before-reply race.
  - `runSessionDigest` records a throwing `resolveProvider` as a failed
    attempt instead of leaving `pending` with no error. Test in
    `digest.test.ts`.

### Not done

- Not verified against a real model on this machine: the digest call itself
  is faked in every test, as it was in the 2026-09-24 entry.
- A `pending` mark at the cap with no error (crash mid-last-attempt) is
  handled in main but still badges "Summarizing…" with no button in History;
  no stored session is known to be in that state.

## One React and one Vite across the workspace (2026-10-07)

**Status:** done; `bun run verify` green.

Closes the duplicate-dependency bug the landing-site entries above flagged
twice ("A real bug found along the way", and the `tsc` note in "The
restructuring the merge required").

- `react` and `react-dom` now live in the root catalog (`19.2.3`). Every
  workspace package that declared them — `apps/desktop`, `apps/web-hono`,
  `packages/web-ui`, and the `peerDependencies` of `packages/i18n` and
  `packages/web-ui` — uses `catalog:`. The loose `^19` peer was what bun's
  isolated linker resolved to `19.2.4` for i18n's own `node_modules`; with the
  peer pinned, `bun pm ls --all` shows a single `react@19.2.3`.
- The `resolve.dedupe: ["react", "react-dom"]` + `test.server.deps.inline:
[/use-intl/]` workaround is gone from `apps/web-hono/vitest.config.ts`,
  `apps/desktop/vitest.config.ts` (renderer project) and
  `apps/desktop/electron.vite.config.ts`. The 57 renderer test files and the
  web-hono tests, which mount `<I18nProvider>`, pass without it, and the
  built renderer bundle carries one React. `packages/web-ui/vitest.config.ts`
  keeps its own `dedupe` — that one is about the package's bundled `dist/`
  copy and `@base-ui/react`, a different problem.
- Catalog `vite` moved `7.3.0` → `7.3.1`, the patch `vitest` already
  depended on, so the two no longer disagree. Catalog `@tailwindcss/vite`
  moved `4.1.8` → `4.1.18` (matching the `tailwindcss` catalog entry): `4.1.8`
  only accepted `vite ^5 || ^6`, so it pulled a nested `vite@6.4.1`.
- `apps/web-hono` has a `check-types` script (`tsc --noEmit`) and it passes,
  which the version split used to prevent (`vitest/config`'s `defineConfig`
  and `@vitejs/plugin-react` saw structurally different `Plugin` types).

### Not done

- `apps/documentation`'s Astro 5 (`astro@5.18.x`) hard-depends on
  `vite ^6.4.1`, so one nested `vite@6.4.1` remains under `astro/` in the
  lockfile. It is private to that app and does not reach any other module
  graph or type-check. Removing it means moving the docs site to Astro 6+ (and
  the matching Starlight), a separate migration.

## First-run setup wizard (2026-10-07, NIW2-81)

**Status:** code done, unit-tested; not yet clicked through in the running app.
First profile step and RAM-based local tier recommendation not built.

- The 4-step permission onboarding is replaced by a guided setup:
  Welcome → Permissions → Audio → Transcript → Answers → Done
  (`features/onboarding/setup-wizard.tsx`). Reopened from Settings › General
  ("Run setup again"), prefilled with the saved defaults; there the escape
  hatch is Cancel, which writes nothing.
- Transcript is one row (ADR-0025): on this Mac, Parakeet, with the same
  in-app download panel Settings uses. The download runs in main, so it keeps
  going after the wizard moves on or closes.
- Preferences are a draft until "Save as my default", which sends one
  `settings:update` with the defaults and `setupVersion`. Readiness on the
  review step is read live (`transcription.engines()`,
  `llmModels.available()`, `credentials.geminiHasKey()`), never inferred from
  a saved preference.
- New `AppSettings.setupVersion` (`0` = never saved). A settings file from
  before this reads as `0`, so an existing user who only finished the old
  permission onboarding is not treated as set up; Settings says "Not
  finished". `hasCompletedOnboarding` still only decides whether the wizard
  opens by itself (Skip sets it, not `setupVersion`).

## Setup wizard redesign: Claude Design "Turn 3 · First run" (2026-10-13, NIW2-81)

**Status:** code done, unit-tested (`bun run verify` green); not yet clicked
through in the running app. Builds on the wizard above (PR #95).

- Seven steps: Welcome, Permissions, Audio, Transcript, Answers, First profile
  (optional), Done. The design's Privacy step is dropped by owner decision:
  capture protection is always on and audio is never stored.
- Left rail with numbered marks, a check for finished steps, "optional" on
  First profile; finished steps are clickable, and on a re-run every step is.
  Kicker and rail note differ for first run ("Set up Yui") and re-run
  ("Setup again"). Footer: Back, Skip (profile, first run) or "Keep as is"
  (re-run), Cancel (re-run), "Set up later" (first run).
- Permissions: Microphone and Screen & system audio recording, both required,
  Continue blocked until both are granted (a re-run's "Keep as is" passes).
  Accessibility is not asked for: shortcuts are Electron `globalShortcut`s and
  `PermissionKind` has no such entry.
- Audio: a real microphone select (`listAudioInputs`, never the
  `default`/`communications` aliases) with a live level meter
  (`features/capture/use-mic-level.ts`), and a THEM row. New setting
  `microphoneDeviceId` (`string | null`, validated in `sanitize` and
  `validateSettingsPatch`, aliases rejected). `useCapture().start` passes it as
  the call's initial pinned device only when that device is plugged in
  (`usableSavedMicrophone`); otherwise it takes the system default, as before.
  The listen-to select (both / microphone / system) stays below the card.
- Transcript: one card, badge "Always on this Mac", Parakeet (ADR-0025), shared
  download panel, "Downloads in the background. You can keep going."
- Answers: "This Mac" / "Cloud" cards. This Mac: local model select with size
  and memory tier note and the shared download panel. Cloud: provider/model
  select (Claude Sonnet 5.5, GPT-6.1 Sol, Gemini 3.8 Flash; the ids come from
  `reasoning-selection.ts`), and the existing `ApiKeyRow` for that provider
  right there. Copy says the key is "encrypted on this Mac" (safeStorage). The
  key is stored when Save is pressed, not at the final save (it is a
  credential with its own button); every other choice stays a draft.
- First profile: name plus "What Yui should know" (the profile's instructions).
  The profile is created at the final save through `profiles.create`, after the
  settings write; if creation fails the wizard stays open and says settings
  were saved.
- Done: Yui mascot, "Yui is ready.", summary rows (Permissions, Audio,
  Transcript, Answers, First profile) with Edit links to each step; readiness is
  still read live. "Go to Home" saves and closes.
- `SetupDefaults` now also carries `localReasoningModelId` and
  `microphoneDeviceId`, written in the same single `settings:update`.
- Not built: the design's "Play test sound" and the RAM-based tier
  recommendation.

## Home and Profiles states from the design (2026-10-13)

**Status:** done; `bun run verify` green. Not run in Electron.

Implements Claude Design "Turn 3" screens 3f-3i, nothing from the larger Turn 2
redesign (History threads, Settings, Shortcuts).

- **3f Home, no profiles:** "Start your first call." with the design's
  sub-line, a Quick call panel and "Create your first profile", which opens
  Profiles with its create form already showing.
- **3g Home, one to three profiles:** "Who are you meeting?" over profile
  cards, a Quick call card, and a "New profile" card that spans the columns
  the others leave (a 4-column grid, as in the design).
- **3h Home, more than three profiles:** a searchable list headed
  `N profiles · recent first`, Quick call row first (hidden while searching,
  as in the design), selected row highlighted, a "no match" state. Search
  matches the profile name and, for confidential profiles, the word
  "confidential" - the only "kind" the data has.
- **3i Profiles, empty:** Yui, "No profiles yet", a Create profile action
  (reveals the existing name form, focused) and "Start a quick call instead"
  back to Home.
- The old Profile `<select>` row on Home is gone; the picker is the selector.
  Start reads "Start quick call" when the quick call is selected.

Decisions worth knowing:

- **Quick call runs on a reserved profile.** Every session, ask and recap path
  in main is keyed by a profile folder, so a profile-less session would touch
  all of them. Instead Home creates an empty profile named "Quick call"
  (`QUICK_CALL_SLUG`, `quick-call`) on first use and starts on it.
  `useProfiles` hides that slug from every list and count; History shows the
  sessions under the raw slug. A user profile that happens to be named
  "Quick call" would collide with and be hidden by it.
- **Recency comes from session history** (latest `startedAt` per profile);
  profiles never used follow in name order. There is no on-disk "last used".
- **Not built:** the design's "Yui will bring to this call" panel, with
  carried/open items and the line "First call with this profile. Open items
  will show up here next time." Home has no carried-items area and there is no
  data model for open items, so that line was skipped rather than inventing
  one. Cards also have no "kind" chip or thread line (Turn 2 concepts).

### Not done

- Nothing here was seen in a running app; the layout is checked only by
  renderer tests and the CSS variables it reuses.
- The default selection is still the first profile by name, not the most
  recent one.

## Screenshots follow the display picked in the widget (2026-10-14)

**Status:** unit-tested; checked live by the owner after merge.

The widget's display picker (#124) moved only the renderer's system-audio
source. Capture and Analyze screen run in main and kept reading
`settings.captureDisplayId`, so a screenshot came from the settings display
while the widget showed another. Main now holds the session's pick
(`capture/session-display.ts`, set over `capture:set-session-display`, cleared
when a session starts and closes); screenshots and the Windows display-media
handler use it before the settings default. Settings is not changed by a
mid-session pick.

## Profile notes save under any name listNotes shows (2026-10-14)

**Status:** unit-tested; to be checked live by the owner.

Saving or deleting a note failed with "profiles: expected a valid note
filename". `listNotes` showed every `*.md` in `context/`, but
`isValidNoteFilename` only accepted lowercase `[a-z0-9._-]`, so a note such as
`CV.md` or `My Notes.md` was listed yet could never be written, and Add note
accepted the same names and rejected them in main with a thrown error the
renderer did not catch.

The validator (`overlay-core/src/profile.ts`) now accepts any single path
segment ending in `.md` (uppercase, spaces, unicode, up to 121 chars before the
extension). Traversal protection is unchanged in kind: no `/`, `\`, `:`, other
Windows-reserved characters or control characters, and no leading dot, so
`.`/`..`/hidden names stay rejected. `listNotes` now lists only names the
validator accepts, so the list and the editor cannot disagree again. Add note
and Delete note catch a rejected call and show the existing inline error.

- A hidden `.something.md` file in `context/` is no longer listed.

## The widget becomes a rail on a display edge (2026-10-14)

**Status:** unit-tested (placement, snapping, per-display memory, panel follow
and moved logic, renderer, IPC); **not seen in a running app.** The first live
run is the owner's.

The widget window is now a rail from the Yui rail design: flush to the left or
right edge of a display, 70px below the work-area top, 60px wide (Slim) or
280px (expanded), as tall as its measured content (both states, capped to the
work area). Slim and expanded are an explicit button, never hover. The old
"collapsed"/"expanded" names stay in `WidgetState`; collapsed is Slim.

What shipped:

- **Main** places both session windows (`windows/rail-controller.ts`; the
  decisions are pure and tested in `rail-placement.ts` and `dockPanelBounds`).
  A drag of the grip is snapped to the nearest edge of the display it was
  dropped on, keeping its y; `{ side, y }` is remembered per display
  (`rail-placement.json`) along with the display the rail lives on. Changing
  the screenshot display never touches it. Unplugging its display moves it to
  the primary display at that display's remembered placement, and plugging the
  display back in returns it. The `moveWidget*` shortcuts now switch edge
  (left/right) or move by 10% of the work area (up/down); `gatherWindows`
  brings the rail to the cursor's display.
- **Panel** docks beside the rail (580x620 by default, 12px gap, top aligned,
  never covering it, narrowed on small screens). It follows the rail's edge, y
  and width changes until the person moves it by hand; that is persisted as
  `moved`, rail changes then leave it alone, and hide/show keeps it where it
  was left. The header then shows "Return beside rail". Display removal still
  rescues a stranded hand-placed panel.
- **Rail renderer:** slim stack and expanded rail as in the design, including
  the protection-off block, chips, notices, audio bar rows, always-present
  microphone row, screenshot selector, Checklist row, Ask and the bottom row.
  Ask runs the `askAboutTheCall` path (`ask:run-about-the-call`), shows the
  panel, and displays the configured accelerator. The Checklist row and slim
  button show the panel on its Checklist tab (`panel:show-tab`) and light up
  while it is on that tab (`panel:report-tab` / `panel:tab-changed`). The count
  comes through one hook, `use-rail-checklist.ts`, which reads the profile's
  checklist for now.
- **Capture protection off:** a red VISIBLE block on the rail, a red strip on
  the panel and a red edge on both windows.
- **Panel header:** icons on every tab (Ask Yui now uses the sparkles icon, not
  the mascot), count chips, Return beside rail, hide.

### Not proven, to check live

- **Fullscreen over Spaces.** Nothing here changes how the windows float over
  full-screen apps, but the rail is now placed by main with `setBounds` rather
  than by the person's drag; check it on a full-screen call on macOS.
- **Snap timing on macOS.** There `moved` is an alias of `move`, so a drag is
  taken to be over 300ms after the last `move`. Holding the grip perfectly
  still for that long mid-drag may snap early. Windows uses the real `moved`
  event. Linux is untested.
- **Rounded corners.** The CSS rounds only the inner side, but the OS material
  window may still round or square the edge-side corners by itself.
- **Hand-placed panel detection** compares the position with the one main last
  asked for, with a 200ms grace period; a platform that reports a late
  intermediate position could be read as a hand move.
- Not built: dragging the panel across displays does not remember a per-display
  panel position (the panel has one stored position).

## Session checklist (2026-10-14)

**Status:** unit-tested; not yet seen in a running app.

The panel's Checklist tab is a real view now, replacing the "coming soon" body.
Items are the session profile's checklist lines plus reminders added during
the call. Ticking and adding belong to the session and never touch the profile.

- Main owns the state: `main/checklist/session-checklist-store.ts` keeps
  `<sessionDir>/checklist.json` (atomic write, sanitized on read, re-seeded
  from the profile if the file is unreadable). Seeded on first read. IPC
  `checklist:get` / `toggle` / `add` and a `checklist:changed` broadcast to
  every window (`main/ipc/checklist.ipc.ts`).
- Renderer: `useSessionChecklist(sessionId)` in `features/checklist/` is the
  one source for the tab badge, the view and (in the rail branch) the widget.
  `useProfileSummary` no longer carries a `checklist` count; nothing else read it.
- On the Checklist tab the composer is hidden, not unmounted, so a draft or an
  in-flight ask survives a glance at the checklist; an "Add a reminder" input
  takes its place.

Not done: nothing is shown for a closed session in History; no way to edit or
delete a reminder; no live check yet.

## Rail: End confirmation, Session ended card, capture flash (2026-10-14)

**Status:** unit-tested; not yet seen in a running app.

- **End asks first.** The rail's End button opens an inline "End this session?"
  block (Keep going / End session) instead of closing. Focus lands on Keep
  going, Esc cancels, the rail grows to fit (`useContentHeight`). The slim rail
  has no End button, so only the expanded rail changed. No global end-session
  shortcut exists, so none was touched.
- **Session ended card.** When the session goes away (whoever closed it) the
  rail shows Yui, "Session ended", the frozen elapsed time and a saved line for
  `SESSION_ENDED_CARD_MS` (3 s). Main's router now takes `widgetLingerMs` and
  hides the widget that long after the close (panel and base app switch at
  once); a session started inside the delay cancels the hide. A slim rail
  comes up expanded for the card and returns to slim after it.
- **Copy is "summary", not "recap".** Closing a session runs the digest in the
  background, which the app calls a summary in History; it can still be
  refused (confidential profile) or fail. So the card says "Transcript saved to
  History. Yui adds a summary there when it is ready." and the confirm text
  promises only the transcript. "Recap" in the app is the separate on-demand
  Recap feature.
- **Capture flash.** New `thread:screenshot-captured` broadcast, sent by main
  after every successful screenshot (Capture button, analyze-screen shortcut,
  an Ask's attachment). The rail flashes a pink (#FF4FA8) inset edge for
  420 ms; under `prefers-reduced-motion` the same edge is held still instead.

Not proven, to check live: the card on a real session end (window stays up
3 s, then goes; a new session during it works), the flash colour over the
glass material, focus landing on Keep going in the non-activating rail window.

## Rail selector popovers (2026-10-14)

**Status:** unit-tested; not yet seen in a running app.

The expanded rail's microphone and screenshot-display `<select>`s are 48px
trigger rows that open a menu in a window of their own. The rail window is
280px wide and cannot draw outside itself, and a native `Menu.popup` is not
content-protected, so the menu is a small protected `BrowserWindow` beside the
rail.

- **Triggers** (`features/widget/rail-selectors.tsx`): buttons with
  `aria-haspopup="listbox"` and `aria-expanded`. Mic: violet tile, device name,
  a 4-bar live level (`features/capture/level-bars.tsx`), chevron. Display:
  pink tile, display name, a resolution-class chip ("5K", "4K", "1080p"; never
  inches, an app cannot read physical size), chevron. Open is the violet border
  and 3px glow. Same enablement as before: the mic row reads "Off" when capture
  is not using the mic, the display row is a plain label with fewer than two
  displays or no call audio.
- **Window:** `main/windows/rail-popover-controller.ts` owns it (Electron-free,
  fakes in the test); `rail-popover-window.ts` is the `BrowserWindow`. Created
  lazily on first open and reused for both menus. Same glass material, always
  on top and visible on all workspaces/fullscreen through the same
  `platformOverlayActions()`. It is protected like the others and takes the
  app-wide capture-visible override (it is in `protectedWindows`). Loaded by the
  same renderer entry with a new surface, `?surface=popover`.
- **Placement:** the rail sends the trigger row's rectangle (relative to its
  window) and the menu; main adds the rail window's origin and `popoverBounds`
  (`rail-placement.ts`) puts it 10px toward the screen interior, top on the
  trigger, clamped to the work area. Height is the content's: the popover
  reports it and main shows the window once the first height arrives (or after
  120ms).
- **Closing:** Esc, selection, a click outside (blur), the session ending, and
  the rail moving or resizing (collapse included). Esc and selection give focus
  back to the rail window and the renderer focuses the trigger; the others
  leave focus alone. The panel is never activated.
- **Toggle quirk:** pressing an open menu's own trigger blurs the popover first
  (it closes) and then clicks the trigger. A menu closed by a blur in the last
  250ms is not reopened by the same menu's trigger, so that click reads as
  "close".
- **Data flow:** the capture engine lives in the rail's renderer, so that
  renderer owns the mic list, level and selection and sends them (`open`, then
  `update` while open, the level quantised to 1/16). The popover only draws
  main's state and reports a choice; main relays it back to the rail, which does
  exactly what the old `<select>` did (`switchMic` / `switchDisplay`). Display
  facts (size, scale factor, internal, name, which display hosts the rail) come
  from `screen.getAllDisplays()` in main; `capture:list-displays` now also
  carries `name`, `scaleFactor` and `internal` for the trigger.
- **Mic menu:** radio rows with a meta line inferred from the label
  (`inferMicMeta`: Built-in, Bluetooth, Continuity, USB, else none), live level
  on the selected row, a greyed "Unavailable" row for a pinned device the OS no
  longer lists, the fixed CALL line and, on macOS, "Sound settings…"
  (`x-apple.systempreferences:com.apple.Sound-Settings.extension`, opened in
  main). **Display menu:** thumbnails at the real aspect ratio with a violet
  stripe on the rail's side, name, resolution class, "built-in", "Yui is here",
  a pink check on the selected one, and the "Yui stays on <display>" note.
  Choosing never moves the rail.
- Removed: `source-picker.tsx` (`MicPicker`, `DisplayPicker`) and
  `use-display-label.ts`, plus the unused `widget.sourceMic`, `sourceCall` and
  `sourceDisconnected` strings.

### Not proven, to check live

- **Focus.** `show()` on the popover and `focus()` on the rail were never run
  against a real macOS window server: that Esc and the arrows reach the
  popover, that Esc returns focus to the trigger, and that nothing activates
  the panel.
- **Fullscreen Spaces.** The popover floats like the rail, but `show()` (not
  `showInactive()`) on a window visible over a full-screen app may switch
  Space or activate the app.
- **Vibrancy.** The popover uses the rail's material; whether the OS rounds
  its corners to the 14px radius is the same open question as the rail's.
- **Height handshake.** The window is hidden while its renderer lays out
  (`backgroundThrottling: false` keeps it measuring); if the first report is
  late the 120ms fallback shows it at 260px and it then resizes.
- **First click.** `acceptFirstMouse` is on for the popover; the rail itself
  still follows the app's existing behaviour.

### Not done

- The mic's saved name: settings keep only the device id, so a missing saved
  microphone reads "Saved microphone".
- "Call window" detection on a display row (no signal for it).
- Renderer errors in the popover window are not forwarded to the log
  (`registerLogIpc` maps only the three permanent windows).

## Setup wizard in three stages (2026-10-15, NIW2-81)

**Status:** code done, unit-tested; not yet clicked through in the running app.
Implements §11 of `docs/specs/2026-10-15-meeting-threads-memory-ui-brief.md`
(the brief lives on the `wip/threads-onboarding-design` branch, not on
`main`). Replaces the seven-step wizard above.

- Three stages on the same rail: **Access** (How Yui answers), **Get ready**
  (Permissions and devices), **First conversation** (Optional
  personalisation). The rail opens with the Yui tile ("Hi, I’m Yui." / "Set
  up once", or "Setup again" on a replay); a passed stage shows a check only
  when it is really done (Access: answers connected; Get ready: both
  permissions granted and the transcription model on disk with its engine).
  Welcome, the separate Permissions/Audio/Transcript steps and the Done
  review are gone.
- **Access** is the old Answers step. A first run starts with neither card
  selected; Continue needs answers connected: Cloud with a stored key for the
  selected provider (read through the credentials API, re-read when the key
  row saves or removes one; `ApiKeyRow` gained an optional `onKeyChange`), or
  This Mac with a runnable catalog model (the download can wait). No
  "managed AI" option: that service does not exist.
- **Get ready** is one readiness list: Microphone (OS permission, then device
  select and live meter; "Heard you" only after the meter saw a level),
  Call audio ("Screen & System Audio Recording", Allow / Open System
  Settings, and the Listen-to select), Screen context (primary display name
  from `capture.listDisplays()`, read-only, no new setting), On-device
  transcription (status, the shared download panel, Technical details with
  checkpoint, engine and size from `TRANSCRIPTION_OPTIONS[0]`), Answers (live
  status of stage 1, Change goes back). Continue is no longer blocked by
  permissions or downloads; Home gates Start.
- **First conversation**: use-case chips, a name (the first **profile**; there
  is no thread entity), three example names per use case, an optional
  instructions field, and an "Illustrative" style card with four fixed
  templates (Developer, Client partner, Interview coach, General), each a pair
  of `MessageKey`s with EN and ES strings, that "Use this" copies into the
  instructions. Actions: Skip for now, Start with a quick
  call, Create profile. All three write the defaults and `setupVersion` in one
  `settings:update`; Create profile then calls `profiles.create`, and on
  failure the wizard stays open saying settings were saved.
- Leaving to Home: a one-shot renderer store (`features/onboarding/setup-handoff.ts`)
  tells `BaseApp` to show Home and Home to refresh its profile list and select
  the new profile (or the quick call). Without it Home kept the list it loaded
  before the wizard created the profile and selected the first existing one.
- Replay: every stage reachable, prefilled; "Keep as is" on Access or Get
  ready drops that stage's draft changes and moves on; Cancel writes nothing.
  `CURRENT_SETUP_VERSION` stays `1`, so existing users are not sent through it.
- Removed: `permissions-step.tsx`, `audio-step.tsx`, `transcript-step.tsx`,
  `profile-step.tsx`, `done-step.tsx` and their unused `onboarding.*` strings
  (EN and ES).

### Not proven, to check live

- The layout at the real window size, and the readiness list with all five
  rows plus a download panel open (it scrolls inside the dialog).
- "Heard you" against a real microphone: the meter is mocked in tests.
- The handoff to Home after a replay opened from Settings (switches to Home;
  unit-tested only from the first-run path).

### Not done

- Managed access, threads, shared assistant styles and the sample workspace
  from the brief: they need their own ADRs first (brief §11.9).
- A "Change" for the screen-context display inside the wizard: the brief's
  table offers one, the owner's instructions keep it read-only.

## Public site: focused Home and a Features page (2026-10-15)

Implements docs/specs/2026-10-15-yui-website-implementation-brief.md with the
copy from docs/specs/2026-10-15-yui-website-copy.md, in `apps/web-hono`
(ADR-0029). Visual reference: the Claude Design files "Yui Website" and
"Yui Features" (Niway design system, expressive dark layer).

- Home (`/`, `/en`, `/es`) is now: hero with one static illustrative scene,
  the four-scenario selector (`#use-cases`, WAI-ARIA tabs, interviews by
  default, only the selected panel mounted), three core capabilities, how it
  works, the processing/control band, and the closing CTA. The old ten
  sections, pricing and privacy claims are gone.
- Features (`/features`, `/en/features`, `/es/features`): six categories with
  24 capability cards and visible conditions, eight FAQ entries in native
  `<details>`, closing CTA back to Home's use cases.
- All six paths are prerendered; `otherLocalePath()` keeps the page (and the
  current `#section` on click), `landingHead(locale, page)` gives Features its
  own title, canonical and reciprocal alternates.
- `DOWNLOAD_URL` is now `null`: no verified public build exists, so every
  primary CTA reads "See how Yui works" and the closing section says a public
  download is not available yet. Setting the URL switches all CTAs at once.
- Styles live in `apps/web-hono/src/styles/landing.css` (`y-` classes, Niway
  values as `--y-*` properties); the old glow/reveal classes were removed.
- Copy softened against desktop evidence: C04 (Start lives in the app, pause
  and resume in the session widget), C18 ("showing the panel": the shortcut
  toggles it), C19 (answer navigation is shortcut-driven).

### Not proven, to check live

- Lab numbers only (Brave headless, 4x CPU, 150 ms RTT, 1.6 Mbps, local gzip
  server): Home LCP ≈ 0.63 s and CLS 0.0003, against ≈ 0.66 s and 0.0013
  before. No field data.
- Capture protection (FAQ Q7) stays conditional; no capture-tool matrix
  exists.

## Setup wizard follows Onboarding v2: copy, flow, quieter accent (2026-10-16)

**Status:** code done, unit-tested; not clicked through in the running app (no
visual run was possible from the worktree). Follows the Claude Design
walkthrough "Yui Onboarding v2" for copy and flow on top of the three-stage
wizard above, and tones the violet down so the mascot reads.

- Copy taken from the prototype: Access cards now read "Connect a provider key"
  (Gemini, OpenAI or Anthropic) and "Answers on this Mac" (local model), key
  card first; local answers say "Nothing to connect" and that the model
  downloads separately from transcription; the rail footnote is just
  "Everything here can be changed later in Settings."; denied microphone and
  call-audio rows say how to fix it; stage 3 gets the use-case note, the name
  placeholder "Name the meeting, e.g. Weekly with Ana", notes under the name,
  instructions and style card, and Back/Continue/Create profile carry arrows
  and a plus.
- Flow: the last stage now warns when a first call would be blocked (transcription,
  microphone, call audio or answers, in that order) with "Fix in Get ready" /
  "Fix in Access"; it never blocks the stage's own buttons (Home still gates Start).
- Colour: the dialog ground is `--background` (the popover token was violet-tinted);
  the rail mascot is the light Yui on a neutral tile (the pink tone on a pink tile
  made body and ground the same value); the current stage mark is an accent ring;
  selected cards and chips use a neutral selected surface; a disabled primary
  button is a neutral surface with muted text (this one is global, in
  `ui/button.module.css`, so it applies to every primary button in the app).
- Left out on purpose: "Let Yui handle AI setup" and plan activation, "Explore a
  sample workspace", every "Simulated" tag, the thread language (this is a
  profile), the scenario switcher and the landing screens after setup. The
  shipped wizard did not contain the managed option or simulation copy to begin
  with; PR #145 already left them out.

### Not proven, to check live

- How the quieter palette looks at the real window size and whether the light
  Yui is legible on the neutral tile.
- The stage-3 warning against a real incomplete setup (tested with a fake API only).
- The global disabled-primary look on other screens that use `Button variant="primary"`.

### Not done

- Managed access, threads and sample workspaces (still need their own ADRs, brief §11.9).
- A "Recommended" badge: it belonged to the managed option.

## Slim rail: Pause and End without expanding (2026-10-16)

### What was built

- The slim rail (60px) now carries Pause/Resume and End, between Ask and the
  panel toggle, with the expanded rail's colours (End red, Resume violet). The
  owner had to expand the rail to end a call; the earlier "no End on slim" rule
  is reversed on purpose.
- End on slim never ends at once: it expands the rail and opens the existing
  inline "End this session?" block (focus on Keep going). Keep going puts the
  rail back to slim; End session runs the end flow once, as before.
- Pause on slim pauses in place, without expanding.

### Not proven, to check live

- The slim stack's height on a short display with protection off (the red
  VISIBLE block adds height) — the rail must still fit.
- Expand-then-collapse after Keep going: the window resize is main's
  (`rail-controller.ts`); only the renderer side is tested.

### Not done

- Nothing else on the rail changes.

## Rail glass and End session at the foot (2026-10-16)

### What was built

- From the Claude Design glass pass: End session is its own full-width button
  at the foot of the expanded rail, under Ask and Capture, outlined red (never
  filled, so Ask stays the only violet fill). Pressing it shows "End this
  session?" in the same place. It left the controls row, which keeps the
  protection and click-through chips and Pause.
- Slim rail: End is the last control, an outlined red icon; it expands the
  rail and opens the confirmation at the foot, and Keep going returns to slim.
  Pause left the slim rail again (the design keeps it with the expanded rail).
- Glass: the shell tint `--ov-shell-alpha` goes 0.30 -> 0.50 for the rail and
  the panel, and the rail's menus get `--ov-shell-menu` at 0.58. The
  prototype's .58 -> .80 / .86 assumes no OS material; here the HUD material
  already darkens the backdrop, so the same intent lands lower.
- Copy: the control is named "End session" ("Terminar sesión"); the pending
  form is "End session ({count} processing)". The unused `widget.stop` string
  is gone.

### Not proven, to check live

- Readability of white text over a white slide at 0.50, and that a dark call
  does not turn the panel into a black slab. Tune `--ov-shell-alpha` only.
- The rail's height with the foot button on a short display.

### Not done

- The design's disclosure under the profile name (mic, display and Pause in
  one menu): the rail keeps its current selectors row.

## Rail: Yui carries the working state, and slim <-> expanded is a swap (2026-10-16)

### What was built

- The expanded rail's "N segments processing / Speech in progress" notice is
  gone. It appeared and vanished with every phrase, so the rail grew and
  shrank under the cursor (the owner's clicks landed on the wrong control and
  the panel closed). What ending would discard now shows only inside the
  "End this session?" confirmation, while work is pending.
- Yui is the status: `useHeldStatusKind` keeps a working state (transcribing,
  thinking, saving) on screen for at least 1.6s (`STATUS_HOLD_MS`) before
  going back to a calm one, so the face completes a bob instead of blinking.
  Failures, health changes and Pause are never held. The status dot and the
  slim glyph breathe while Yui works.
- Slim <-> expanded is a swap, not a grow (`RAIL_SWAP`, rail-controller.ts).
  On a free edge the rail slides out into the wall at its own size (130ms),
  changes size while out of sight (the panel re-docks then) and the new rail
  slides in from the wall, revealed edge first (190ms); nothing fades. With a
  display beyond that edge it would slide onto the neighbour, so there it
  fades out and in with a 24px slide instead. Only window position and
  opacity move. Instant on Linux and for the first seat; plain height changes
  stay instant.
- Flush edge: square on the docked side, rounded on the inner one. macOS's
  material fills the window rect and rounds all four corners or none, so the
  rail's window on macOS has no material (`overlayWindowMaterial`: transparent,
  `roundedCorners: false`) and the shell is a CSS tint, `--ov-shell-rail` at
  0.82 — the design's tint-only value, since there is no blur behind it now.
  The panel keeps its material. Two earlier tries are dropped: a 16px
  overhang past the edge (impossible next to another display, the owner's
  setup) and a fully square rail.
- The rail is laid out at its state's final width (60 / 280px, anchored to
  its docked edge), so the height it measures is right the moment the state
  flips.
- Tried and dropped, after live checks: animating the window frame
  (`setBounds(…, true)`) stuttered with the glass material however it was
  tuned — overshooting height, two moves cutting each other off, an empty
  veil, a content crossfade. Do not bring it back without a new reason.

### Not proven, to check live

- The swap's feel at the real speed; tune `RAIL_SWAP` only.
- The rail without blur next to the frosted panel: does the difference read
  as a defect? Tune `--ov-shell-rail` only.
- That the neighbour check finds an external display beside the laptop (the
  owner reports the rail never shows on the other display).
- Whether 1.6s feels right for the held status; tune `STATUS_HOLD_MS` only.

### Not done

- Nothing on Windows beyond the same swap (it has window opacity too).

## Overlay windows drop the OS glass: the "terminal" shell (2026-10-16)

### What was built

- ADR-0047. The rail, the panel and the rail's menus are transparent windows
  with no OS material on every platform (`overlayWindowMaterial`), square on
  macOS. Their shell is CSS: a dark gradient `#1C1E24 -> #121318` at 0.96, a
  1px `rgba(255,255,255,.12)` border and a 1px top inner highlight
  (`--ov-shell`, `--ov-border`, `--ov-highlight`); menus a step darker
  (`--ov-shell-menu`). Panel and menus keep an OS shadow; the docked rail has
  none.
- Why: with the material the rail could not be square against the edge and
  rounded inside; dropping it on the rail alone made it look different from
  the frosted panel; legibility depended on the backdrop; it costs GPU over a
  call.
- The main window follows (owner's call after trying the overlays): no
  `under-window` material, a solid `#121318` window background, the content
  column in the same gradient (`--app-page`) and the sidebar a step darker
  (`--app-sidebar`).

### Not proven, to check live

- The main window's pages (Home, History, Profiles, Settings) on the solid
  ground: cards are white alphas and should read as steps above it.
- The panel's and menus' OS shadow on a transparent window, and that it
  follows a resize.
- The shell over a white document and over a dark video.

### Not done

- No Glass / Terminal toggle (rejected in the ADR).

## Rail: collapse without a floating slim rail, a fixed End warning, a higher expanded rail (2026-10-16)

### What was built

- Collapse: the renderer kept drawing the slim rail the instant the state
  flipped, inside the still-280px window, so it floated mid-screen for the
  whole slide. `useShownRailState` keeps drawing the old state for
  `RAIL_SWAP.outMs` (the old rail sliding into the wall), and main waits
  `RAIL_SWAP.gapMs` (60ms) out of sight for the new height before seating the
  new size. The timing lives in `src/shared/rail-swap.ts`, shared by both
  sides. The rail also sits against its docked edge inside the window.
- End confirmation: the "Stop waits up to 3 seconds…" note appeared and
  vanished with the processing count, too fast to read. It is gone; the
  confirmation always says, in fixed words, that words still being
  transcribed are dropped (`widget.endConfirmText`, en and es).
- Expanded placement: the remembered `y` is the slim rail's top; the
  expanded rail now grows around the slim rail's middle (lifted by half the
  height difference) and keeps 16px off the bottom of the work area. A drag
  of the expanded rail remembers the slim rail's top again.

### Not proven, to check live

- The collapse at real speed, on both edges.
- The expanded rail's height with "End this session?" open near the bottom.

### Not done

- Nothing else on the rail changes.

## Home and History follow "App 1 Home", grouped by profile (2026-10-16)

**Status:** unit-tested (`bun run verify` green); not yet seen in a running app.

### What was built

- Home asks one question, "Who are you meeting?", and holds Start in a footer
  that states the defaults the call runs with (audio, display, where answers
  run, capture protection) and links to Settings. The capture and engine
  controls left Home: since ADR-0018 they wrote the stored defaults anyway.
  Start readiness, missing-key / local-model warnings and the confidential
  override stay, as footer lines. ⌘⏎ starts the call.
- A "How Yui fits together" strip (Profile → Call → History), open by default
  only with no profile.
- "Yui will bring to this call": the selected profile's checklist lines and
  note names. Its "Left open" column exists in the component but is not drawn:
  it needs threads and reviewed thread memory.
- History groups calls **by profile**, with quick calls apart, and a timeline
  of calls that open in place to the same `ThreadView`. Calls are named by
  date and time, not "Call N".
- Cards and popovers drop the violet cast (`theme.css`); violet stays the
  primary fill only.

### Honesty, not isolation

A first cut of this branch called the per-profile groups "threads" and offered
"Continue thread". ADR-0048 rules that a profile is reusable help and a thread
is a separate subject, so the UI now says "By profile" and offers no thread
action. Renaming isolates nothing: Ask still reads the profile's shared
`history.md`. That transition (legacy history read-only, new unthreaded
summaries stored per session) must ship before the new model is released —
spec `docs/specs/2026-10-16-profiles-threads-and-session-launch.md` §10.

### Not proven, to check live

- Home at the 1100×720 minimum with a long checklist (the body scrolls, the
  footer must stay put).

### Not done

- Threads, the General profile, session-level local-only, preparation, notes,
  carried items and review — all in the spec above, implementation order in
  its §14.

## Three global shortcuts (2026-10-16)

**Status:** implemented on `chore/trim-shortcuts`; checks below; not verified in the running app.

The owner uses three shortcuts, so only those remain ([ADR-0049](adr/0049-three-global-shortcuts.md)):
`Cmd/Ctrl+\` hides or shows the panel, `Cmd/Ctrl+Enter` is Assist me (was `Cmd+Shift+A`), and
`Cmd/Ctrl+Shift+Enter` is Assist me with a screenshot (was `Cmd+Enter`). The keyboard moves, gather,
click-through toggle, previous/next answer, thread scrolling and show-base-app shortcuts are gone,
with the `thread:navigate` channel and the rail's `nudge`/`gather`. Docs updated:
`desktop/flow/settings.mdx`, `panel.mdx`, `live-session.mdx`, `index.mdx`.

### Not proven, to check live

- The three chords register and fire, including on an install whose `settings.json` still stores
  the old defaults.
- Click-through has no shortcut to turn it off; whether the Settings checkbox is reachable while on.
- Home's window-local `Cmd+Enter` is shadowed by the global Assist me.

## Public site: Home v2, pricing and the askyui.app domain (2026-10-18)

**Status:** implemented on `feat/landing-v2-pricing`; checks below; layout not
checked in a browser.

Home (`/`, `/en`, `/es`) follows the Claude Design file "Web 1 Home v2" and the "Ask Yui" identity:
hero with an illustrative Ask Yui panel (listening → thinking → answered, played once after
hydration and on Replay; the prerendered markup and reduced motion show the answer), the use-case
selector with **Meetings first and selected by default** (pricing spec, Polar eligibility), "Three
things. One context." (`#product`), "Prepare. Listen. Ask.", "Your AI. Your choice." (`#privacy`),
pricing (`#pricing`) and the closing CTA. Nav: Product, Use cases, Features, Pricing, Privacy.

- Pricing shows ADR-0053: Local and bring-your-own AI free, Yui Cloud USD 15/month or USD 144/year
  with 500 questions and a 30-question trial without a card. A note says Cloud is not on sale yet
  and the allowance may change. Every plan links to `/account`; no checkout exists.
- Yui Cloud carries "Coming soon" in "Your AI. Your choice.": no gateway or Cloud plan exists.
- Left out of the design: the "See Yui in action" video section (a placeholder until a recording
  exists) and every "Download" label (`DOWNLOAD_URL` is still `null`).
- `SITE_URL` is `https://askyui.app` (owner-supplied). Every `yui.app` reference in the desktop
  app, the i18n catalog and the documentation site now reads `askyui.app`; the `yui://` scheme is
  unchanged. ADRs and specs keep their text; ADR-0051 and ADR-0054 carry an amendment.
- Features keeps its copy; it only gains the new nav, footer and brand.

### Not proven, to check live

- Layout at desktop and phone widths: the browser was unavailable, so only the server-rendered
  HTML was checked (`/es` returns 200 with the new sections and `askyui.app` canonical links).
- Whether the deployed Worker is served on askyui.app.

## One web app: the dashboard under `/dashboard` (2026-10-19)

**Status:** implemented on `feat/dashboard-under-path`; checks below; not deployed and not checked
in a browser. [ADR-0055](adr/0055-one-web-app-landing-and-dashboard-under-path.md) records the
decision; it supersedes the separate-hosts proposal (PR #180) and its routes PR (#181).

- `apps/web-hono` serves `askyui.app` alone. The landing (`/`, `/en`, `/es`, `/features`,
  `/en/features`, `/es/features`) is unchanged and still prerendered.
- The signed-in dashboard is at `/dashboard/plan`, `/dashboard/macs`, `/dashboard/billing`,
  `/dashboard/how` and `/dashboard/settings` (new: a Settings page with the editable name, the
  read-only email, sign out and how to delete the account). `/dashboard` redirects to
  `/dashboard/plan`. The `/dashboard` layout route sets `ssr: false` and sends a visitor without a
  session to `/login?next=<path>`; `next` is accepted only as a same-origin path (`safe-next`).
- `/login` is the sign-in page (`?mode=signup` for sign up). After signing in the visitor lands on
  `/dashboard`; signing up applies the chosen plan once through `/dashboard/plan?plan=`.
  `/account` redirects (301) to `/login`, turning its old sign-up default into `?mode=signup`.
  The landing's sign-in and sign-up links now point at `/login` and `/login?mode=signup`.
- Cookies, `CORS_ORIGIN`, the better-auth base URL and the OAuth redirect URIs stay on the one web
  origin (`apps/server-hono/.env.example` notes `https://askyui.app`).

Checks: `bun run verify` exits 0 (web-hono: 13 test files, 78 tests). `bun run build` in
`apps/web-hono` succeeds and prerenders exactly the six landing pages; `dist` holds six HTML files
and none under `/dashboard`.

### Not proven, to check live

- Nothing was opened in a browser: the `ssr: false` first paint of `/dashboard/*`, the redirect to
  `/login?next=...` and back after a real magic-link or Google/Apple sign-in, and the layout at
  desktop and phone widths are unverified.
- That the deployed Worker serves `/dashboard/*` through the SSR entry (only the build output was
  inspected) and that `/account` returns a 301 in production.
- That the OAuth redirect URIs and `CORS_ORIGIN` / `BETTER_AUTH_URL` are set to `askyui.app` on the
  deployed Worker.
- The landing's JavaScript cost on `/` (PR #182 measured about 209 kB gzip) is not re-measured.

## Login: sign up without a plan (2026-10-19)

`/login` follows the Claude Design file **Web 3 Login**: creating an account no longer asks for a
plan.

- The sign-up tab lost the License / Yui Cloud picker and its "14 days free" note. Sign up and sign
  in both send the magic link or the Apple / Google callback to `next`, or to `/dashboard`.
- `/dashboard/plan` no longer reads `?plan=`, and `PlanIntent` (which applied the form's choice once)
  is deleted. An account without a plan still picks one on `/dashboard/plan`, unchanged.
- Sign-up copy is the design's ("CREATE YOUR ACCOUNT", "No card to start") except where the design
  is stale: instead of a 14-day trial and a License plan it says Local and your own AI are free and
  Yui Cloud starts with 30 free questions, as the landing's pricing does (ADR-0053).
- The "Pricing" link in the page header now has a target (`/#pricing`, shipped in #185); its TODO
  is removed.

Checks: `bun run verify` exits 0 (web-hono: 12 test files, 74 tests).

### Not proven, to check live

- The page was not opened in a browser; layout at desktop and phone widths is unverified.
- The dashboard's own plan picker still shows the ADR-0046 plans (License USD 8, Cloud USD 24).
  Out of scope here; it changes with billing (ADR-0053).

## Login: failed sign-ins come back to `/login`; local auth works again (2026-10-19)

Groundwork for Google sign-in. The Google provider was already wired and env-gated; what was missing
was the way back from a failure and a local setup that could run it.

- **Failures return to `/login`.** Google, Apple and the magic link now pass `errorCallbackURL`, so a
  cancelled consent or an expired or used link lands on `/login` (keeping `mode` and `next`) with a
  plain message, instead of better-auth's error page or a silent bounce through `/dashboard`.
  `/login` accepts `?error=` only as a lookup key: unknown codes get a generic message and the code
  itself is never shown.
- **A provider without credentials says so.** Clicking Google or Apple when the server has no
  client id now reads "Sign-in with Google isn't set up yet", not "Provider not found".
- Copy: the points list now reads "Magic link, Apple or Google — no password".
- **Local sign-in was broken** by a version split: `@cloudflare/vite-plugin` 1.23.1 bundles an older
  miniflare than wrangler 4.110.0, their dev registries disagree, and the web app's `API_SERVICE`
  binding failed with "Network connection lost", so every `/api/auth/*` call returned 500. The
  plugin is pinned to 1.44.0, the release built on wrangler 4.110.0.
- `apps/server-hono/.env.example` documents the local values (`BETTER_AUTH_URL` and `CORS_ORIGIN` =
  `http://localhost:3001`, with the scheme) and the Google redirect URIs for local and askyui.app.

Checks: `bun run verify` exits 0 (web-hono: 12 test files, 80 tests). Live, on a worktree on ports
3100/3101 with `BETTER_AUTH_URL` set: `get-session` through the proxy returns 200 (500 before the
pin, same env); a magic link was sent, verified and redirected to `/dashboard` with a session;
a bogus link redirected to `/login?mode=signup&error=INVALID_TOKEN`; Google without credentials
returned `PROVIDER_NOT_FOUND`.

### Not proven, to check live

- Google sign-in itself: no OAuth client exists yet, so the consent screen and callback never ran.
- The error message on `/login` was checked in the server-rendered HTML, not in a browser.
- That `BETTER_AUTH_URL` is required locally is read from better-auth's `getBaseURL` (it falls back
  to the API's own request URL); a run without it was not tried.

## Sign-in email through Resend (2026-10-19)

The magic link now has a real sender. Decision: [ADR-0056](adr/0056-sign-in-email-through-resend-on-the-shared-niway-sender.md).

- **New package `@invisible-assistant/infra-email`.** `IEmailProvider`, a Resend provider (a plain
  `fetch` to `https://api.resend.com/emails`, no SDK), an `EmailService` that renders HTML and plain
  text with React Email, and one template, `SignInLinkEmail`, in `src/templates/`. Subject "Sign in
  to Yui"; says the link works 15 minutes and can be ignored; no images or tracking.
- **Sender selection** (`selectMagicLinkSender`, `packages/infra-auth`): key and `AUTH_EMAIL_FROM`
  set sends through Resend; no key on a local `BETTER_AUTH_URL` keeps the console sender; no key on
  any other host throws, so sign-in returns an error and the link is never logged. This closes the
  "anyone reading Worker logs can sign in" hole from ADR-0046.
- **Env:** `RESEND_API_KEY`, `AUTH_EMAIL_FROM` and (now validated) `BETTER_AUTH_URL`, all optional,
  in `packages/infra-env`; documented in `apps/server-hono/.env.example`. Production sender:
  `Yui <no-reply-yui@updates.niway.dev>`; the key is a Worker secret.
- A Resend failure throws an error with the HTTP status and Resend's short message, never the link,
  the body or the key.

Checks: `bun run verify` exits 0 (infra-email: 3 files, 12 tests; infra-auth: 1 file, 12 tests;
web-hono 80, overlay-core 571, desktop 2059 passed and 2 skipped). The Worker still bundles
(`wrangler deploy --dry-run`, 718 KiB gzip total). A throwaway Worker run under `wrangler dev`
(workerd) rendered the template and sent through the Resend provider against a stubbed `fetch`.

### Not proven, to check live

- **A real email was never sent.** No Resend key was used; the provider was tested only against a
  mocked `fetch`. Whether Resend accepts the `updates.niway.dev` sender, and whether the email
  reaches an inbox (not spam), is unchecked.
- That better-auth turns a thrown `sendMagicLink` error into the error shown on `/login` was read
  from the code path, not run against the real server with no key on a non-local host.
- The email's look in real mail clients (Gmail, Apple Mail, dark mode) was not inspected.
- Delivery is awaited inside the sign-in request; the added latency was not measured.
- Deploying needs `RESEND_API_KEY` and `AUTH_EMAIL_FROM` on the API Worker; the deploy workflow was
  not touched.

## Accounts: email + password sign-in is off (2026-10-19)

[ADR-0058](adr/0058-email-and-password-sign-in-is-off.md). Yui signs in with Google, Apple or the
emailed link only.

- **Off by default.** better-auth's `emailAndPassword` is off in `baseConfig`.
  `POST /api/auth/sign-up/email` and `/sign-in/email` are therefore rejected.
- **Integration tests only.** `EMAIL_PASSWORD_AUTH=enabled` turns it on for the server's
  integration tests (`.env.test`, `pr-integration.yml`). `emailPasswordSignInEnabled` throws if
  that value meets a non-local `BETTER_AUTH_URL`, so a deployed Worker cannot start with it.
- **Template pages removed.** The template's `/auth/login` and `/auth/signup` pages and their
  password forms are deleted. `/todos` now sends signed-out visitors to `/login?next=/todos`, and
  the template header's "Sign In" links to `/login`.
- **Why:** with an open, unverified sign-up, someone could register another person's address with
  a password. Google sign-in would then link to that account (better-auth links on a verified
  Google email), and the password would still work.

Checks: `bun run verify` (see the PR); unit tests cover the flag off, on locally, and refused on a
deployed host.

### Not proven, to check live

- **Endpoint rejection:** I did not send a request to a running server to see the email sign-up
  endpoint refused.
- **Integration tests:** they were not run here (`.env.test` and its test database are not on this
  machine).

## Login: Google is the primary sign-in button (2026-10-19)

On `/login`, **Continue with Google** now comes first, in the filled primary style, with the
four-colour Google mark. **Continue with Apple** comes second, outlined. The modifier class was
renamed from `--apple` to `--primary`. The points list reads "Google, Apple or a magic link — no
password".

This replaces the earlier plan to close the account area behind a build flag at launch. The owner
chose to release the landing and accounts together, so there is no flag.

Checks: `bun run verify` (see the PR).

### Not proven, to check live

- The buttons were not looked at in a browser.

## Desktop: sign in first, then onboarding (2026-10-19)

[ADR-0054](adr/0054-an-account-for-every-mode.md) section 1, in the desktop UI only. When the main
window starts without a signed-in account it shows a welcome and sign-in screen (design "App 3
Onboarding v2", screen W) instead of the setup wizard or Home. After sign-in it opens the wizard
if setup was never finished, otherwise Home. The account is still the simulated adapter.

- **Gate.** `MainSurface` in `app/app.tsx` reads `useAccount()`: no snapshot yet renders a blank
  placeholder (no flash of the sign-in screen for a signed-in person); not signed in renders
  `WelcomeScreen`; signed in and `!hasCompletedOnboarding` renders the wizard; otherwise Home.
  Widget, panel and popover are untouched. This also covers a returning person who signed out.
- **Window size.** The welcome screen asks for the setup layout. The wizard keeps it; going
  straight to Home restores the app layout (`App` does that one hand-over).
- **Welcome screen.** `features/account/welcome-screen.tsx` and `sign-in-panel.tsx` (idle,
  waiting, device code, no response, code expired, offline, cancelled). While simulated it shows
  "Simulated — no account is contacted yet" and the demo outcomes (`account-demo-row.tsx`, shared
  with Settings; the sign-in ones only, so nobody is stuck). Copy is in `welcome.*` in both
  catalogs, reusing `onboarding.cloud*` where the design's text matched.
- **Stage 1.** `cloud-sign-in-panel` became `cloud-account-status` (read-only: trial counter, or
  the used-up trial with its three exits). The "Private · no account" and "Your API · no account"
  tags are gone, and the Local note no longer says "no account".
- **Settings › Account.** Only the signed-in view remains; the signed-out, waiting, device-code
  and failure views were removed with their messages. Signing out lands on the welcome screen.
- **Parakeet.** The automatic download still starts when the wizard mounts, so now after
  sign-in; a test checks nothing starts on the welcome screen.
- **Docs.** `desktop/flow/onboarding.mdx`, `settings.mdx`, `flow/index.mdx`, ADR-0054 (status and
  a dated amendment), the ADR index row and the area-4 items in the sign-in and billing plan.

Checks: `bun run verify` exits 0 (desktop 2077 passed and 2 skipped; overlay-core 571; web-hono
81; infra-auth 21; infra-email 12). A first verify run failed once on a timing test in
`main/reasoning/llama-process.test.ts` and `home-page.test.tsx` failed once in a full run; both
passed on rerun and neither touches this change.

### Not proven, to check live

- **The app was not launched.** The layout of the welcome screen (two columns at 960x680, the drag
  region, the small-screen clamp) was never looked at; only jsdom tests ran.
- **No real account.** Nothing was checked against askyui.app, a real browser hand-off or the
  `yui://` deep link; every state was driven by the simulated adapter and its demo buttons.
- **Window resize hand-over.** That welcome to wizard keeps the setup size, and welcome to Home
  restores the previous bounds, was asserted through the renderer's IPC calls only, not in a real
  window.
- **Sign-in methods.** The screen says "Google, Apple or an email link" (the design and the
  website's `/login`); ADR-0054 decision 3 says Google, GitHub or a code. Not reconciled.
- **Offline for a signed-in Mac** (a refresh that fails) is still undecided and not handled.

## Better Auth 1.7 (2026-10-19)

PR 1 of 3 for desktop sign-in through the browser: `better-auth` moves from 1.4.18 to 1.7.11, with
no behaviour change. The `@better-auth/electron` plugin and the desktop client come in the next two
PRs.

- **Packages.** Root catalog `better-auth` 1.7.11; `@better-auth/drizzle-adapter` 1.7.11 added to
  `packages/infra-auth` (1.7 no longer ships the Drizzle adapter inside `better-auth`);
  `drizzle-orm` `^0.45.2` in `apps/server-hono` and `packages/infra-db` (the adapter's peer range);
  root `jose` `^6.2.3` (better-auth's own range). The lockfile holds one `@better-auth/core`
  (1.7.11).
- **Code.** `base-config.ts` imports `drizzleAdapter` from `@better-auth/drizzle-adapter`. The
  `verification`, `session`, `account` and `user` tables need no migration: 1.7's core tables have
  the same fields as 1.4's.
- **Error codes.** In 1.7 an expired, already-used and unknown magic link all redirect to
  `errorCallbackURL` with `error=INVALID_TOKEN`; `EXPIRED_TOKEN` is no longer sent. The `/login`
  message map (`copy.ts`) drops `EXPIRED_TOKEN` and the `INVALID_TOKEN` text now says "expired,
  already used or not valid". `access_denied` (cancelled consent) still passes straight through from
  the provider, and `signIn.social` still fails with `PROVIDER_NOT_FOUND`.
- **Not affected.** The code never used `internalAdapter.deleteVerificationValue`, `deleteSessions`
  or `FAILED_TO_UNLINK_LAST_ACCOUNT`. `src/test/helpers.ts` sign-up (JSON, no cookie, no Origin)
  passes 1.7's form-CSRF middleware, and its password is longer than the 8-character minimum.
- ADR-0058 got a dated amendment: 1.7 also refuses implicit linking to an unverified local email.

Checks: `bun run verify` exits 0 (desktop 2077 passed and 2 skipped; overlay-core 571; web-hono 81;
infra-auth 21; infra-email 12; application 12; domain 16). `wrangler deploy --dry-run` bundles the
Worker: 4217.24 KiB total upload, 812.36 KiB gzip.

### Not proven, to check live

- **Sign-in with Google** (and Apple) end to end, including the cancelled-consent redirect to
  `/login?error=access_denied`.
- **A real magic link**, including that an expired link now shows the `INVALID_TOKEN` message.
- **The server integration tests** (`bun run --cwd apps/server-hono test:integration`): they need a
  database, so they were only type-checked.
- **The Worker running** on Cloudflare: only the bundle was built, not a request served.
- The Worker size before the upgrade was not measured, so the change in size is unknown.

### Contract test (2026-10-19)

`packages/infra-auth/src/auth-contract.test.ts` builds the real auth config in process (memory
adapter, no database or network) and pins what the web app depends on: the Drizzle tables cover
every model and field Better Auth writes; magic link send, 15-minute token, sign-up on first use,
sign-in, used and expired links (`INVALID_TOKEN`); the `customSession` shape; the 30-day
`HttpOnly; Secure; SameSite=None` cookie; sign-out; Google and Apple authorization URLs (PKCE,
`form_post`), `PROVIDER_NOT_FOUND`, a forged OAuth state; email + password off, and the existing
scrypt `salt:hash` format still verifying when the test-only switch is on.

The same file was run against 1.4.18 (the commit before the upgrade): 18 of 20 pass unchanged. The
two that differ are 1.7 behaviour:

- An expired magic link answers `INVALID_TOKEN` (1.4: `EXPIRED_TOKEN`), already handled in `copy.ts`.
- A request carrying an untrusted `Origin` is refused with 403 even without a cookie (1.4 sent the
  email). The web app calls through its same-origin proxy, so this only matters for a web origin
  missing from the server's `CORS_ORIGIN`, such as a preview URL.

Still not proven: the items above, and the proxy forwarding `Origin` unchanged on a deployed Worker.

## Desktop sign-in, PR 2: server and /auth/desktop (2026-10-19)

PR 2 of 3, stacked on the Better Auth 1.7 upgrade (#198). It adds the server half of the desktop
sign-in and the web page the app opens. The desktop client (PR 3) is not here, so nothing in
`apps/desktop` changed. Design: `docs/specs/2026-10-19-desktop-browser-sign-in.md` and ADR-0059 (both
on PR #197; neither is edited here).

- **Server.** `packages/infra-auth/src/config/desktop-auth.ts` holds the constants and
  `desktopSignInOptions()`: `electron({ clientID: "yui-desktop", codeExpiresIn: 300 })` and
  `bearer()` from `@better-auth/electron` 1.7.11, the trusted origin `yui:/`, and
  `onAPIError.errorURL: "/login"`. `apps/server-hono/src/lib/auth.ts` spreads it into `betterAuth()`.
  The desktop app keeps a copy of the client id, scheme and callback, and must match.
- **Trusted origin.** The electron client sends `Origin: yui:/` (one slash), so that exact string
  is trusted, not `yui://`.
- **Bearer.** The electron plugin does not read `Authorization`, so `bearer()` is needed. It accepts
  the raw session token that `/electron/token` returns (it signs it itself), for `/api/auth/*` and
  for `auth.api.getSession`, which `apps/server-hono`'s session middleware already calls for
  `/api/v1/*`. No change to that middleware.
- **What the page must show for pasting.** Not the 32-character `electron_authorization_code` the
  docs describe. The 1.7.11 client's `authenticate({ token })` first decodes
  `base64url(JSON{ identifier, state })` to find the state (and with it the PKCE verifier), so a bare
  code fails with "Code verifier not found". That envelope is exactly the value of the
  `better-auth.yui-desktop` cookie and of `yui://auth/callback#token=`. The page shows it, read
  through the plugin's `getAuthorizationCode()`, and builds the identical string itself if the
  browser refused the cookie. PR 3's paste field must hand the pasted value to `authenticate` as is.
- **Web.** `/auth/desktop` (`ssr: false`, outside `_app`): invalid query explains itself; signed out
  reuses `AccountPage` (Google first) with the app's query on the Google, Apple and magic-link
  requests and on `callbackURL`/`errorCallbackURL`; signed in shows "Continue as <email>" and
  "Switch account"; done opens `yui://auth/callback` through `ensureElectronRedirect` and shows the
  code, Copy and a dashboard link. `AccountPage`'s frame moved to `AccountShell` so both pages share
  it. `/login` still lands on `/dashboard`.
- **Docs.** The flow pages under `apps/documentation` describe the desktop app, which does not change
  in this PR; PR 3 updates them. ADR-0059's Status stays "not on main" until then.

Checks: `bun run verify` exits 0 (desktop 2077 passed and 2 skipped; overlay-core 571; web-hono 124;
infra-auth 40; infra-email 12; application 12; domain 16). `wrangler deploy --dry-run` bundles the
Worker with the new plugins: 4243.51 KiB total upload, 818.47 KiB gzip.

### The flow test, and what it does not cover

`packages/infra-auth/src/config/desktop-auth.test.ts` runs the real `betterAuth()` with the real
`desktopSignInOptions()` over Better Auth's in-memory adapter, through `auth.handler`. It pins: the
constants; the trusted origin (and that an untrusted scheme origin is refused with a cookie);
magic-link sign-in with the app's query issuing a code; the exchange returning a NEW session (two
sessions, the browser's untouched); PKCE S256 (a wrong verifier is refused, so is the challenge used
as a verifier); a wrong state; a wrong client id (no code, and `INVALID_CLIENT_ID` on transfer); a
code used twice; the 300 s expiry (stored `expiresAt` is exactly +300 s, refused at 301 s, accepted at
290 s); a failed verifier attempt burning the code; the transfer for an already signed-in browser;
the Bearer token on `/get-session` and `auth.api.getSession`; sign-out on the desktop ending only
its own session; and an OAuth state error redirecting to `/login?error=…`.

It does not cover: a real Google or Apple round trip (only the callback's error redirect), the
Drizzle adapter and the real `verification` table, the web proxy and Service Binding, the Secure and
`SameSite=None` cookie attributes production sets, the Electron main process, or `/api/v1/*` with a
Bearer token (the integration tests need a database).

### Not proven, to check live

- **A real browser round trip**: `/auth/desktop?client_id=…` in a browser, sign in, see the code.
- **A real `yui://` open** from a packaged build, and the paste path in a development build.
- **Google, Apple and the magic link through the desktop flow.** In particular that the
  `better-auth.yui-desktop` cookie survives the OAuth redirect on `askyui.app` (Secure,
  `SameSite=None`) and that the magic link works when opened in another browser (it should then
  land on "Continue as").
- **`/api/v1/account` with `Authorization: Bearer`** through the web proxy.
- **The Worker running** with the new plugins (only the build and unit tests ran).

## Desktop sign-in, PR 3: the real account adapter (2026-10-19)

Branch `feat/desktop-sign-in-client`, on `main` after PR #200 merged. The desktop stops simulating
its account (ADR-0059). It follows the owner's playbook
[`auth/desktop-browser-sign-in.md`](https://github.com/csdev19/general-knowledge/blob/main/auth/desktop-browser-sign-in.md)
(general-knowledge), which overrides the first brief where they differ.

- **Adapter.** `apps/desktop/src/main/account/yui-account-adapter.ts` implements the existing
  `AccountService` port (ADR-0051 §3) on a narrow `BrowserSignIn` (`begin()`, `exchange(code)`).
  `electron-browser-sign-in.ts` builds it from `@better-auth/electron` 1.7.11's `electronClient()`;
  the plugin's `setupMain` and `setupRenderer` are never called (a source test pins it), so there is one
  single-instance lock, one `second-instance` handler and our own typed IPC. `exchange` first checks the
  value decodes as base64url `{ identifier, state }` (else `invalid-code`, no request), then calls
  `authenticate` and captures the **signed** session token from the `set-auth-token` header (fallback:
  the session `Set-Cookie`); the unsigned token in the body is never used. The plugin's storage is a
  synchronous in-memory map cleared after every exchange. States: `signed-out` -> `waiting-browser`
  (3 minutes, then `no-response`) -> `signed-in`. Failures: `no-response`, `offline` (a `TypeError`),
  `invalid-code` (not a code, or a 4xx), `not-started-here` ("verifier not found"), `unknown`, and
  `not-configured` (no web origin in this build). The plugin drops its verifier on the first exchange
  attempt, even a failed one, so after any failure the person starts again; the panel says so. Signing in
  over an existing session signs the old one out on the server.
- **Deep links.** `deep-link-router.ts` is pure: `receive(url)`, `receiveArgv(argv)`, `start()`. Links
  queue until `start()` (called once the adapter exists); `auth/callback#token=` (both `yui:/` and
  `yui://` forms) dispatches the exchange and brings the app forward; any other path is inert; a URL is
  never logged.
- **Session.** The signed token is sent as `Authorization: Bearer` to the web origin's
  `/api/auth/get-session` and `/api/v1/account` (the snapshot's user and plan). It lives in
  `userData/account.enc` through `safeStorage` (the Keychain), written atomically, together with the
  last good user and plan. Without `safeStorage` it stays in memory, nothing is written, and the
  snapshot has `canKeepSignIn: false` (Settings and the welcome screen say so). The renderer never
  receives it.
- **Refresh.** On launch and when the main window gains focus, at most once a minute. A network error
  or 5xx keeps the last good snapshot (the open offline question in ADR-0054 is answered this way: never
  sign out for being offline). A 401, or Better Auth's `null` session, signs out. Signing out POSTs
  `/api/auth/sign-out` with the Bearer (best effort) and clears the local session.
- **Protocol.** electron-builder `protocols` (`yui`); `app.setAsDefaultProtocolClient("yui")` only when
  packaged (in development it would register the Electron binary and steal the scheme); `open-url`
  subscribed at module load into the router; the existing single-instance lock's `second-instance` argv
  and `process.argv` carry the link on Windows and Linux. Only `auth/callback#token=` is handled.
- **Web origin.** `MAIN_VITE_WEB_URL` (inlined by electron-vite at build time): default
  `http://localhost:3001` in development; a packaged build has no default, so one made without it
  reports "This build doesn’t know where to sign in" instead of crashing. A value that is not an `http(s)`
  URL counts as unset. Documented in `apps/desktop/.env.example`; `release-desktop.yml` fails with a clear
  error when the Actions variable `MAIN_VITE_WEB_URL` is unset and passes it to the build (not a secret).
- **Shared constants.** The playbook keeps the client id, scheme and callback path in `packages/domain`;
  this repository's CLAUDE.md forbids `apps/desktop` importing it, so `desktop-auth-constants.ts` is the
  desktop's own copy, commented "must match `packages/infra-auth/src/config/desktop-auth.ts`".
- **Bundling.** `better-auth` and `@better-auth/electron` are ESM-only, so they are runtime
  `dependencies` and listed in `ESM_ONLY_RUNTIME_DEPS` (bundled into `out/main`), like `@tanstack/ai`.
  The main bundle went to about 2.4 MB.
- **Entitlements.** `AccountEntitlements` is now `{ plan, cloud }`: `plan` from `/api/v1/account`
  (License or Cloud, trial, active or canceled) and `cloud: { status: "untracked" }`, because no
  server counts Cloud trial questions (ADR-0053). Settings says "Cloud trial: not tracked yet", the
  wizard's Stage 1 treats it as usable, and the trial-end dialog never shows for it. The counted
  statuses and their UI stay, tested with fakes, for the gateway. `pro` and the top-up target are gone.
- **Removed.** `SimulatedAccountAdapter` and its test, the file store for `account.json` (the old file
  is deleted on launch), the `account:demo` channel and `DesktopApi.account.demo`, the demo row, every
  "Simulated" label on the account, the device-code state and strings, the `cancelled` and
  `code-expired` failures, the practice call's trial counter, `account.getMore` and `account.planPro`.
- **UI.** The idle panel has no code link. Waiting has "Paste a code instead", which reveals a field
  and "Sign in"; a rejected value ends as `invalid-code` ("That code didn’t work. It may have expired or
  been used already. Start again — each code works once."). One message per failure kind. The welcome
  subtitle no longer says "Nothing to paste, ever." A test pins that no account screen has a password
  field.

Checks: `bun run verify` exits 0; the desktop build (`bun run --cwd apps/desktop build`) succeeds.
Beyond unit tests, a throwaway script (not committed) drove the BUILT app in a real Electron, with the real
plugin client and the real `safeStorage`, against a fake web server on `localhost:3001` that issues
`set-auth-token` and requires that signed token as the Bearer: the browser URL carried `client_id`,
`state` and `code_challenge`; a pasted code was exchanged with a PKCE check on the fake server; the signed
token was the Bearer on `get-session` and `/api/v1/account`; `account.enc` held no plain text; a junk
paste made no request and ended `invalid-code`; a code for a state this run never started ended
`not-started-here`; `yui://billing/refresh` was inert; `yui:/auth/callback#token=` signed in; a relaunch
was signed in from `account.enc`; sign-out POSTed with the signed Bearer and deleted `account.enc`. The
fake server stands in for the real one: it proves the desktop half only.

### Not proven, to check live

- **Against the real server.** Run API :3000 and web :3001, press "Continue in your browser", sign in,
  paste the page's code. The exchange, `get-session` and `/api/v1/account` through the web proxy with a
  real Bearer have not been run together.
- **A packaged build receiving `yui://auth/callback`** from the browser, cold and warm, and the
  Info.plist `CFBundleURLTypes` entry electron-builder writes. Nothing was packaged here.
- **The Keychain prompt** of a signed build on first use of `safeStorage`.
- **`safeStorage` unavailable** (Linux without a keyring): covered by tests with a fake, never run for real.
- **Windows and Linux** delivery of the link through `second-instance` argv (code path only).
- **Offline policy under real conditions**: a long offline period with an expired server session shows
  the old snapshot until the next successful refresh.
- **ADR-0059's Status** should move to "implemented" once all three PRs merge; it is not edited here.
- **The signed bearer end to end.** The fake server in the throwaway script accepted any `Bearer`. The
  server's `bearer({ requireSignature: true })` and the `set-auth-token` header come with the playbook
  follow-up PR (`fix/desktop-sign-in-playbook`); this client reads `set-auth-token` and falls back to the
  session cookie, and was only exercised against fakes of both.
- **Playbook "How to test it yourself" steps 6-8** (dev build: sign in, relaunch, sign out; a used code
  asks to start again; a packaged build opens from the browser and a stale link says "not started from
  this app") have not been run by hand.
