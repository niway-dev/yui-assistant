# Detached Panel Window Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the session surface into two independently placed windows — the widget and the panel — and write every accelerator in the running platform's own alphabet.

**Architecture:** One renderer bundle, now three surfaces (`main`, `widget`, `panel`), each window reading its own `?surface=` from its URL. The widget keeps capture, its two states and its own size; the panel is a second always-on-top, content-protected window with its own persisted bounds. The decision layer (`window-router.ts`) stays pure and Electron-free and grows a third window.

**Tech Stack:** Electron 44.1.1 (pinned), electron-vite, React 19, TypeScript strict, vitest (`main` node / `renderer` jsdom projects), Playwright e2e against the built app, bun/Turborepo, oxlint `--deny-warnings`, oxfmt.

**Spec:** `docs/superpowers/specs/2026-09-07-detached-panel-window-design.md`

## Global Constraints

- Clean-room policy (ADR-0002): never open, list, grep or search `cheating-daddy-cris/src`, `test/` or `tools/`.
- The renderer never touches Node. Every main↔renderer call crosses `IPC_CHANNELS` + `DesktopApi` + the preload.
- `packages/overlay-core` keeps zero Electron imports (its own test enforces it).
- **Every window in this app is invisible to screen capture.** All three go through `shouldEnableContentProtection` + `resolveContentProtection`, call `setContentProtection` immediately after construction, and appear in `registerOverlayIpc`'s `protectedWindows`.
- Exactly one window owns capture: the widget's surface mounts `useSessionCapture`; the panel's surface contains no capture code.
- Every artifact — code, comments, test names, i18n keys, commit messages, PR text — is English.
- No measured claim before something measures it; estimates stay labelled as estimates.
- Commits end with `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.
- The stored Electron accelerator strings never change. Only their presentation does.

## File structure (locked decisions)

- `src/shared/types/surface.ts` — `APP_SURFACES` grows to three; `resolveSurface` returns the third.
- `src/shared/types/platform.ts` (new) — `PLATFORMS`, `Platform`, `isPlatform`.
- `src/main/windows/panel-window.ts` (new) — constructs the panel window. Mirrors `overlay-window.ts`'s shape; does not extend it, because the two windows differ in resizability, sizing authority and click-through eligibility.
- `src/main/windows/display-recovery.ts` (new) — pure: are these bounds reachable on any of these displays, and where do they go if not.
- `src/renderer/src/features/panel-surface/panel-surface.tsx` (new) — what `?surface=panel` renders.
- `src/renderer/src/features/session-surface/` → `widget-surface/` — renamed, since it is now one of two session surfaces.
- `src/renderer/src/features/settings/shortcut-accelerator.ts` — gains the platform argument.

**Two bounds stores, two files.** `OverlayWindowStateStore` is instantiated twice: the widget keeps `overlay-window.json` (so nobody's saved position is lost to this change) and the panel gets `panel-window.json`. No file-format migration, no lost bounds.

---

# Block 1 — The panel becomes its own window (PR `feat/detached-panel-1-window`)

Spec "The three windows", "Position, size and persistence", "The widget's controls", "Capture stays owned by exactly one window".

### Task 1: Shared contracts — three surfaces and the platform

**Files:**

- Modify: `apps/desktop/src/shared/types/surface.ts`, `apps/desktop/src/shared/types/electron-api.ts`, `apps/desktop/src/shared/types/ipc.ts`, `apps/desktop/src/shared/types/index.ts`, `apps/desktop/src/preload/index.ts`
- Create: `apps/desktop/src/shared/types/platform.ts`
- Test: `apps/desktop/src/shared/types/surface.test.ts` (extend), `apps/desktop/src/shared/types/platform.test.ts`

**Interfaces:**

```ts
// surface.ts
export const APP_SURFACES = ["main", "widget", "panel"] as const;
export type AppSurface = (typeof APP_SURFACES)[number];
/** Anything that is not a known surface is the base app — a malformed URL must never leave a window blank. */
export function resolveSurface(search: string): AppSurface;

