---
title: Desktop overlay and windowing
description: The Electron overlay shell, its capture-protected surfaces, screen-share visibility, shortcuts, settings ownership and desktop interaction rules.
lastVerified: 2026-12-30
paths:
  - apps/desktop/electron-builder.yml
  - apps/desktop/src/main/index.ts
  - apps/desktop/src/main/overlay
  - apps/desktop/src/main/windows
  - apps/desktop/src/main/shortcuts
  - apps/desktop/src/main/infrastructure
  - apps/desktop/src/main/ipc/overlay.ipc.ts
  - apps/desktop/src/renderer/src/assets
  - apps/desktop/src/renderer/src/features/share-visibility
  - packages/tokens
  - scripts/check-no-native-title.ts
  - scripts/check-no-cursor-important.ts
---

## What it does

Yui runs as a small set of Electron windows over the desktop: a main window, a session widget/rail,
a panel and a rail menu popover. Every window is hidden from screen shares and recordings by
default, with a deliberate per-launch "Visible in screen share" mode that shows every surface and
an always-on share indicator. The app also owns global shortcuts, persistent settings and the rules
that keep OS-drawn UI and cursors from leaking into a capture.

## How it works

- `apps/desktop` pins Electron exactly at `44.1.1` and uses the `src/main` / `src/preload` /
  `src/renderer` / `src/shared` layout, React 19, CSS Modules, `@invisible-assistant/tokens`,
  `electron-vite` and `electron-builder`. Workspace packages stay in `devDependencies` so they
  bundle into `out/` and never ship raw TypeScript in the asar.
- `src/main/index.ts` composes one `register*(…)` subsystem per concern inside `app.whenReady()`.
  The renderer is isolated (`contextIsolation`, no Node); every call crosses the typed
  `contextBridge` API built from `IPC_CHANNELS` and `DesktopApi`.
- `overlay.ipc.ts` is the only IPC path that changes capture visibility. Each window calls
  `setContentProtection` after construction; the share status is derived from all windows plus
  whether the build and platform can hide at all (`capture-visibility.ts`). Hidden is the launch
  state; the "Visible in screen share" request is in memory only and is never persisted.
- The share indicator (`ShareVisibilityIndicator`) is always present on every surface in both
  states and is status-only; the mode changes in Settings, plus the first-run setup wizard's switch
  while a first run intentionally lifts hiding. On setup completion hiding returns.
- Overlay windows use CSS shells, not OS glass: rail/panel/popover are transparent, square on macOS
  (`roundedCorners: false`), and switch between ghost glass (hidden) and solid (visible). The main
  window keeps OS material (vibrancy/acrylic) while hidden and goes solid while visible. Windows
  carry an OS shadow only while visible to capture; the rail never has one.
- On macOS the rail, panel and popover are `type: "panel"` (`NSPanel`) and the popover opens with
  `showInactive()` + `focus()`; overlay windows never activate the app. During a session the Dock
  presence and tray icon are removed on every platform (`window-router.ts` + `tray.ts`).
- Three global shortcuts exist (`togglePanel`, `askAboutTheCall`, `captureScreenshot`). The shortcut
  editor records combos with `@tanstack/react-hotkeys`; main registers them through Electron
  `globalShortcut` only.
- Settings are owned by main (`settings-store.ts`); the renderer mirrors them in a zustand store
  with no `persist` middleware, round-trips every write through IPC, and hydrates before first
  paint. A session snapshots settings into `session.json` at start.
- Renderer local logging goes to structured JSONL via main with allowlist redaction; no telemetry
  or crash-reporting sink is active.

## Decisions

- **Electron is pinned exactly to `44.1.1`, with the overlay built on its Kaipu-style scaffold.**
  _Why:_ `setContentProtection` was verified on Electron 44; a caret silently moves the engine
  under the acceptance test. _Rejected:_ caret ranges or regenerating through the template
  customizer. _Reopen when:_ Electron 44 reaches end of support or a security advisory forces a
  bump — re-run the capture acceptance test first.
