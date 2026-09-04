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
  tests before a push at all).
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