// platform.ts
export const PLATFORMS = ["mac", "windows", "linux"] as const;
export type Platform = (typeof PLATFORMS)[number];
export function isPlatform(value: unknown): value is Platform;

// electron-api.ts — DesktopApi.app
getPlatform(): Promise<Platform>;
```

- [x] **Step 1: Write the failing tests**

```ts
// surface.test.ts
it("resolves each surface from its own query string", () => {
  expect(resolveSurface("?surface=widget")).toBe("widget");
  expect(resolveSurface("?surface=panel")).toBe("panel");
  expect(resolveSurface("?surface=main")).toBe("main");
});
it("falls back to the base app for anything unknown, so no window can render blank", () => {
  expect(resolveSurface("?surface=session")).toBe("main"); // the retired name
  expect(resolveSurface("")).toBe("main");
  expect(resolveSurface("?surface=")).toBe("main");
});

// platform.test.ts
it("accepts exactly the three platforms and nothing else", () => {
  for (const platform of PLATFORMS) expect(isPlatform(platform)).toBe(true);
  expect(isPlatform("darwin")).toBe(false); // the Node name, deliberately not ours
  expect(isPlatform(null)).toBe(false);
});
```

- [x] **Step 2: Run** `cd apps/desktop && bunx vitest run src/shared/types --project main` → FAIL on the missing module and the retired `"session"` case.

- [x] **Step 3: Implement.** `resolveSurface` reads the parameter and returns it when it is in `APP_SURFACES` and is not `"main"`, else `"main"`. Add `IPC_CHANNELS.appGetPlatform = "app:get-platform"`, the `getPlatform` entry on `DesktopApi.app`, and the preload binding beside `getVersion`. Main's handler goes in Task 2's `registerAppIpc` edit — this task only defines the contract, so `check-types` will still pass with the handler absent (the channel is a string constant, not a compile-time link).

- [x] **Step 4: Run** the same command → PASS, and `bun run check-types` clean.

- [x] **Step 5: Commit** `feat(desktop): three surfaces and a platform on the desktop API`.

---

### Task 2: main — the panel window, and protection for three

**Files:**

- Create: `apps/desktop/src/main/windows/panel-window.ts`, `panel-window.test.ts`
- Modify: `apps/desktop/src/main/index.ts`, `apps/desktop/src/main/ipc/app.ipc.ts`, `apps/desktop/src/main/windows/load-renderer.ts`

**Interfaces:**

```ts
export interface PanelWindow {
  window: BrowserWindow;
  readonly contentProtectionEnabled: boolean;
  show(): void;   // showInactive — the panel never steals focus when it appears
  hide(): void;
  setCaptureVisible(visible: boolean): boolean;
}
export interface RegisterPanelWindowOptions {
  preloadPath: string;
  store: OverlayWindowStateStore;
  icon?: string;
  loadRenderer: (window: BrowserWindow) => void;
  isQuitting: () => boolean;
  /** Where the panel opens the very first time: to the right of the widget. */
  initialBounds: () => { x: number; y: number };
}
export function registerPanelWindow(options: RegisterPanelWindowOptions): PanelWindow;
export const PANEL_DEFAULT_SIZE = { width: 680, height: 760 } as const;
export const PANEL_MIN_SIZE = { width: 360, height: 320 } as const;
```

**Interfaces consumed:** `OverlayWindowStateStore` and `persistBoundsOnChange` from `src/main/overlay/overlay-window-state.ts` / `overlay-window.ts` — both already exported.

- [x] **Step 1: Write the failing test** — `panel-window.test.ts` mirrors the conventions of `session-window-layout.test.ts` (pure assertions, no live Electron). Test only what is pure: `PANEL_DEFAULT_SIZE` and `PANEL_MIN_SIZE` are the values above, and a `firstPanelPosition(widget, workArea, size)` helper places the panel to the right of the widget, clamped into the work area:

```ts
it("opens the panel to the right of the widget", () => {
  expect(firstPanelPosition({ x: 100, y: 200, width: 640, height: 72 },
    { x: 0, y: 0, width: 2560, height: 1400 }, PANEL_DEFAULT_SIZE))
    .toEqual({ x: 752, y: 200 }); // 100 + 640 + 12
});
it("pulls it back inside the work area when it would not fit to the right", () => {
  expect(firstPanelPosition({ x: 1800, y: 40, width: 640, height: 72 },
    { x: 0, y: 0, width: 2560, height: 1400 }, PANEL_DEFAULT_SIZE))
    .toEqual({ x: 1880, y: 40 }); // 2560 - 680
});
it("never places it above the work area's own origin", () => {
  expect(firstPanelPosition({ x: 0, y: 0, width: 640, height: 72 },
    { x: 0, y: 25, width: 1440, height: 875 }, PANEL_DEFAULT_SIZE))
    .toEqual({ x: 652, y: 25 });
});
```

- [x] **Step 2: Run** → FAIL, module not found.

- [x] **Step 3: Implement.** `registerPanelWindow` constructs a `BrowserWindow` with `frame: false`, `transparent: true`, `hasShadow: false`, `fullscreenable: false`, `resizable: true`, `show: false`, `minWidth/minHeight` from `PANEL_MIN_SIZE`, the same `webPreferences` as the other two windows, and `alwaysOnTop` applied through the existing `platformOverlayActions()` so the panel floats over full-screen apps exactly as the widget does. Immediately after construction — before anything else touches the window — `window.setContentProtection(resolveContentProtection({ baseProtectionEnabled, debugCaptureVisible: false }))`. `persistBoundsOnChange(window, store)` with no `shouldPersistSize`, so the panel persists both size and position. `close` hides unless quitting. `show()` is `showInactive()`.

  In `index.ts`: build the panel store (`join(userData, "panel-window.json")`), construct the panel after the widget, and pass `protectedWindows: [mainWindow, widget, panel]` to `registerOverlayIpc`. Add the `app:get-platform` handler to `registerAppIpc`, returning `"mac" | "windows" | "linux"` from `process.platform`.

  In `load-renderer.ts`: the acceptance-marker branch keys off `surface === "widget"` rather than `"session"`.

- [x] **Step 4: Run** `bun run verify` → PASS. Then `cd apps/desktop && bun run build` and confirm the app still launches with the base app visible and no session.

- [x] **Step 5: Commit** `feat(desktop): the panel is its own protected window`.

---

### Task 3: main — the router learns the panel

**Files:**

- Modify: `apps/desktop/src/main/windows/window-router.ts`, `window-router.test.ts`, `apps/desktop/src/main/index.ts`, `apps/desktop/src/main/ipc/session-window.ipc.ts`

**Interfaces:**

```ts
export interface WindowRouterOptions {
  main: RoutedWindow;
  /** The widget: shown for the whole session, never hidden by any action. */
  widget: RoutedWindow;
  /** The panel: shown with the session, and toggled independently while it runs. */
  panel: RoutedWindow;
  /** Test harness only: the widget is the only window, shown at once. */
  widgetOnly?: boolean;
}
export interface WindowRouter {
  isSessionActive(): boolean;
  start(): void;
  onSessionStarted(): void;
  onSessionClosed(): void;
  showBase(): void;
  /** `togglePanel`: flips the panel's visibility. A no-op with no session — there is no panel to show. */
  togglePanel(): void;
  /** Whether the panel is on screen right now, so the renderer can be told what it is. */
  isPanelVisible(): boolean;
  activate(): void;
  /** Which window keyboard moves and click-through act on — the widget, or `null` with no session. */
  widgetTarget(): RoutedWindow | null;
}
```

`toggleVisibility()` and `sessionTarget()` are gone: nothing hides the widget any more, and the only window those two ever acted on was the widget.

- [x] **Step 1: Write the failing tests** — extend `window-router.test.ts`:

```ts
it("shows the widget and the panel when a session starts, and hides both when it ends", () => {
  const r = make(); r.router.onSessionStarted();
  expect(r.widget.isVisible()).toBe(true);
  expect(r.panel.isVisible()).toBe(true);
  expect(r.main.isVisible()).toBe(false);
  r.router.onSessionClosed();
  expect(r.widget.isVisible()).toBe(false);
  expect(r.panel.isVisible()).toBe(false);
  expect(r.main.isVisible()).toBe(true);
});
it("toggles the panel without ever touching the widget", () => {
  const r = make(); r.router.onSessionStarted();
  r.router.togglePanel();
  expect(r.panel.isVisible()).toBe(false);
  expect(r.widget.isVisible()).toBe(true);
  r.router.togglePanel();
  expect(r.panel.isVisible()).toBe(true);
  expect(r.widget.isVisible()).toBe(true);
});
it("does nothing when the panel is toggled with no session", () => {
  const r = make(); r.router.togglePanel();
  expect(r.panel.isVisible()).toBe(false);
  expect(r.main.isVisible()).toBe(false); // start() has not run either
});
it("reopens the session with the panel visible, whatever it was when the last one ended", () => {
  const r = make(); r.router.onSessionStarted(); r.router.togglePanel();
  r.router.onSessionClosed(); r.router.onSessionStarted();
  expect(r.panel.isVisible()).toBe(true);
});
it("keeps the widget the only window under widgetOnly, in every path", () => {
  const r = make({ widgetOnly: true });
  r.router.start(); r.router.showBase(); r.router.activate(); r.router.onSessionClosed();
  expect(r.main.isVisible()).toBe(false);
  expect(r.panel.isVisible()).toBe(false);
  expect(r.widgetTarget()).toBe(r.widget);
});
```

- [x] **Step 2: Run** `bunx vitest run src/main/windows/window-router.test.ts --project main` → FAIL.

- [x] **Step 3: Implement.** Rename `session` to `widget` throughout, add `panel`, and hold `panelVisible` beside `sessionActive`. `onSessionStarted` shows both and resets `panelVisible` to true. `onSessionClosed` hides both. `togglePanel` returns early unless `sessionActive`. Under `widgetOnly` the panel is never shown, exactly as `main` is not.

  In `index.ts`: wire `panel: { show: () => panel.show(), hide: () => panel.hide(), isVisible: () => panel.window.isVisible() }`, and point the `togglePanel` shortcut handler at `router.togglePanel()` instead of the IPC broadcast. `registerSessionWindowIpc` loses `broadcastTogglePanel` — the panel's visibility is now an OS window state, not a renderer state — and keeps `onLayout`, which now only reports the widget's own state.

- [x] **Step 4: Run** `bun run verify` → PASS.

- [x] **Step 5: Commit** `feat(desktop): the router shows, hides and toggles the panel window`.

---

### Task 4: renderer — the panel surface, and the widget loses Ask

**Files:**

- Create: `apps/desktop/src/renderer/src/features/panel-surface/panel-surface.tsx`, `panel-surface.module.css`, `panel-surface.test.tsx`
- Rename: `features/session-surface/` → `features/widget-surface/` (`session-surface.tsx` → `widget-surface.tsx`, with its CSS, test and `use-session-capture.ts`/`use-elapsed.ts`/`use-window-layout.ts`)
- Modify: `apps/desktop/src/renderer/src/app/app.tsx`, `app.test.tsx`, `features/widget/widget.tsx`, `widget.test.tsx`, `features/panel/panel.tsx`, `panel.test.tsx`, `packages/i18n/messages/en.json`, `es.json`

**Interfaces:**

```ts
// WidgetProps — `onAsk` and `panelShortcut` stay; `ask` is gone from the rendered controls.
export interface WidgetProps {
  state: WidgetState; onToggleState(): void;
  paused: boolean; onPause(): void; onResume(): void; onStop(): void;
  elapsed: string; processing: number;
  panelVisible: boolean; onTogglePanel(): void; panelShortcut: string;
  onCapture(): void; onOpenProfile(): void;
}
// PanelProps loses `focusComposerToken` — nothing bumps it once the widget's Ask is gone.
export interface PanelProps {
  tab: PanelTab; onSelectTab(tab: PanelTab): void; onCollapse(): void;
  events: readonly SessionEvent[]; sessionStartedAt: number | null;
  checklist: { done: number; total: number } | null;
}
export function PanelSurface(): JSX.Element;
```

- [x] **Step 1: Write the failing tests**

`panel-surface.test.tsx`: renders the panel with the current session's events and checklist counts; **contains no capture** — assert `captureEngine.start` is never called and that no meter renders:

```ts
it("never starts capture — the widget owns it", async () => {
  const start = vi.spyOn(captureEngine, "start");
  installFakeApi({ currentSession: { sessionId: "s1", profileSlug: "acme" } });
  renderWithProviders(<PanelSurface />);
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  expect(start).not.toHaveBeenCalled();
  expect(screen.queryByRole("meter")).not.toBeInTheDocument();
});
```

`widget.test.tsx`: the collapsed bar renders capture, the panel toggle and expand, **and no button named "Ask"**; the same for the expanded card:

```ts
it("has no Ask button in either state — the composer's Ask is the only one", async () => {
  renderWidget({ state: "collapsed" });
  expect(screen.queryByRole("button", { name: "Ask" })).not.toBeInTheDocument();
  renderWidget({ state: "expanded" });
  expect(screen.queryByRole("button", { name: "Ask" })).not.toBeInTheDocument();
});
```

`app.test.tsx`: `<App surface="panel" />` renders the panel surface and not the widget; `<App surface="widget" />` the reverse.

- [x] **Step 2: Run** `cd apps/desktop && bun run test` → FAIL.

- [x] **Step 3: Implement.** `app.tsx` branches on three surfaces; `panel` renders `<PanelSurface />` inside the same banner shell. `PanelSurface` composes `useSession()`, `useThreadEvents(currentSession?.sessionId ?? null)`, `useProfileSummary` for the checklist counts, and local `tab` state; `onCollapse` calls `window.api.sessionWindow.setLayout`-free — it asks main to hide the window through a new `panel:collapse` channel added in this task (`IPC_CHANNELS.panelCollapse`, handled by `router.togglePanel()`).

  `Widget` drops the Ask button, `onAsk` from its props and `widget.ask` from the catalogs. `Panel` drops `focusComposerToken` and the focus effect; `AskPanel` keeps `placeholder` and loses `composerRef`, and `TextField` keeps `ComponentPropsWithRef` (it is correct regardless).

  Delete `widget-surface.tsx`'s `panel-slot` div and everything that sized the panel inside the widget's window: the surface now renders only `<Widget …>`.

- [x] **Step 4: Run** `bun run verify` → PASS, and `bun run build` then launch: start a session, drag the widget and the panel to different corners, quit, relaunch, start again — both come back where they were left.

- [x] **Step 5: Commit** `feat(desktop): the panel renders in its own window; the widget drops Ask`.

### Task 4b: Ask gets its cutoff from the window that owns capture (added during execution)

Not in the original plan. Task 4's review found that moving the composer into
the panel's window silently broke Ask's capture cutoff: `use-ask.ts` freezes it
from `captureEngine.getSnapshot()`, and `markCutoff()` reads the live VAD frame
index off the capture rigs, which exist only in the window that owns capture.
The panel is a separate renderer whose engine never runs, so every Ask sent
`captureCutoff: null` and `ask-session.ts`'s `if (cutoff && …)` skipped the
whole barrier — Ask stopped waiting for queued and in-flight segments and could
never emit `context-incomplete`, which the spec says stays intact.

The unit suite could not see it: `use-ask.test.ts` mocks `getSnapshot()` to
`isRunning: true`. That is why it passed three gates.

- [x] Main brokers the cutoff from the widget window at activation; the panel
      asks main and passes the answer into `ask()` unchanged, so `use-ask`'s
      freeze-then-ask shape and the barrier are untouched.
- [x] The widget answers for its whole life, replying `null` when it holds no
      run, so a paused or failed capture is answered rather than timed out. The
      500 ms limit now covers only a window that is gone or wedged.
- [x] The regression test that would have caught it: with a session running,
      the cutoff reaching `window.api.ask.ask` is not `null`. Plus the replay
      e2e, which never exercised Ask before, now asserts a non-null brokered
      cutoff mid-session — negative-controlled at 239 live VAD frames.

---

**Block 1 ends:** push, open the PR, and detach the worktree so the branch can be checked out locally.

---

# Block 2 — Shortcuts, symbols and recovery (PR `feat/detached-panel-2-shortcuts`)

Spec "Shortcuts", "Accelerators are written in the running platform's own alphabet", "When a display disappears".

### Task 5: shortcuts — retire, rename, and add

**Files:**

- Modify: `apps/desktop/src/shared/types/shortcuts.ts`, `shortcuts.test.ts`, `apps/desktop/src/main/index.ts`, `apps/desktop/src/main/shortcuts/default-shortcuts.test.ts`, `global-shortcuts.test.ts`, `apps/desktop/src/main/infrastructure/settings-store.test.ts`, `apps/desktop/src/renderer/src/app/app.test.tsx`, `features/settings/settings-page.test.tsx`, `shortcuts-section.test.tsx`, `packages/i18n/messages/en.json`, `es.json`

**Interfaces:**

```ts
export const SHORTCUT_ACTIONS = [
  "moveWidgetUp", "moveWidgetDown", "moveWidgetLeft", "moveWidgetRight",
  "toggleClickThrough", "captureScreenshot",
  "previousAnswer", "nextAnswer", "scrollThreadUp", "scrollThreadDown",
  "togglePanel", "showBaseApp", "gatherWindows",
] as const;
```

`toggleVisibility` is removed. `moveOverlay*` becomes `moveWidget*` with the same accelerators (`Alt+Arrow` on macOS, `Control+Arrow` elsewhere). `togglePanel` takes `CommandOrControl+\` on both platforms — the accelerator `toggleVisibility` frees. `gatherWindows` is `Alt+Shift+G` / `Control+Shift+G`.

- [ ] **Step 1: Write the failing tests** — in `shortcuts.test.ts`: `SHORTCUT_ACTIONS` contains the thirteen above and does not contain `toggleVisibility` or any `moveOverlay*`; `togglePanel`'s definition is `CommandOrControl+\` on both platforms; `gatherWindows` has label/description keys. The existing collision guard stays untouched and must still pass. In `global-shortcuts.test.ts`: `registerGlobalShortcuts` binds thirteen accelerators, and `togglePanel` is registered with `"CommandOrControl+\\"`.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** Edit `SHORTCUT_ACTIONS` and `SHORTCUT_DEFINITIONS`; add `shortcuts.gatherWindows.label` "Bring the windows here" / "Trae las ventanas aquí" and `.description` "Moves the widget and the panel to the screen your cursor is on." / "Mueve el widget y el panel a la pantalla donde está el cursor."; rename the four `shortcuts.moveOverlay*` key pairs to `shortcuts.moveWidget*` keeping their copy; delete `shortcuts.toggleVisibility.*`. In `index.ts`, rename the four move handlers, drop the `toggleVisibility` handler, and add `gatherWindows` (its body lands in Task 7 — until then it is `() => {}` with a comment naming the task, which the reviewer is told to expect).

  `check-types` lists every fixture that must grow or shrink. Fix each honestly; no casts.

- [ ] **Step 4: Run** `bun run verify` → PASS.

- [ ] **Step 5: Commit** `feat(desktop): the shortcut set follows the two session windows`.

---

### Task 6: the accelerator adapter

**Files:**

- Modify: `apps/desktop/src/renderer/src/features/settings/shortcut-accelerator.ts`, `shortcut-accelerator.test.ts`, `features/settings/shortcuts-section.tsx`, `features/widget-surface/widget-surface.tsx`, `features/base/sidebar.tsx`, `apps/desktop/src/renderer/src/app/platform-context.tsx` (new)
- Test: `apps/desktop/src/renderer/src/app/platform-context.test.tsx`

**Interfaces:**

```ts
export function formatAccelerator(accelerator: string, platform: Platform): string;
export function usePlatform(): Platform; // from PlatformProvider, seeded before first paint
```

- [ ] **Step 1: Write the failing tests**

```ts
it("writes macOS accelerators in macOS's own alphabet, with no separators", () => {
  expect(formatAccelerator("CommandOrControl+Shift+\\", "mac")).toBe("⌘⇧\\");
  expect(formatAccelerator("Alt+Up", "mac")).toBe("⌥Up");
  expect(formatAccelerator("CommandOrControl+Return", "mac")).toBe("⌘↩");
});
it("writes Windows and Linux accelerators with their own words and separators", () => {
  expect(formatAccelerator("CommandOrControl+Shift+\\", "windows")).toBe("Ctrl+Shift+\\");
  expect(formatAccelerator("Control+Up", "linux")).toBe("Ctrl+Up");
  expect(formatAccelerator("Alt+Up", "windows")).toBe("Alt+Up");
});
it("never writes Alt on a Mac, for any accelerator in the shipped set", () => {
  for (const d of SHORTCUT_DEFINITIONS) {
    expect(formatAccelerator(d.macAccelerator, "mac")).not.toContain("Alt");
    expect(formatAccelerator(d.macAccelerator, "mac")).not.toContain("Ctrl");
  }
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** Two label maps rather than one:

```ts
const MAC_LABELS: Record<string, string> = {
  CommandOrControl: "⌘", Command: "⌘", Cmd: "⌘",
  Control: "⌃", Ctrl: "⌃", Alt: "⌥", Option: "⌥",
  Shift: "⇧", Meta: "⌘", Super: "⌘", Return: "↩", Enter: "↩",
};
const PC_LABELS: Record<string, string> = {
  CommandOrControl: "Ctrl", Command: "Win", Cmd: "Win",
  Control: "Ctrl", Ctrl: "Ctrl", Alt: "Alt", Option: "Alt",
  Shift: "Shift", Meta: "Win", Super: "Win", Return: "Enter", Enter: "Enter",
};
```

macOS joins with `""`, the others with `"+"`. `PlatformProvider` fetches `window.api.app.getPlatform()` in `main.tsx`'s `bootstrap()` alongside the other pre-paint reads, so no component ever renders the wrong alphabet for a frame. `sidebar.tsx`'s footer reads `usePlatform()` instead of `navigator.platform`.

- [ ] **Step 4: Run** `bun run verify` → PASS. Launch and read the Shortcuts page: every row shows macOS symbols, no "Alt", no "Ctrl/⌘".

- [ ] **Step 5: Commit** `feat(desktop): accelerators are written in the running platform's alphabet`.

---

### Task 7: main — a stranded window comes home

**Files:**

- Create: `apps/desktop/src/main/windows/display-recovery.ts`, `display-recovery.test.ts`
- Modify: `apps/desktop/src/main/index.ts`

**Interfaces:**

```ts
export interface Rect { x: number; y: number; width: number; height: number }
/** True when at least one display's work area overlaps these bounds by `minVisible` pixels in both axes. */
export function isReachable(bounds: Rect, workAreas: readonly Rect[], minVisible?: number): boolean;
/** Where a stranded window goes: centred on the fallback work area, keeping its size. */
export function rehomeBounds(bounds: Rect, fallback: Rect): Rect;
```

- [ ] **Step 1: Write the failing tests**

```ts
const LAPTOP = { x: 0, y: 25, width: 1440, height: 875 };
const EXTERNAL = { x: 1440, y: 0, width: 2560, height: 1440 };

it("calls a window on a connected display reachable", () => {
  expect(isReachable({ x: 1600, y: 100, width: 680, height: 760 }, [LAPTOP, EXTERNAL])).toBe(true);
});
it("calls a window on a display that is gone unreachable", () => {
  expect(isReachable({ x: 1600, y: 100, width: 680, height: 760 }, [LAPTOP])).toBe(false);
});
it("calls a barely-peeking window unreachable, so a sliver is not treated as usable", () => {
  expect(isReachable({ x: 1430, y: 100, width: 680, height: 760 }, [LAPTOP], 80)).toBe(false);
});
it("rehomes a stranded window centred on the fallback, keeping its size", () => {
  expect(rehomeBounds({ x: 1600, y: 100, width: 680, height: 760 }, LAPTOP))
    .toEqual({ x: 380, y: 82, width: 680, height: 760 });
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement** both functions with no Electron import (`minVisible` defaults to 80). In `index.ts`, subscribe to `screen.on("display-removed")` and, for the widget and the panel, rehome any window whose bounds are no longer reachable onto `screen.getPrimaryDisplay().workArea`, persisting the new bounds through the store each already uses. Implement `gatherWindows` in the same edit: move both windows onto the work area of `screen.getDisplayNearestPoint(screen.getCursorScreenPoint())`, the widget keeping its size and the panel keeping its own.

- [ ] **Step 4: Run** `bun run verify` → PASS. Manually, if a second display is available: put the panel on it, unplug it, and confirm the panel reappears on the primary display. If no second display is available, say so rather than claiming the manual check passed.

- [ ] **Step 5: Commit** `feat(desktop): a window on a display that disappears comes home`.

---

### Task 8: e2e and records

**Files:**

- Modify: `apps/desktop/e2e/app.spec.ts`, `capture.spec.ts`, `transcription-replay.spec.ts`, `e2e/overlay-acceptance/helpers.ts`, `docs/progress.md`, `docs/superpowers/specs/2026-09-07-detached-panel-window-design.md`, this plan's checkboxes

- [ ] **Step 1: Update the e2e suites.** Every window lookup that reads `surface=session` becomes `surface=widget`; the replay suite resolves a third window by `surface=panel` and reads the thread, the `engine-status` line and the `[data-speaker="them"]` bubbles from the panel's page. The tab-switch case switches the panel's own tabs. The layout measurement block is deleted with the `panel-slot` it measured — there is no shared surface left to measure, and saying so in a comment is part of this step. `capture.spec.ts` expands the widget in the widget window and asserts both meters reach `data-state="active"`.

- [ ] **Step 2: Run** `bun run verify`, then all four e2e suites, then `pgrep -fl whisper-server` → empty. Report the real numbers for each; a suite that skips is reported as skipped, never as passed.

- [ ] **Step 3: Write the records** — a `docs/progress.md` entry in the shape of the existing ones: why the panel became its own window, what the widget lost and why, the shortcut retirement and rename with the silent-rebinding cost, the accelerator adapter, the display recovery, every gate with its real output, and what is deliberately still not done (Ask without a typed question; the pixel-level content-protection steps that self-skip on this machine, which the third window inherits). Mark the spec implemented with its PR numbers.

- [ ] **Step 4: Commit** `docs: the detached panel window — progress entry, spec marked implemented`.

**Block 2 ends:** push, open the PR, detach the worktree.

---

## Self-review (run by the plan author before handoff)

**Spec coverage.** Three windows → Tasks 1-4. Position, size, persistence → Task 2 (two stores, two files). Display disappearing → Task 7. Focus → Task 4 removes the only cross-window focus path; nothing else in the plan moves focus. Widget controls → Task 4. Shortcuts table → Task 5. Accelerator alphabet → Task 6. Capture ownership → Task 4's `panel-surface.test.tsx`. Content protection for three windows → Task 2. Testing section → Tasks 3, 6, 7, 8. Not-in-scope items are named in Task 8's records step.

**Type consistency.** `AppSurface` (Task 1) is consumed by `load-renderer.ts` (Task 2) and `app.tsx` (Task 4). `Platform` (Task 1) is consumed by `registerAppIpc` (Task 2) and `formatAccelerator` (Task 6). `WindowRouter.togglePanel` (Task 3) is consumed by the `togglePanel` handler (Task 5) and the panel's collapse IPC (Task 4). `SHORTCUT_ACTIONS` (Task 5) is consumed by the collision guard that already exists and by `formatAccelerator`'s shipped-set test (Task 6).

**One deliberate forward reference:** Task 5 leaves `gatherWindows` as an empty handler that Task 7 fills, because the action must exist in the registry before anything can bind it. Task 5's brief says so, and Task 7 completes it.