- **Overlay windows drop OS glass material; only the main window keeps OS material while hidden.**
  _Why:_ overlays need square docked edges, legible text over any backdrop, less GPU load and no
  focus surprises; the main window benefits from a real blur with light ghost tints. _Rejected:_
  vibrancy/acrylic on the rail, panel and menus, or a single material for every window. _Reopen
  when:_ the main window's ghost glass becomes unreadable or its backdrop leaks into a recording.
- **"Visible in screen share" is an explicit product mode, never persisted, with a status indicator
  on every surface.** _Why:_ a stale visible preference could expose a real meeting; status derived
  from the windows themselves prevents a false "hidden". _Rejected:_ a persisted debug toggle or a
  red warning-only banner. _Reopen when:_ a real incident needs auto-expiry/pre-session warning, or
  first-run recording needs a different default.
- **Overlay windows never activate the app, and the tray icon leaves the menu bar during a session.**
  _Why:_ a full-display share captures the menu bar (which names the active app) and the tray; a
  click on Yui must not flip either. _Rejected:_ re-activating the previous app after each click, or
  keeping the tray reachable mid-session. _Reopen when:_ a live share still shows Yui as active, or
  people need the tray/Settings mid-session (the rail's "Open profile" arrow already returns home).
- **No OS-native popups from the renderer, and no OS-drawn cursor change while capture-hidden.**
  _Why:_ native tooltips, selects, pickers and menus are drawn outside window content protection and
  appear in shares; the cursor and resize/drag affordances are also captured. _Rejected:_ allowing
  native widgets because they are convenient. _Reopen when:_ Electron/Chromium exposes protected
  popups, provider probes show they do not leak, or the in-DOM controls fail assistive technology.
  The rules are enforced by `check-no-native-title.ts`, `check-no-cursor-important.ts` and
  `base.css` (`html[data-capture-hidden]`); the native save dialog is refused while a session runs.
- **Only three global shortcuts exist; emergency erase is dropped and shortcut recording is UI-only.**
  _Why:_ these are the shortcuts the owner uses; `globalShortcut` is the only mechanism that works
  when unfocused, while the recorder is a focused UI action. _Rejected:_ keeping unused actions or
  implementing global shortcuts through a DOM hotkey library. _Reopen when:_ a concrete action (such
  as erase after a retention policy exists) is requested, or the recorder library is abandoned.
- **Main owns settings; Home writes through to the same value instead of keeping a private draft.**
  _Why:_ a per-session choice forgotten on restart confused users, while the session still snapshots
  its settings in main. _Rejected:_ renderer-local state as the source of truth or a persisted
  client store. _Reopen when:_ a second surface genuinely needs a different setting during the same
  call (then add an explicit per-session override, not implicit forgetting).

## Gotchas

- Capture hiding is macOS/Windows only. Linux always reports visible; Windows older than build
  19041 also reports visible because `WDA_EXCLUDEFROMCAPTURE` is unavailable. Never claim "hidden"
  where the status says otherwise.
- The visible mode resets on every launch. The setup wizard lifts hiding on a first run and asks
  for it back when setup finishes; quitting mid-setup starts the next run visible again.
- The main window material and the overlay material differ on purpose; do not "unify" them back to
  OS glass without checking the shape/legibility reasons above.
- Native `title` attributes, native select/date/color controls, context menus and the save dialog
  leak outside protection; lint covers `title` and important cursors, not every OS-drawn control.
- Capture invisibility evidence lives in `docs/evidence/capture-invisibility.json`; the landing
  shows a provider only when its newest row passed and has a recording. The full per-provider probe
  matrix/release check is not built yet.
- Hardware e2e suites (overlay acceptance, capture) are manual and not in CI; a red test there is
  release-relevant. `title` tooltips and cursor rules are easy to regress in new components.
- Desktop's tsconfig extends `@electron-toolkit/tsconfig`, not `packages/config` — deliberate for
  Electron's Node/DOM split.
