# Two-Surface Session Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single tabbed overlay window with two protected surfaces — a base app to configure the call and a session window (widget + panel) that floats over it — so the flow is _base app → Start a session → widget + panel → Stop → base app_.

**Architecture:** The existing overlay window (`src/main/overlay/`) becomes the session window; a new, plain, content-protected main window hosts the base app. Both load the same renderer bundle with a `surface` query parameter, and a small main-process router shows one or the other off the session lifecycle. Capture starts from the session window, which is the window that lives for the call. Per-session settings travel with `session:start` and are stored in `session.json`.

**Tech Stack:** Electron 44.1.1 (pinned), electron-vite, React 19, TypeScript strict, vitest (two projects: `main` in Node, `renderer` in jsdom), Playwright against the built app, bun workspaces, `@invisible-assistant/i18n` (EN + ES).

**Spec:** `docs/superpowers/specs/2026-09-06-two-surface-session-flow-design.md`. Read it first; every task cites the section it implements. Plan 1 of Phase 11 (`docs/specs/2026-09-04-live-transcription-pipeline-design.md`) is the pipeline this shell sits on and is not changed here.

## Global Constraints

- **Every window is content-protected, always** (spec "Architecture"): `setContentProtection` right after construction, through `content-protection-gate.ts`'s decision, on both windows.
- **Clean room (ADR-0002):** never open, list, grep or search `cheating-daddy-cris/`.
- **Renderer never touches Node:** `contextIsolation: true`, `nodeIntegration: false`; every main↔renderer call goes through `IPC_CHANNELS` + `DesktopApi` in `src/shared/types`, exposed by `src/preload/index.ts`, faked by `src/renderer/src/test/fake-api.ts`.
- **`packages/overlay-core` has no `electron` import and no `process.platform` read** (`no-electron-dependency.test.ts` enforces it).
- **Every artifact is English** (code, comments, tests, commits, docs, i18n _keys_); `es.json` values are Spanish product copy.
- **Nothing that is not built may look built:** a control whose backend does not exist renders disabled with the existing "not built yet" copy pattern; the language select offers only "Detect automatically".
- **No restyling:** new CSS modules carry structure only (layout, spacing, states) and use the existing tokens in `src/renderer/src/assets/base.css`; nothing that already renders correctly is restyled.
- **Test discipline:** vitest for units (`cd apps/desktop && bun run test`; `cd packages/overlay-core && bun run test`), `bun run verify` at the repo root before every commit claim, Playwright only against the built app (`cd apps/desktop && bun run build` first).
- **Delivery:** five stacked pull requests, one per block below, each opened when the previous is pushed and targeting its branch. Branch names: `feat/two-surface-1-windows`, `feat/two-surface-2-home`, `feat/two-surface-3-widget`, `feat/two-surface-4-panel`, `feat/two-surface-5-cleanup`. The first stacks on `feat/phase-11-live-transcription-pipeline` (PR #14) until that merges, then on `main`.
- **Commits** end with `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.

---

## File structure (locked decisions)

| Area         | File                                                                                                                                                                | Responsibility                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| shared       | `src/shared/types/surface.ts` (create)                                                                                                                              | `AppSurface`, `resolveSurface(search)`                                             |
| shared       | `src/shared/types/session.ts` (modify)                                                                                                                              | `SessionSettings`, `isSessionSettings`, `CurrentSession` + `startedAt`, `settings` |
| shared       | `src/shared/types/session-window.ts` (create)                                                                                                                       | `WidgetState`, `SessionWindowLayout`, `isSessionWindowLayout`                      |
| shared       | `src/shared/types/ipc.ts`, `electron-api.ts`, `index.ts`, `shortcuts.ts` (modify)                                                                                   | new channels, `DesktopApi` additions, two new shortcut actions                     |
| preload      | `src/preload/index.ts` (modify)                                                                                                                                     | bridge for the additions                                                           |
| overlay-core | `src/session-store.ts` (modify)                                                                                                                                     | `settings?: Record<string, unknown>` on create/metadata                            |
| main         | `src/main/session/session-manager.ts` (modify)                                                                                                                      | `startSession(slug, settings)`, `getCurrentSession()`                              |
| main         | `src/main/ipc/session.ipc.ts` (modify)                                                                                                                              | settings argument, `session:changed` broadcast, `onClosed` hook                    |
| main         | `src/main/windows/load-renderer.ts` (create)                                                                                                                        | one loader for both windows, surface-aware, keeps the acceptance marker            |
| main         | `src/main/windows/main-window.ts` (create)                                                                                                                          | the protected base-app window                                                      |
| main         | `src/main/windows/window-router.ts` (create)                                                                                                                        | which window is visible, off the session lifecycle                                 |
| main         | `src/main/windows/session-window-layout.ts` (create)                                                                                                                | pure size resolution per widget/panel state                                        |
| main         | `src/main/ipc/session-window.ipc.ts` (create)                                                                                                                       | `set-layout` handler, `toggle-panel` broadcast                                     |
| main         | `src/main/overlay/overlay-window.ts`, `overlay-window-state.ts` (modify)                                                                                            | `minSize`, `setSize`, size persistence only while the panel is shown, `defaults`   |
| main         | `src/main/ipc/overlay.ipc.ts`, `src/main/tray.ts`, `src/main/index.ts` (modify)                                                                                     | capture-visible on both windows, tray shows the base app, composition              |
| renderer     | `src/main.tsx`, `src/app/app.tsx` (modify)                                                                                                                          | surface parameter → `BaseApp` or `SessionSurface`                                  |
| renderer     | `src/features/session/session-context.tsx` (modify)                                                                                                                 | follows `session:changed`; `start(slug, settings)`                                 |
| renderer     | `src/features/session-surface/session-surface.tsx`, `use-session-capture.ts`, `use-elapsed.ts`, `use-window-layout.ts` (create)                                     | the session window's root: capture ownership, pause, timer, layout                 |
| renderer     | `src/features/base/base-app.tsx`, `sidebar.tsx` (create)                                                                                                            | sidebar navigation for the main window                                             |
| renderer     | `src/features/home/home-page.tsx`, `use-session-draft.ts` (create)                                                                                                  | "Start a session" with per-session settings                                        |
| renderer     | `src/features/shortcuts/shortcuts-page.tsx` (create)                                                                                                                | the shortcuts section as its own page                                              |
| renderer     | `src/features/widget/widget.tsx`, `use-profile-summary.ts`, `use-display-label.ts` (create)                                                                         | collapsed/expanded widget                                                          |
| renderer     | `src/features/panel/panel.tsx`, `thread-tab.tsx`, `engine-status-line.tsx` (create)                                                                                 | tabs, Thread live, composer                                                        |
| renderer     | `src/features/shell/*`, `src/features/capture/capture-panel*`, `src/features/thread/live-thread-panel*`, `src/features/session/session-controls*` (delete, Block 5) | the old shell                                                                      |
| i18n         | `packages/i18n/messages/en.json`, `es.json` (modify)                                                                                                                | new namespaces `home`, `widget`, `panel`, `nav.shortcuts`, shortcut keys           |
| e2e          | `e2e/overlay-acceptance/helpers.ts`, `e2e/app.spec.ts`, `e2e/capture.spec.ts`, `e2e/transcription-replay.spec.ts` (modify)                                          | two windows; the new flow                                                          |
| docs         | `docs/progress.md`, `docs/execution-plan.md` (modify)                                                                                                               | records                                                                            |

---

# Block 1 — Two protected windows and the lifecycle (PR `feat/two-surface-1-windows`)

Spec "Architecture" (windows, one renderer bundle, lifecycle, shortcuts), "Data flow". At the end of this block: Start a session hides the base app and shows a session window whose only content is a status line and a Stop button; Stop reverses it; capture runs from the session window; both windows are invisible to capture. The old tab shell stays in the main window until Block 5.

### Task 1: Shared contracts — surface, session settings, session-window layout, channels

**Files:**

- Create: `apps/desktop/src/shared/types/surface.ts`, `apps/desktop/src/shared/types/session-window.ts`
- Modify: `apps/desktop/src/shared/types/session.ts`, `ipc.ts`, `electron-api.ts`, `index.ts`; `apps/desktop/src/preload/index.ts`; `apps/desktop/src/renderer/src/test/fake-api.ts`
- Test: `apps/desktop/src/shared/types/surface.test.ts`, `apps/desktop/src/shared/types/session.test.ts`

**Interfaces (produced, verbatim):**

`surface.ts`:

```ts
export const APP_SURFACES = ["main", "session"] as const;
export type AppSurface = (typeof APP_SURFACES)[number];

/** Which surface a window renders, from its own URL — `?surface=session` for the session window, anything else is the base app. */
export function resolveSurface(search: string): AppSurface {
  return new URLSearchParams(search).get("surface") === "session" ? "session" : "main";
}
```

`session-window.ts`:

```ts
export const WIDGET_STATES = ["collapsed", "expanded"] as const;
export type WidgetState = (typeof WIDGET_STATES)[number];

/** What the session window is showing — the renderer reports it, main sizes the window to fit (spec "Sizing"). */
export interface SessionWindowLayout {
  widget: WidgetState;
  panel: boolean;
}

export function isSessionWindowLayout(value: unknown): value is SessionWindowLayout {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    (WIDGET_STATES as readonly string[]).includes(v["widget"] as string) &&
    typeof v["panel"] === "boolean"
  );
}
```

`session.ts` additions (keep the existing re-exports and `SessionDigestFinishedPayload`):

```ts
import { isAudioMode, type AudioMode } from "./capture";
import { isReasoningMode, isTranscriptionMode, type ReasoningMode, type TranscriptionMode } from "./settings";

/** This session's own copy of the capture and engine choices (spec "Per-session settings versus defaults"). Seeded from `AppSettings` on Home, never written back. */
export interface SessionSettings {
  audioMode: AudioMode;
  captureDisplayId: string | null;
  transcriptionMode: TranscriptionMode;
  reasoningMode: ReasoningMode;
}

export function isSessionSettings(value: unknown): value is SessionSettings {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isAudioMode(v["audioMode"]) &&
    (v["captureDisplayId"] === null || typeof v["captureDisplayId"] === "string") &&
    isTranscriptionMode(v["transcriptionMode"]) &&
    isReasoningMode(v["reasoningMode"])
  );
}

export interface CurrentSession {
  sessionId: string;
  profileSlug: string;
  /** Epoch ms; the widget's timer counts from here. */
  startedAt: number;
  settings: SessionSettings;
}
```

Check `settings.ts` exports `isTranscriptionMode`/`isReasoningMode`; if only the constant arrays exist, add the two guards there in the same style as `isAudioMode`.

`ipc.ts` additions inside `IPC_CHANNELS`:

```ts
  /** main -> all windows: the current session changed (started or closed) — the session window's provider follows it without a remount. */
  sessionChanged: "session:changed",
  /** renderer (session window) -> main: what the session window is showing, so main can size it (spec "Sizing"). */
  sessionWindowSetLayout: "session-window:set-layout",
  /** main -> session window: the `togglePanel` shortcut fired. */
  sessionWindowTogglePanel: "session-window:toggle-panel",
  /** renderer -> main: bring the base app forward without ending the session. */
  appShowBase: "app:show-base",
```

`electron-api.ts` changes:

```ts
  app: {
    getVersion(): Promise<string>;
    /** Shows the main window during a session without ending it (spec "Window lifecycle"). */
    showBase(): Promise<void>;
  };
  // in `session`:
    /** `settings` omitted → main uses the global defaults (older callers and tests). */
    start(profileSlug: string, settings?: SessionSettings): Promise<{ sessionId: string }>;
    onChanged(listener: (session: CurrentSession | null) => void): () => void;
  // new namespace:
  sessionWindow: {
    setLayout(layout: SessionWindowLayout): Promise<void>;
    onTogglePanel(listener: () => void): () => void;
  };
```

Preload: follow the file's existing listener-wrapping pattern for `onChanged`/`onTogglePanel`; `start` passes both arguments (`ipcRenderer.invoke(IPC_CHANNELS.sessionStart, profileSlug, settings)`).

Fake API: `initial.currentSession` becomes `Partial<CurrentSession> & { sessionId: string; profileSlug: string }` and is completed with `startedAt: 1_700_000_000_000` and `settings: { audioMode: "both", captureDisplayId: null, transcriptionMode: "local-whisper", reasoningMode: "gemini" }` so every existing test keeps its two-field seed; `session.start` records `(profileSlug, settings)` in `state.sessionStarts: Array<{ profileSlug; settings? }>`, sets `currentSession` with those defaults, and calls every `onChanged` listener; `session.close` sets `null` and calls them; `state.emitSessionChanged(session)` is exposed; `sessionWindow.setLayout` records `state.layouts: SessionWindowLayout[]`; `onTogglePanel` keeps a listener set with `state.emitTogglePanel()`; `app.showBase` records `state.showBaseCalls`.

- [x] **Step 1: Write the failing tests**

`surface.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { resolveSurface } from "./surface";

describe("resolveSurface", () => {
  it("is session only for ?surface=session", () => {
    expect(resolveSurface("?surface=session")).toBe("session");
    expect(resolveSurface("?surface=main")).toBe("main");
    expect(resolveSurface("")).toBe("main");
    expect(resolveSurface("?surface=other")).toBe("main");
  });
});
```

`session.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { isSessionSettings } from "./session";
import { isSessionWindowLayout } from "./session-window";

describe("isSessionSettings", () => {
  it("accepts a complete settings object and rejects a wrong mode", () => {
    expect(isSessionSettings({ audioMode: "both", captureDisplayId: null, transcriptionMode: "local-whisper", reasoningMode: "gemini" })).toBe(true);
    expect(isSessionSettings({ audioMode: "stereo", captureDisplayId: null, transcriptionMode: "local-whisper", reasoningMode: "gemini" })).toBe(false);
    expect(isSessionSettings(null)).toBe(false);
  });
});

describe("isSessionWindowLayout", () => {
  it("accepts the two widget states with a boolean panel", () => {
    expect(isSessionWindowLayout({ widget: "collapsed", panel: true })).toBe(true);
    expect(isSessionWindowLayout({ widget: "wide", panel: true })).toBe(false);
    expect(isSessionWindowLayout({ widget: "expanded" })).toBe(false);
  });
});
```

- [x] **Step 2: Run** `cd apps/desktop && bunx vitest run surface session.test` → FAIL (modules/guards missing).
- [x] **Step 3: Implement** the files above; re-export from `index.ts` (`APP_SURFACES`, `resolveSurface`, `WIDGET_STATES`, `isSessionWindowLayout`, `isSessionSettings` as values; `AppSurface`, `WidgetState`, `SessionWindowLayout`, `SessionSettings` as types).
- [x] **Step 4: Run** `cd apps/desktop && bun run check-types && bun run test` → PASS (existing renderer tests compile against the extended fake).
- [x] **Step 5: Commit** `feat(desktop): surface, per-session settings and session-window contracts`.

---

### Task 2: overlay-core — sessions carry their settings

Spec "Per-session settings versus defaults".

**Files:**

- Modify: `packages/overlay-core/src/session-store.ts` (`CreateSessionInput`, `SessionMetadata`, `createSession`)
- Test: `packages/overlay-core/src/session-store.test.ts`

**Interfaces:**

- Produces: `CreateSessionInput.settings?: Record<string, unknown>`; `SessionMetadata.settings?: Record<string, unknown>` — opaque to this package (the app's per-session settings; the app validates them on read). Absent on sessions written before this field existed.

- [x] **Step 1: Write the failing test** (append to `session-store.test.ts`, using its existing temp-dir helpers)

```ts
describe("session settings (two-surface flow)", () => {
  it("stores the settings object on session.json and reads it back; absent when not given", async () => {
    const withSettings = await createSession(root, { profileSlug: "p", settings: { audioMode: "both", captureDisplayId: null } });
    expect((await readSessionMetadata(root, withSettings.sessionId)).settings).toEqual({ audioMode: "both", captureDisplayId: null });
    const without = await createSession(root, { profileSlug: "p" });
    expect((await readSessionMetadata(root, without.sessionId)).settings).toBeUndefined();
  });
});
```

- [x] **Step 2: Run** `cd packages/overlay-core && bunx vitest run session-store` → FAIL.
- [x] **Step 3: Implement:** add the optional field to both interfaces with the doc comment above; in `createSession` copy `input.settings` onto the metadata only when defined (`...(input.settings ? { settings: input.settings } : {})`).
- [x] **Step 4: Run** `cd packages/overlay-core && bun run test` → PASS.
- [x] **Step 5: Commit** `feat(overlay-core): session metadata carries an opaque per-session settings object`.

---

### Task 3: main — session start takes settings, `session:changed` is broadcast

Spec "Per-session settings versus defaults", "Data flow".

**Files:**

- Modify: `apps/desktop/src/main/session/session-manager.ts`, `apps/desktop/src/main/ipc/session.ipc.ts`, `apps/desktop/src/renderer/src/features/session/session-context.tsx`
- Test: `apps/desktop/src/main/session/session-manager.test.ts`, `apps/desktop/src/main/ipc/session.ipc.test.ts`, `apps/desktop/src/renderer/src/features/session/session-context.test.ts`

**Interfaces:**

- Produces:

```ts
// session-manager.ts
export interface SessionManagerDeps { /* existing */ defaultSettings: () => SessionSettings }
startSession(profileSlug: string, settings?: SessionSettings): Promise<{ sessionId: string }>;
/** The full current session for the renderer — settings resolved: the session's own, else the defaults. */
getCurrentSession(): CurrentSession | null;
// session.ipc.ts
export interface RegisterSessionIpcOptions { /* existing */ onClosed?: (sessionId: string) => void }
```

- [x] **Step 1: Write the failing tests**

`session-manager.test.ts` (in the existing describe, using its `new SessionManager({...})` pattern; every existing construction gains `defaultSettings: () => DEFAULTS` where `const DEFAULTS: SessionSettings = { audioMode: "both", captureDisplayId: null, transcriptionMode: "local-whisper", reasoningMode: "gemini" }`):

```ts
it("startSession stores the given settings and getCurrentSession returns them with startedAt", async () => {
  const manager = new SessionManager({ ...deps, defaultSettings: () => DEFAULTS });
  const { sessionId } = await manager.startSession("p", { ...DEFAULTS, audioMode: "microphone" });
  const current = manager.getCurrentSession();
  expect(current).toMatchObject({ sessionId, profileSlug: "p", settings: { audioMode: "microphone" } });
  expect(typeof current?.startedAt).toBe("number");
  expect((await readSessionMetadata(sessionsRoot, sessionId)).settings).toMatchObject({ audioMode: "microphone" });
});

it("falls back to the defaults when a session was started without settings", async () => {
  const manager = new SessionManager({ ...deps, defaultSettings: () => DEFAULTS });
  await manager.startSession("p");
  expect(manager.getCurrentSession()?.settings).toEqual(DEFAULTS);
});
```

`session.ipc.test.ts` (same `vi.mock("electron")`/`invoke`/`sentTo` helpers as the other IPC tests):

```ts
it("session:start forwards settings and broadcasts session:changed; close broadcasts null and fires onClosed after the close", async () => {
  const calls: string[] = [];
  registerSessionIpc({ sessionsRoot, sessionManager, onClosed: (id) => calls.push(`closed:${id}`) });
  const { sessionId } = await invoke(IPC_CHANNELS.sessionStart, "p", { ...DEFAULTS, audioMode: "system" });
  expect(sessionManager.getCurrentSession()?.settings.audioMode).toBe("system");
  expect(sentTo).toContainEqual({ channel: IPC_CHANNELS.sessionChanged, payload: expect.objectContaining({ sessionId }) });
  await invoke(IPC_CHANNELS.sessionClose);
  expect(sentTo).toContainEqual({ channel: IPC_CHANNELS.sessionChanged, payload: null });
  expect(calls).toEqual([`closed:${sessionId}`]);
});

it("session:start rejects malformed settings", async () => {
  registerSessionIpc({ sessionsRoot, sessionManager });
  await expect(invoke(IPC_CHANNELS.sessionStart, "p", { audioMode: "loud" })).rejects.toThrow(/settings/);
});
```

`session-context.test.ts`:

```ts
it("follows session:changed broadcasts from main without a remount", async () => {
  const state = installFakeApi();
  const { result } = renderHook(() => useSession(), { wrapper: SessionProvider });
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => state.emitSessionChanged({ sessionId: "s2", profileSlug: "p", startedAt: 1, settings: state.currentSession!.settings }));
  expect(result.current.currentSession?.sessionId).toBe("s2");
  act(() => state.emitSessionChanged(null));
  expect(result.current.currentSession).toBeNull();
});

it("start passes the session settings through", async () => {
  const state = installFakeApi();
  const { result } = renderHook(() => useSession(), { wrapper: SessionProvider });
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(() => result.current.start("p", { ...state.currentSession!.settings, audioMode: "system" }));
  expect(state.sessionStarts.at(-1)).toMatchObject({ profileSlug: "p", settings: { audioMode: "system" } });
});
```

(`installFakeApi()` with no `currentSession` must still expose default `settings` through a `state.defaultSessionSettings` value if `state.currentSession` is null — add that to the fake in this task; use it in the tests above instead of `state.currentSession!.settings`.)

- [x] **Step 2: Run** the three suites → FAIL.
- [x] **Step 3: Implement**

`session-manager.ts`: add `defaultSettings` to deps; `startSession(profileSlug, settings?)` passes `settings` to `createSession` when given; `getCurrentSession()` returns `null` or `{ sessionId, profileSlug, startedAt: this.current.startedAt, settings: isSessionSettings(this.current.settings) ? this.current.settings : this.deps.defaultSettings() }`. Keep `getCurrentSessionId`/`getCurrentProfileSlug`.

`session.ipc.ts`: the `sessionGetCurrent` handler returns `sessionManager.getCurrentSession()`; `sessionStart` accepts `(rawProfileSlug, rawSettings)` — `rawSettings` must be `undefined` or pass `isSessionSettings`, else `throw new Error("session:start expects a SessionSettings object or nothing")`; after `startSession` and `onStarted`, broadcast `IPC_CHANNELS.sessionChanged` with `sessionManager.getCurrentSession()` to every window (add a `broadcast` helper like `transcription.ipc.ts` has); `sessionClose` broadcasts `null` after `closeSession()` and then calls `options.onClosed?.(sessionId)`.

`session-context.tsx`: subscribe to `window.api.session.onChanged(setCurrentSession)` in an effect (unsubscribe on cleanup); `start(profileSlug, settings?)` forwards both; keep setting `currentSession` from the start result only when the broadcast has not already arrived (simplest: rely on the broadcast, and after `start` resolves call `setCurrentSession(await window.api.session.getCurrent())`).

`index.ts`: pass `defaultSettings: () => { const s = settings.get(); return { audioMode: s.audioMode, captureDisplayId: s.captureDisplayId, transcriptionMode: s.transcriptionMode, reasoningMode: s.reasoningMode }; }` to `SessionManager` (a `sessionSettingsFrom(settings: AppSettings): SessionSettings` helper in `session-manager.ts`, exported and reused by Home in Block 2).

- [x] **Step 4: Run** `cd apps/desktop && bun run check-types && bun run test` → PASS.
- [x] **Step 5: Commit** `feat(desktop): sessions start with their own settings; main broadcasts session:changed`.

---

### Task 4: main — one renderer loader and the protected main window

Spec "Two windows, both protected", "One renderer bundle, two surfaces".

**Files:**

- Create: `apps/desktop/src/main/windows/load-renderer.ts`, `apps/desktop/src/main/windows/main-window.ts`
- Modify: `apps/desktop/src/main/overlay/overlay-window-state.ts` (constructor `defaults`), `apps/desktop/src/main/overlay/overlay-window.ts` (`minSize`, `setSize`, `shouldPersistSize`)
- Test: `apps/desktop/src/main/windows/load-renderer.test.ts`, `apps/desktop/src/main/overlay/overlay-window-state.test.ts` (extend)

**Interfaces:**

```ts
// load-renderer.ts
export interface RendererTarget { loadURL(url: string): Promise<void>; loadFile(path: string, options?: { query?: Record<string, string> }): Promise<void> }
export interface LoadRendererOptions { surface: AppSurface; isDev: boolean; devServerUrl: string | undefined; rendererIndexPath: string; acceptanceMarkerColor?: string | undefined }
/** Decides what a window loads: the acceptance marker page (test-only, session surface only), the dev server URL with `?surface=`, or the built index with the same query. */
export function loadRenderer(target: RendererTarget, options: LoadRendererOptions): void;

// main-window.ts
export interface MainWindow { readonly window: BrowserWindow; readonly contentProtectionEnabled: boolean; setCaptureVisible(visible: boolean): boolean; show(): void; hide(): void }
export interface RegisterMainWindowOptions { preloadPath: string; store: OverlayWindowStateStore; icon?: string; loadRenderer: (window: BrowserWindow) => void; isQuitting: () => boolean }
export function registerMainWindow(options: RegisterMainWindowOptions): MainWindow;

// overlay-window-state.ts
constructor(filePath: string, defaults: OverlayWindowBounds = DEFAULT_BOUNDS)
// overlay-window.ts
export interface RegisterOverlayWindowOptions { /* existing */ minSize?: { width: number; height: number }; shouldPersistSize?: () => boolean }
export interface OverlayWindow { /* existing */ setSize(size: { width: number; height: number }, resizable: boolean): void }
```

- [x] **Step 1: Write the failing tests**

`load-renderer.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";
import { loadRenderer } from "./load-renderer";

const target = () => ({ loadURL: vi.fn(async () => {}), loadFile: vi.fn(async () => {}) });

describe("loadRenderer", () => {
  it("loads the dev server with the surface query in dev", () => {
    const t = target();
    loadRenderer(t, { surface: "session", isDev: true, devServerUrl: "http://localhost:5173", rendererIndexPath: "/out/index.html" });
    expect(t.loadURL).toHaveBeenCalledWith("http://localhost:5173/?surface=session");
  });
  it("loads the built index with the surface query otherwise", () => {
    const t = target();
    loadRenderer(t, { surface: "main", isDev: false, devServerUrl: undefined, rendererIndexPath: "/out/index.html" });
    expect(t.loadFile).toHaveBeenCalledWith("/out/index.html", { query: { surface: "main" } });
  });
  it("paints the acceptance marker only on the session surface", () => {
    const s = target();
    loadRenderer(s, { surface: "session", isDev: false, devServerUrl: undefined, rendererIndexPath: "/x", acceptanceMarkerColor: "#ff0000" });
    expect(String(s.loadURL.mock.calls[0]![0])).toMatch(/^data:text\/html,.*%23ff0000/);
    const m = target();
    loadRenderer(m, { surface: "main", isDev: false, devServerUrl: undefined, rendererIndexPath: "/x", acceptanceMarkerColor: "#ff0000" });
    expect(m.loadFile).toHaveBeenCalled();
  });
});
```

`overlay-window-state.test.ts` (append): a store constructed with `defaults: { width: 1100, height: 760 }` returns those when no file exists, and still enforces `MIN_WINDOW_SIZE`.

- [x] **Step 2: Run** `cd apps/desktop && bunx vitest run load-renderer overlay-window-state` → FAIL.
- [x] **Step 3: Implement**

`load-renderer.ts` — the body of today's `loadOverlayRenderer` in `index.ts`, generalised: the `setWindowOpenHandler` external-URL denial stays in `index.ts`'s adapter (it needs `shell`); this function only chooses the URL. For the dev URL, build it with `new URL(devServerUrl)` and `url.searchParams.set("surface", surface)`.

`main-window.ts`:

```ts
import { app, BrowserWindow } from "electron";
import { resolveContentProtection } from "../overlay/capture-visibility";
import { shouldEnableContentProtection } from "../overlay/content-protection-gate";
import type { OverlayWindowStateStore } from "../overlay/overlay-window-state";

export const MAIN_WINDOW_MIN_SIZE = { width: 720, height: 520 } as const;

/**
 * The base app's window (spec "Two windows, both protected"). Plain on purpose:
 * standard chrome, resizable, normal window level — everything the overlay
 * machinery adds (always-on-top, click-through, keyboard moves) belongs to the
 * session window and nowhere else. The one thing it shares with that window is
 * the load-bearing call right after construction: every window of this app is
 * invisible to screen capture, through the same gate.
 */
export function registerMainWindow(options: RegisterMainWindowOptions): MainWindow {
  const bounds = options.store.get();
  const window = new BrowserWindow({
    ...bounds,
    minWidth: MAIN_WINDOW_MIN_SIZE.width,
    minHeight: MAIN_WINDOW_MIN_SIZE.height,
    show: false,
    title: "Invisible Assistant",
    autoHideMenuBar: true,
    ...(process.platform === "linux" && options.icon ? { icon: options.icon } : {}),
    webPreferences: { preload: options.preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  const baseProtectionEnabled = shouldEnableContentProtection({ isPackaged: app.isPackaged });
  let debugCaptureVisible = false;
  let contentProtectionEnabled = resolveContentProtection({ baseProtectionEnabled, debugCaptureVisible });
  window.setContentProtection(contentProtectionEnabled);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const persist = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const [width, height] = window.getSize();
      const [x, y] = window.getPosition();
      options.store.update({ width, height, x, y });
    }, 300);
  };
  window.on("resize", persist);
  window.on("move", persist);
  window.on("close", (event) => {
    if (options.isQuitting()) return;
    event.preventDefault();
    window.hide();
  });
  options.loadRenderer(window);

  return {
    window,
    get contentProtectionEnabled() { return contentProtectionEnabled; },
    setCaptureVisible: (visible) => {
      debugCaptureVisible = visible;
      contentProtectionEnabled = resolveContentProtection({ baseProtectionEnabled, debugCaptureVisible });
      window.setContentProtection(contentProtectionEnabled);
      return contentProtectionEnabled;
    },
    // The base app may take focus: showing it is always a deliberate request.
    show: () => window.show(),
    hide: () => window.hide(),
  };
}
```

`overlay-window-state.ts`: constructor takes `defaults`, used by `read()` and `sanitize` fallbacks (thread it through `sanitize(raw, defaults)`).

`overlay-window.ts`: use `options.minSize ?? MIN_WINDOW_SIZE` for `minWidth`/`minHeight`; `persistBoundsOnChange(window, store, shouldPersistSize)` writes `{ x, y }` merged with the store's current size when `shouldPersistSize()` is false (`store.update({ ...store.get(), x, y })`) and the full bounds when true; add `setSize: ({ width, height }, resizable) => { window.setResizable(resizable); window.setSize(width, height, false); }`.

- [x] **Step 4: Run** `cd apps/desktop && bun run check-types && bun run test` → PASS.
- [x] **Step 5: Commit** `feat(desktop): surface-aware renderer loader and a protected main window`.

---

### Task 5: main — the window router

Spec "Window lifecycle", "Shortcuts" (targets by state).

**Files:**

- Create: `apps/desktop/src/main/windows/window-router.ts`
- Test: `apps/desktop/src/main/windows/window-router.test.ts`

**Interfaces:**

```ts
export interface RoutedWindow { show(): void; hide(): void; isVisible(): boolean }
export interface WindowRouterOptions {
  main: RoutedWindow;
  /** `show` must be the overlay's `restore()` (never steals focus). */
  session: RoutedWindow;
  /** Test harness only (`OVERLAY_ACCEPTANCE_MARKER_COLOR`): the session window is the only window, shown at once. */
  sessionOnly?: boolean;
}
export interface WindowRouter {
  isSessionActive(): boolean;
  /** Called at launch, after both windows exist. */
  start(): void;
  onSessionStarted(): void;
  onSessionClosed(): void;
  /** The profile chevron and the `showBaseApp` shortcut: the base app comes forward, the session keeps running. */
  showBase(): void;
  /** The `toggleVisibility` shortcut: acts on the session window during a session, the main window otherwise. */
  toggleVisibility(): void;
  /** Dock/tray "bring it forward": the window for the current state, always shown. */
  activate(): void;
  /** Which window keyboard moves / click-through act on right now — `null` when there is no session. */
  sessionTarget(): RoutedWindow | null;
}
export function createWindowRouter(options: WindowRouterOptions): WindowRouter;
```

- [x] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";
import { createWindowRouter } from "./window-router";

function fakeWindow() {
  const w = { visible: false, show: () => { w.visible = true; }, hide: () => { w.visible = false; }, isVisible: () => w.visible };
  return w;
}

describe("window router", () => {
  it("start shows the main window only", () => {
    const main = fakeWindow(), session = fakeWindow();
    createWindowRouter({ main, session }).start();
    expect([main.visible, session.visible]).toEqual([true, false]);
  });
  it("a session hides main and shows the session window; closing reverses it", () => {
    const main = fakeWindow(), session = fakeWindow();
    const r = createWindowRouter({ main, session }); r.start();
    r.onSessionStarted();
    expect([main.visible, session.visible, r.isSessionActive()]).toEqual([false, true, true]);
    r.onSessionClosed();
    expect([main.visible, session.visible, r.isSessionActive()]).toEqual([true, false, false]);
  });
  it("showBase brings main forward without touching the session window", () => {
    const main = fakeWindow(), session = fakeWindow();
    const r = createWindowRouter({ main, session }); r.start(); r.onSessionStarted();
    r.showBase();
    expect([main.visible, session.visible]).toEqual([true, true]);
  });
  it("toggleVisibility targets the session window during a session and main otherwise", () => {
    const main = fakeWindow(), session = fakeWindow();
    const r = createWindowRouter({ main, session }); r.start();
    r.toggleVisibility(); expect(main.visible).toBe(false);
    r.toggleVisibility(); expect(main.visible).toBe(true);
    r.onSessionStarted();
    r.toggleVisibility(); expect(session.visible).toBe(false);
    expect(r.sessionTarget()).toBe(session);
  });
  it("sessionOnly shows the session window at start and never main", () => {
    const main = fakeWindow(), session = fakeWindow();
    createWindowRouter({ main, session, sessionOnly: true }).start();
    expect([main.visible, session.visible]).toEqual([false, true]);
  });
  it("sessionTarget is null without a session; activate shows the right window", () => {
    const main = fakeWindow(), session = fakeWindow();
    const r = createWindowRouter({ main, session }); r.start();
    expect(r.sessionTarget()).toBeNull();
    main.hide(); r.activate(); expect(main.visible).toBe(true);
    r.onSessionStarted(); session.hide(); r.activate(); expect(session.visible).toBe(true);
  });
});
```

- [x] **Step 2: Run** → FAIL. **Step 3: Implement** the router as a closure over `sessionActive` and the two windows, exactly the semantics the tests pin. **Step 4: Run** → PASS.
- [x] **Step 5: Commit** `feat(desktop): window router — which surface is visible follows the session lifecycle`.

---

### Task 6: main — compose the two windows; renderer renders by surface; capture moves to the session window

Spec "Two windows", "One renderer bundle", "Window lifecycle", "Shortcuts", "Data flow".

**Files:**

- Create: `apps/desktop/src/main/ipc/session-window.ipc.ts`, `apps/desktop/src/renderer/src/features/session-surface/session-surface.tsx`, `apps/desktop/src/renderer/src/features/session-surface/use-session-capture.ts`
- Modify: `apps/desktop/src/main/index.ts`, `apps/desktop/src/main/ipc/overlay.ipc.ts`, `apps/desktop/src/main/tray.ts`, `apps/desktop/src/renderer/src/main.tsx`, `apps/desktop/src/renderer/src/app/app.tsx`, `apps/desktop/src/renderer/src/features/session/session-controls.tsx`, `apps/desktop/src/renderer/src/test/render.tsx`
- Test: `apps/desktop/src/main/ipc/session-window.ipc.test.ts`, `apps/desktop/src/renderer/src/features/session-surface/use-session-capture.test.ts`, `apps/desktop/src/renderer/src/app/app.test.tsx` (extend), `session-controls.test.tsx` (adjust)

**Interfaces:**

```ts
// session-window.ipc.ts
export interface SessionWindowIpc { broadcastTogglePanel(): void }
export function registerSessionWindowIpc(options: { onLayout: (layout: SessionWindowLayout) => void; getSessionWindow: () => BrowserWindow | null }): SessionWindowIpc;
// overlay.ipc.ts
export interface ProtectedWindow { readonly contentProtectionEnabled: boolean; setCaptureVisible(visible: boolean): boolean }
export function registerOverlayIpc(options: { session: OverlayWindow; protectedWindows: readonly ProtectedWindow[] }): OverlayIpc;
// tray.ts
createTray(params: { showApp: () => void; getSettings; onLocaleChange; onQuit })   // replaces `window`
// use-session-capture.ts
export interface SessionCapture { paused: boolean; pause(): void; resume(): Promise<void>; stop(): Promise<void> }
/** Owns capture for the session window (spec "Data flow"): starts it when a session is current, using the session's own settings. */
export function useSessionCapture(): SessionCapture;
// app.tsx
export function App({ surface }: { surface: AppSurface })
// render.tsx
renderWithProviders(ui, settings?, captureVisible?, clickThrough?, shortcuts?, shortcutStatus?)   // unchanged signature; SessionSurface tests render their component directly
```

- [x] **Step 1: Write the failing tests**

`session-window.ipc.test.ts` (same electron mock helpers): `session-window:set-layout` with a valid layout calls `onLayout`; an invalid payload rejects with `/layout/`; `broadcastTogglePanel` sends `session-window:toggle-panel` to the window `getSessionWindow` returns and nothing when it returns `null`.

`use-session-capture.test.ts`:

```ts
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { SessionProvider } from "@renderer/features/session/session-context";
import { useSessionCapture } from "./use-session-capture";

afterEach(() => { vi.restoreAllMocks(); captureEngine.stop(); });

describe("useSessionCapture", () => {
  it("starts capture with the session's own settings and run id once a session is current", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p", settings: { audioMode: "microphone", captureDisplayId: "7", transcriptionMode: "local-whisper", reasoningMode: "gemini" } },
      transcriptionState: { status: "ready", engineRunId: "run-1" },
    });
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue();
    renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await waitFor(() => expect(start).toHaveBeenCalledWith({ audioMode: "microphone", captureDisplayId: "7", session: { sessionId: "s1", engineRunId: "run-1" } }));
    void state;
  });

  it("pause stops capture, resume restarts it, stop stops capture then closes the session", async () => {
    const state = installFakeApi({ currentSession: { sessionId: "s1", profileSlug: "p" }, transcriptionState: { status: "ready", engineRunId: "run-1" } });
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue();
    const stop = vi.spyOn(captureEngine, "stop");
    const { result } = renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    act(() => result.current.pause());
    expect(stop).toHaveBeenCalledTimes(1); expect(result.current.paused).toBe(true);
    await act(() => result.current.resume());
    expect(start).toHaveBeenCalledTimes(2); expect(result.current.paused).toBe(false);
    await act(() => result.current.stop());
    expect(stop).toHaveBeenCalledTimes(2);
    expect(state.currentSession).toBeNull();
  });

  it("does nothing without a session", async () => {
    installFakeApi();
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue();
    renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await new Promise((r) => setTimeout(r, 0));
    expect(start).not.toHaveBeenCalled();
  });
});
```

`app.test.tsx` (append): `renderWithProviders(<App surface="session" />)` shows the element with `data-testid="session-surface"` and no navigation; `surface="main"` shows the existing tab navigation and no session surface.

`session-controls.test.tsx`: the two cases that asserted `captureEngine.start`/`stop` calls from the controls are updated to assert they are **not** called anymore (capture now belongs to the session window); the Start/Close IPC assertions stay.

- [x] **Step 2: Run** `cd apps/desktop && bunx vitest run session-window.ipc use-session-capture app.test session-controls` → FAIL.
- [x] **Step 3: Implement**

`use-session-capture.ts`: the logic lifted from `SessionControls.handleStart`/`handleClose` — in an effect keyed on `currentSession?.sessionId`, when a session is current and capture is not `paused`, read `window.api.transcription.getState()` and call `captureEngine.start({ audioMode: currentSession.settings.audioMode, captureDisplayId: currentSession.settings.captureDisplayId, session: engineRunId ? { sessionId, engineRunId } : null })` (restarting a standalone run first, as the controls did); `pause` = `captureEngine.stop()` + `paused = true`; `resume` = the same start + `paused = false`; `stop` = `captureEngine.stop()` then `close()` from `useSession()`. When `currentSession` becomes `null`, `captureEngine.stop()`.

`session-surface.tsx` (Block 1's placeholder — Block 3 replaces its body):

```tsx
export function SessionSurface() {
  const t = useTranslations();
  const { currentSession } = useSession();
  const capture = useSessionCapture();
  return (
    <section data-testid="session-surface" className={styles.surface}>
      <p role="status">{currentSession ? t("session.activeLabel", { profileSlug: currentSession.profileSlug }) : t("transcription.stopped")}</p>
      <Button type="button" variant="secondary" disabled={!currentSession} onClick={() => void capture.stop()}>{t("session.closeButton")}</Button>
    </section>
  );
}
```

`session-controls.tsx`: `handleStart` becomes `await start(effectiveSlug)` only; `handleClose` becomes `await close()` only; remove the `captureEngine` and `useSettings` imports.

`app.tsx`: takes `{ surface }`; the banners stay for both; `surface === "session"` renders `<SessionSurface />` inside `styles.shell` and returns early (no header, no nav, no onboarding); otherwise the existing shell.

`main.tsx`: `const surface = resolveSurface(window.location.search)` and `<App surface={surface} />`.

`overlay.ipc.ts`: `setCaptureVisible` applies to every `protectedWindows` entry and reports the session window's resulting state; `get` reads the session window's; click-through stays on `session`.

`tray.ts`: `showApp()` replaces the direct `window.show(); window.focus()`.

`session-window.ipc.ts`: the two handlers/broadcast per the interface, validating with `isSessionWindowLayout`.

`index.ts` — the composition, in this order after `registerAskIpc`:

```ts
  const mainWindowState = new OverlayWindowStateStore(join(userData, "main-window.json"), { width: 1100, height: 760 });
  const acceptanceMarkerColor = process.env["OVERLAY_ACCEPTANCE_MARKER_COLOR"];
  const loadFor = (surface: AppSurface) => (window: BrowserWindow): void => {
    window.webContents.setWindowOpenHandler(({ url }) => { void shell.openExternal(url); return { action: "deny" }; });
    loadRenderer(window, { surface, isDev: is.dev, devServerUrl: process.env["ELECTRON_RENDERER_URL"], rendererIndexPath: join(__dirname, "../renderer/index.html"), acceptanceMarkerColor });
  };
  // Created first so Playwright's `firstWindow()` — and `app.spec.ts` — keep meaning the base app.
  const mainWindow = registerMainWindow({ preloadPath, store: mainWindowState, ...(process.platform === "linux" ? { icon } : {}), loadRenderer: loadFor("main"), isQuitting: () => quitting });
  const overlay = registerOverlayWindow({ preloadPath, store: overlayWindowState, ...(process.platform === "linux" ? { icon } : {}), loadRenderer: loadFor("session"), isQuitting: () => quitting, minSize: { width: 320, height: 56 }, shouldPersistSize: () => sessionLayout.panel });
  let sessionLayout: SessionWindowLayout = { widget: "collapsed", panel: true };
  const router = createWindowRouter({
    main: { show: () => mainWindow.show(), hide: () => mainWindow.hide(), isVisible: () => mainWindow.window.isVisible() },
    session: { show: () => overlay.restore(), hide: () => overlay.hide(), isVisible: () => overlay.window.isVisible() },
    sessionOnly: Boolean(acceptanceMarkerColor),
  });
  const overlayIpc = registerOverlayIpc({ session: overlay, protectedWindows: [mainWindow, overlay] });
  const sessionWindowIpc = registerSessionWindowIpc({ onLayout: (layout) => { sessionLayout = layout; /* sizing lands in Block 3 */ }, getSessionWindow: () => overlay.window });
  ipcMain.handle(IPC_CHANNELS.appShowBase, () => router.showBase());   // or inside registerAppIpc — pass `router.showBase` to it
```

Remove the `ready-to-show → showInactive()` from `overlay-window.ts` (the router decides when the session window appears) and instead call `router.start()` once both windows have loaded (`Promise.all` of the two `ready-to-show` events, then `router.start()`); the main window's `ready-to-show` shows it only through the router.

`registerSessionIpc` gains `onStarted: (id) => { transcriptionService.start(id); router.onSessionStarted(); }` and `onClosed: () => router.onSessionClosed()`. Shortcut handlers: `moveOverlay*`/`toggleClickThrough` act on `router.sessionTarget()` (no-op when `null`), `toggleVisibility: () => router.toggleVisibility()`. `app.on("activate")` → `router.activate()`. Tray `showApp: () => router.showBase()`. Delete `loadOverlayRenderer`.

- [x] **Step 4: Run** `cd apps/desktop && bun run check-types && bun run test` → PASS. Then `bun run build && ./node_modules/.bin/electron out/main/index.js`: the base app opens (tabs still there); Start session → it hides and the session window appears with the status line and the Close button; Close → the base app returns. `bun run test:e2e` → 1 passed (main is the first window). `bun run test:e2e:overlay`: expected to fail until Task 7 adjusts its helpers — run it and record.
- [x] **Step 5: Commit** `feat(desktop): two protected windows routed by the session lifecycle; capture owned by the session window`.

---

### Task 7: e2e — two windows in the harnesses; the replay test starts from the base app

Spec "Testing" (end to end).

**Files:**

- Modify: `apps/desktop/e2e/overlay-acceptance/helpers.ts`, `apps/desktop/e2e/transcription-replay.spec.ts`, `apps/desktop/e2e/capture.spec.ts`

- [x] **Step 1: `helpers.ts`** — every `BrowserWindow.getAllWindows()[0]` becomes a lookup of the session window: `BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("surface=session")) ?? BrowserWindow.getAllWindows()[0]` (in acceptance-marker mode the session window is a `data:` URL, so the fallback keeps the harness working when it is the only visible window; assert in `launchOverlayApp` that exactly one window is visible).
- [x] **Step 2: `transcription-replay.spec.ts`** — after "Start session" the assertions run against the **session window's page**: `const sessionPage = await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=session") })` (or find it among `app.windows()`), and the tab-switch case becomes: from the base app window (`page`), click Settings then Overlay while the session page keeps receiving bubbles — the base app being hidden does not matter to Playwright. The engine-run-id and child-gone checks are unchanged.
- [x] **Step 3: `capture.spec.ts`** — unchanged in this block (the capture card still exists in the main window); confirm it passes.
- [x] **Step 4: Run** `cd apps/desktop && bun run test:e2e && bun run test:e2e:overlay && bun run test:e2e:transcription && bun run test:e2e:capture` → 1 / 4 (+2 skipped) / 1 / 1 passed.
- [x] **Step 5: Commit** `test(desktop): e2e harnesses address the session window; replay test drives the two-window flow`.

**Execution note (Step 2, decided during Block 1):** the bubble and `engine-status`
assertions stayed on the base app's page. `SessionSurface` is a placeholder until Block 3,
so that DOM does not exist on the session window yet; the session page is asserted only on
its status line, which proves the two-window start flow. Block 3 moves the rest. `app.spec.ts`
also joined this task: `firstWindow()` resolves on CDP attach order rather than window
creation order, so both specs now wait for the window whose URL carries `surface=main`.

**Block 1 ends:** push `feat/two-surface-1-windows`, open PR 1 as ready for review, targeting `feat/phase-11-live-transcription-pipeline` (or `main` once #14 is merged). Then branch `feat/two-surface-2-home` from it.

---

# Block 2 — The base app: sidebar and Home (PR `feat/two-surface-2-home`)

Spec "The base app". At the end: the main window has the sidebar, Home starts a session with this session's settings, the old Overlay tab is still reachable from the sidebar (removed in Block 5).

### Task 8: Sidebar and the base app frame

**Files:**

- Create: `apps/desktop/src/renderer/src/features/base/base-app.tsx`, `sidebar.tsx`, `base.module.css`, `apps/desktop/src/renderer/src/features/shortcuts/shortcuts-page.tsx`
- Modify: `apps/desktop/src/renderer/src/app/app.tsx`, `packages/i18n/messages/en.json`, `es.json`
- Test: `apps/desktop/src/renderer/src/features/base/base-app.test.tsx`

**Interfaces:**

```ts
export const BASE_PAGES = ["home", "profiles", "history", "settings", "shortcuts", "overlay"] as const;   // "overlay" removed in Block 5
export type BasePage = (typeof BASE_PAGES)[number];
export function BaseApp({ onReplayOnboarding }: { onReplayOnboarding: () => void })
export function Sidebar({ page, onNavigate, counts }: { page: BasePage; onNavigate: (page: BasePage) => void; counts: { profiles: number; history: number } })
```

i18n `nav`: add `shortcuts: "Shortcuts"` / `"Atajos"`. `base`: `permissionsGranted: "Mic and screen granted"` / `"Micrófono y pantalla concedidos"`, `permissionsMissing: "Permissions missing"` / `"Faltan permisos"`, `versionLine: "{version} · {platform}"` (both).

- [x] **Step 1: Write the failing test** — `base-app.test.tsx` renders `<BaseApp onReplayOnboarding={() => {}} />` with `installFakeApi({ profiles: [two], sessionHistory: [three] })`: the sidebar lists Home, Profiles (badge 2), History (badge 3), Settings, Shortcuts; Home is `aria-current="page"` by default; clicking Shortcuts renders the shortcuts section's heading; the footer shows the permission summary from `permissions.check()` and the version line.
- [x] **Step 2: Run** → FAIL. **Step 3: Implement** — `BaseApp` holds `page` state, renders `<Sidebar>` and the page (`HomePage` is a placeholder card until Task 9: title `home.title`, one Start disabled); `ShortcutsPage` wraps the existing `ShortcutsSection` in a `Card`; the footer reads `permissions.check()` once and `app.getVersion()`; `app.tsx`'s main branch renders `<BaseApp onReplayOnboarding={...} />` in place of the header/nav/content block (the banners and onboarding stay in `App`). CSS: a two-column grid (`sidebar` fixed width, `main` scrolls), nothing else.
- [x] **Step 4: Run** `cd apps/desktop && bun run test && cd ../../packages/i18n && bun run test` → PASS. **Step 5: Commit** `feat(desktop): base app with a sidebar; Shortcuts as its own page`.

---

### Task 9: Home — "Start a session" with this session's settings

Spec "Home — Start a session.", "Per-session settings versus defaults".

**Files:**

- Create: `apps/desktop/src/renderer/src/features/home/home-page.tsx`, `use-session-draft.ts`, `home.module.css`
- Modify: `apps/desktop/src/renderer/src/features/base/base-app.tsx` (mount it), `packages/i18n/messages/en.json`, `es.json`
- Test: `apps/desktop/src/renderer/src/features/home/home-page.test.tsx`, `use-session-draft.test.ts`

**Interfaces:**

```ts
/** The per-session copy of the defaults, edited in place and never written back (spec). */
export interface SessionDraft { settings: SessionSettings; profileSlug: string; setProfileSlug(slug: string): void; setAudioMode(mode: AudioMode): void; setCaptureDisplayId(id: string | null): void }
export function useSessionDraft(): SessionDraft;
export function HomePage()
```

i18n `home` (EN / ES): `eyebrow` "Ready when you are" / "Cuando quieras"; `title` "Start a session." / "Inicia una sesión."; `description` "Nothing is captured or written to disk until you press start. These are this session's settings — change them here and they hold for this call only." / "No se captura ni se guarda nada hasta que pulses iniciar. Estos son los ajustes de esta sesión: cámbialos aquí y valen solo para esta llamada."; `runsOn` "Runs on" / "Se ejecuta en"; `thisMac` "This Mac" / "Este Mac"; `cloud` "Cloud, your keys" / "Nube, tus claves"; `cloudHint` "Faster and sharper. Audio and screenshots go to the provider you hold keys for." / "Más rápido y preciso. El audio y las capturas van al proveedor cuyas claves tienes."; `notBuilt` "Not built yet" / "Aún no disponible"; `profile` "Profile" / "Perfil"; `profileSummary` "{documents} documents · {items} checklist items sent with every question" / "{documents} documentos · {items} elementos de la lista se envían con cada pregunta"; `transcriptModel` "Transcript model" / "Modelo de transcripción"; `transcriptModelHint` "Turns both voices into the thread." / "Convierte ambas voces en el hilo."; `answerModel` "Answer model" / "Modelo de respuesta"; `answerModelHint` "Answers what you ask, from your material." / "Responde lo que preguntas, a partir de tu material."; `captureTitle` "Capture, from your defaults" / "Captura, según tus valores por defecto"; `changeDefaults` "Change defaults" / "Cambiar valores por defecto"; `audio` "Audio" / "Audio"; `screen` "Screen to capture" / "Pantalla a capturar"; `language` "Spoken language" / "Idioma hablado"; `languageHint` "Left automatic — the model reads code-switching better than a forced language." / "En automático: el modelo entiende mejor los cambios de idioma que uno forzado."; `languageAuto` "Detect automatically" / "Detectar automáticamente"; `start` "Start session" / "Iniciar sesión"; `starting` "Preparing…" / "Preparando…"; `needProfile` "Choose a profile to start" / "Elige un perfil para empezar".

- [x] **Step 1: Write the failing tests**

`use-session-draft.test.ts`: seeded from `renderWithProviders`' settings (`audioMode: "both"`); `setAudioMode("system")` changes the draft and **does not** call `window.api.settings.update` (assert the fake's `settingsUpdates`/spy is untouched); `profileSlug` defaults to the first profile from `useProfiles()`.

`home-page.test.tsx` (with `installFakeApi({ profiles: [{ slug: "acme", name: "Acme — renewal call" }], displays: [{ id: "7", label: "Display 2 — Dell U2723", isPrimary: false, width: 2560, height: 1440 }] })` — add a `displays` seed to the fake's `capture.listDisplays` if missing):

- renders the eyebrow, title and description;
- "This Mac" is selected and enabled; "Cloud, your keys" is disabled and carries the `home.notBuilt` text;
- the transcript model select has "Local Whisper" enabled and "Gemini Live · streaming" disabled; the answer model select has the Gemini option enabled and the local option disabled;
- the profile select shows "Acme — renewal call" and the summary line with the counts from `profiles.get`;
- the audio segmented control switches the draft; the screen select lists the display; the language select has exactly one option, "Detect automatically";
- with no profiles, Start is disabled and `home.needProfile` is shown;
- pressing Start calls `session.start("acme", { audioMode: <draft>, captureDisplayId: "7", transcriptionMode: "local-whisper", reasoningMode: "gemini" })` and shows `home.starting` while pending.

- [x] **Step 2: Run** → FAIL. **Step 3: Implement** — `useSessionDraft` seeds `useState` from `useSettings().settings` (mapped through the same `sessionSettingsFrom` shape as main — copy the four fields; do not import main code) and from `useProfiles()`; `HomePage` renders the rows in the spec's order with the existing `Select`/`Button` components and a small local `Segmented` (three buttons with `aria-pressed`); disabled options use `<option disabled>` and the `home.notBuilt` suffix; the profile summary calls `profiles.get(slug)` and counts `notes.length` and the checklist's bullet lines (`text.split("\n").filter((l) => l.trim().length > 0).length`); Start calls `useSession().start(profileSlug, settings)` and disables itself while `loading`. `BaseApp` mounts it for `page === "home"`.
- [x] **Step 4: Run** `cd apps/desktop && bun run test && cd ../../packages/i18n && bun run test` → PASS. Build and run: Home shows the rows; Start opens the session window. **Step 5: Commit** `feat(desktop): Home starts a session with this session's own settings`.

**Block 2 ends:** push, open PR 2 targeting `feat/two-surface-1-windows`. Branch `feat/two-surface-3-widget`.

---

# Block 3 — The widget (PR `feat/two-surface-3-widget`)

Spec "Widget — collapsed", "Widget — expanded", "Pause and Stop", "Sizing".

### Task 10: main — session window sizing from the reported layout

**Files:**

- Create: `apps/desktop/src/main/windows/session-window-layout.ts`
- Modify: `apps/desktop/src/main/index.ts` (the `onLayout` handler), `apps/desktop/src/main/overlay/overlay-window-state.ts` (nothing new — the persisted `width`/`height` are now the panel size by construction of Task 4's `shouldPersistSize`)
- Test: `apps/desktop/src/main/windows/session-window-layout.test.ts`

**Interfaces:**

```ts
export const SESSION_WINDOW_SIZES = {
  collapsed: { width: 640, height: 72 },
  expanded: { width: 400, height: 560 },
  panelDefault: { width: 680, height: 760 },
} as const;
export interface ResolvedSessionWindowSize { width: number; height: number; resizable: boolean }
/** Panel shown → the person's own panel size (or the default), resizable; panel hidden → the widget's fixed size, not resizable. */
export function resolveSessionWindowSize(layout: SessionWindowLayout, storedPanelSize: { width: number; height: number } | undefined): ResolvedSessionWindowSize;
```

- [x] **Step 1: Write the failing test** — four cases: collapsed/no panel → `{ 640, 72, resizable: false }`; expanded/no panel → `{ 400, 560, false }`; panel with a stored size → that size, `true`; panel without → `panelDefault`, `true`; a stored size below `MIN_WINDOW_SIZE` is raised to the floor.
- [x] **Step 2: Run** → FAIL. **Step 3: Implement**; in `index.ts`'s `onLayout`: `sessionLayout = layout; const size = resolveSessionWindowSize(layout, overlayWindowState.get()); overlay.setSize(size, size.resizable);`.
- [x] **Step 4: Run** → PASS. **Step 5: Commit** `feat(desktop): the session window is sized from the widget and panel state`.

---

### Task 11: renderer — the widget, both states, with the session surface's hooks

**Carried forward from Block 1 (Task 7):** once the widget and its thread render in the
session window, move the `data-speaker="them"` bubble assertions and the `engine-status`
check in `e2e/transcription-replay.spec.ts` from the base app's page onto `sessionPage`,
which that spec already resolves.

**Files:**

- Create: `apps/desktop/src/renderer/src/features/widget/widget.tsx`, `widget.module.css`, `use-profile-summary.ts`, `use-display-label.ts`, `apps/desktop/src/renderer/src/features/session-surface/use-elapsed.ts`, `use-window-layout.ts`
- Modify: `apps/desktop/src/renderer/src/features/session-surface/session-surface.tsx`, `packages/i18n/messages/en.json`, `es.json`
- Test: `widget.test.tsx`, `use-elapsed.test.ts`, `use-window-layout.test.ts`

**Interfaces:**

```ts
// use-elapsed.ts — "10:04", frozen while paused
export function useElapsed(startedAt: number | null, paused: boolean): string;
// use-window-layout.ts — the one place the session window's layout lives; reports every change to main and follows the toggle-panel shortcut
export interface WindowLayoutState { layout: SessionWindowLayout; setWidget(state: WidgetState): void; toggleWidget(): void; setPanel(visible: boolean): void; togglePanel(): void }
export function useWindowLayout(initial?: SessionWindowLayout): WindowLayoutState;
// widget.tsx
export interface WidgetProps {
  state: WidgetState; onToggleState(): void;
  paused: boolean; onPause(): void; onResume(): void; onStop(): void;
  elapsed: string; processing: number;
  panelVisible: boolean; onTogglePanel(): void; panelShortcut: string;
  onAsk(): void; onCapture(): void; onOpenProfile(): void;
}
export function Widget(props: WidgetProps)
```

i18n `widget` (EN / ES): `pause` "Pause"/"Pausar", `resume` "Resume"/"Reanudar", `stop` "Stop"/"Detener", `stopPending` "Stop ({count} processing)"/"Detener ({count} en proceso)", `stopWarning` "Unfinished transcription will be discarded."/"La transcripción pendiente se descartará.", `ask` "Ask"/"Preguntar", `capture` "Capture"/"Capturar", `expand` "Expand"/"Expandir", `collapse` "Collapse"/"Contraer", `showPanel` "Show the panel"/"Mostrar el panel", `hidePanel` "Hide the panel"/"Ocultar el panel", `profile` "Profile"/"Perfil", `profileSummary` "{documents} documents · {items} items"/"{documents} documentos · {items} elementos", `openProfile` "Open profile"/"Abrir perfil", `channelsBoth` "Both channels"/"Ambos canales", `channelsMic` "Microphone"/"Micrófono", `channelsSystem` "System"/"Sistema", `display` "Display"/"Pantalla", `primaryDisplay` "Primary display"/"Pantalla principal", `me` "ME"/"ME", `call` "CALL"/"CALL", `paused` "Paused"/"En pausa".

- [x] **Step 1: Write the failing tests**

`use-elapsed.test.ts` (fake timers): starts at "00:00" for `startedAt = now`, reads "01:05" after 65 s, and stops advancing while `paused` is true then resumes without jumping.

`use-window-layout.test.ts`: every change calls `sessionWindow.setLayout` with the new layout (assert `state.layouts`); `state.emitTogglePanel()` flips `panel`.

`widget.test.tsx` (render `Widget` with a props harness): collapsed shows exactly the bar's controls (drag handle, pause, stop, timer, Ask, capture, panel toggle, expand) and none of the expanded rows; expanded shows the profile block (name + summary + open button), the timer with the channel mode, the `ME`/`CALL` meters, the display row, Ask/Capture, and the hide-panel button with the shortcut; `onPause`/`onResume` toggle by `paused`; Stop reads `widget.stopPending` with the count and shows `widget.stopWarning` when `processing > 0`; every callback fires.

- [x] **Step 2: Run** → FAIL. **Step 3: Implement**

`use-elapsed`: `setInterval` of 1 000 ms while not paused, accumulating paused time so the display freezes; format `mm:ss` (hours roll into minutes).

`use-window-layout`: `useState(initial ?? { widget: "collapsed", panel: true })`, an effect that calls `window.api.sessionWindow.setLayout(layout)` on every change, an effect subscribing to `onTogglePanel`.

`Widget`: one component, `state === "collapsed"` renders the bar; `"expanded"` renders the card. Meters reuse `<Meter>` from `features/capture/meter.tsx` with `useCapture()`'s `captureState`/`micLevel`/`systemLevel` (labels `widget.me`/`widget.call`). `use-profile-summary(slug)` calls `profiles.get` and returns `{ name, documents, items }`; `use-display-label(captureDisplayId)` calls `capture.listDisplays()` and returns the matching label or `widget.primaryDisplay`. The drag handle is a `div` with `-webkit-app-region: drag` in the CSS module (the only place that property appears; every button inside has `no-drag`).

`session-surface.tsx`: composes `useSessionCapture`, `useElapsed(currentSession?.startedAt ?? null, capture.paused)`, `useWindowLayout()`, `useTranscriptionState()` (for `processing`), and renders `<Widget …>` above a placeholder `<div data-testid="panel-slot" hidden={!layout.panel} />` (the panel lands in Block 4). `onAsk` sets the panel visible (Block 4 focuses the composer); `onCapture` calls `window.api.thread.captureScreenshot()`; `onOpenProfile` calls `window.api.app.showBase()`; `onStop` calls `capture.stop()`.

- [x] **Step 4: Run** `cd apps/desktop && bun run test && cd ../../packages/i18n && bun run test` → PASS. Build and run: Start from Home → the collapsed bar; expand → the card with live meters and the timer; Pause freezes the timer and the meters go idle; Stop returns to Home. **Step 5: Commit** `feat(desktop): the session widget — collapsed bar and expanded card, pause, timer, meters`.

**Block 3 ends:** push, open PR 3 targeting PR 2's branch. Branch `feat/two-surface-4-panel`.

---

# Block 4 — The panel (PR `feat/two-surface-4-panel`)

Spec "Panel", "Shortcuts" (`togglePanel`, `showBaseApp`).

### Task 12: renderer — the panel: tabs, Thread live, composer

**Files:**

- Create: `apps/desktop/src/renderer/src/features/panel/panel.tsx`, `panel.module.css`, `thread-tab.tsx`, `engine-status-line.tsx` (moved from `live-thread-panel.tsx`, verbatim, exported)
- Modify: `apps/desktop/src/renderer/src/features/session-surface/session-surface.tsx`, `apps/desktop/src/renderer/src/features/thread/live-thread-panel.tsx` (import the moved status line), `apps/desktop/src/renderer/src/features/ask/ask-panel.tsx` (accept a `composerRef`/`autoFocus` prop), `packages/i18n/messages/en.json`, `es.json`
- Test: `panel.test.tsx`, `thread-tab.test.tsx`

**Interfaces:**

```ts
export const PANEL_TABS = ["answers", "thread", "checklist"] as const;
export type PanelTab = (typeof PANEL_TABS)[number];
export interface PanelProps { tab: PanelTab; onSelectTab(tab: PanelTab): void; onCollapse(): void; events: readonly SessionEvent[]; sessionStartedAt: number | null; checklist: { done: number; total: number } | null; focusComposerToken: number }
export function Panel(props: PanelProps)
export function ThreadTab({ events, sessionStartedAt }: { events: readonly SessionEvent[]; sessionStartedAt: number | null })
```

i18n `panel` (EN / ES): `answers` "Answers"/"Respuestas", `thread` "Thread"/"Hilo", `checklist` "Checklist"/"Lista", `collapse` "Hide the panel"/"Ocultar el panel", `sessionStarted` "{time} · session started"/"{time} · sesión iniciada", `comingSoon` "This tab is coming in the next update."/"Esta pestaña llega en la próxima actualización.", `composerPlaceholder` "Ask about the call, your notes, or the screen"/"Pregunta sobre la llamada, tus notas o la pantalla", `capture` "Capture"/"Capturar".

- [ ] **Step 1: Write the failing tests**

`thread-tab.test.tsx`: renders the `panel.sessionStarted` divider with the formatted time first, then the same rows `ThreadView` renders for the given events (reuse `test-thread-render.tsx`'s fixtures), and the engine status line with `data-testid="engine-status"`.

`panel.test.tsx`: the three tabs render with `role="tab"`, the Answers badge equals the number of `ask` events, the Checklist badge reads `done/total` from the prop; selecting Answers or Checklist shows `panel.comingSoon`; the composer is the existing `AskPanel` (its placeholder text is `panel.composerPlaceholder`) with a Capture button that calls `thread.captureScreenshot`; a change of `focusComposerToken` focuses the composer's textbox.

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** — `Panel` is a header (drag handle, tab buttons with `aria-selected`, collapse button), the body (`ThreadTab` or the `comingSoon` paragraph), and the footer (`AskPanel` with the new placeholder prop and a Capture button next to it). `ThreadTab` renders the divider, `<EngineStatusLine />`, `<ThreadView>` with the `onNavigate` subscription lifted from `LiveThreadPanel` (`previousAnswer`/`nextAnswer`/scroll). `session-surface.tsx` replaces the slot with `<Panel>` when `layout.panel`, wiring `events = useThreadEvents(currentSession?.sessionId ?? null)`, `checklist` from `use-profile-summary` (extend it to return `{ done: 0, total: items }` — done stays 0 until the Checklist tab exists), and a `focusComposerToken` counter bumped by the widget's Ask. The checklist badge reads `"{done}/{total}"`.
- [ ] **Step 4: Run** `cd apps/desktop && bun run test && cd ../../packages/i18n && bun run test` → PASS. Build and run with the runtime installed: Start → bubbles in the Thread tab under the divider; Ask from the widget focuses the composer; the Ask cutoff choices from Plan 1 still appear when work is pending. **Step 5: Commit** `feat(desktop): the session panel — tabs, live Thread, composer`.

---

### Task 13: shortcuts — `togglePanel` and `showBaseApp`

Spec "Shortcuts".

**Files:**

- Modify: `apps/desktop/src/shared/types/shortcuts.ts`, `apps/desktop/src/main/index.ts`, `packages/i18n/messages/en.json`, `es.json`, `apps/desktop/src/renderer/src/test/render.tsx` (defaults derive from `SHORTCUT_DEFINITIONS`, so nothing to edit — confirm)
- Test: `apps/desktop/src/shared/types/shortcuts.test.ts` (extend), `apps/desktop/src/main/shortcuts/global-shortcuts.test.ts` (extend)

- [ ] **Step 1: Write the failing tests** — `SHORTCUT_ACTIONS` contains `togglePanel` and `showBaseApp`; `SHORTCUT_DEFINITIONS` has entries for both with `macAccelerator: "CommandOrControl+\\"` / `otherAccelerator: "CommandOrControl+\\"` for `togglePanel` and `"CommandOrControl+Shift+H"` (both platforms) for `showBaseApp`, and label/description keys `shortcuts.togglePanel.*` / `shortcuts.showBaseApp.*`; `registerGlobalShortcuts` registers both handlers.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** — add the two actions and definitions; i18n `shortcuts.togglePanel.label` "Show or hide the panel"/"Mostrar u ocultar el panel", `.description` "During a session, toggles the panel under the widget."/"Durante una sesión, muestra u oculta el panel bajo el widget."; `shortcuts.showBaseApp.label` "Show the base app"/"Mostrar la app base", `.description` "Brings the main window forward without ending the session."/"Trae la ventana principal al frente sin terminar la sesión."; `index.ts` handlers: `togglePanel: () => { if (router.isSessionActive()) sessionWindowIpc.broadcastTogglePanel(); }`, `showBaseApp: () => router.showBase()`. The widget's "Hide the panel" button shows the bound accelerator from `useShortcuts()`.
- [ ] **Step 4: Run** `bun run verify` → PASS. **Step 5: Commit** `feat(desktop): togglePanel and showBaseApp shortcuts`.

**Block 4 ends:** push, open PR 4 targeting PR 3's branch. Branch `feat/two-surface-5-cleanup`.

---

# Block 5 — Removal and records (PR `feat/two-surface-5-cleanup`)

Spec "What is reused and what is removed", "Testing", "Delivery".

### Task 14: remove the old shell and rewrite the e2e suites that used it

**Files:**

- Delete: `apps/desktop/src/renderer/src/features/shell/` (all), `features/capture/capture-panel.tsx`, `capture-panel.module.css`, `capture-panel.test.tsx`, `features/thread/live-thread-panel.tsx`, `live-thread-panel.module.css`, `live-thread-panel.test.tsx`, `features/session/session-controls.tsx`, `session-controls.module.css`, `session-controls.test.tsx`, `session-shared-state.test.tsx`
- Modify: `apps/desktop/src/renderer/src/features/base/base-app.tsx` (drop `"overlay"` from `BASE_PAGES`), `apps/desktop/src/renderer/src/app/app.tsx`, `app.test.tsx`, `packages/i18n/messages/en.json`, `es.json` (remove `nav.shell`, `shell.*`, `capture.start/starting/stop/managedBySession`, `session.startButton/closeButton/closePending/closeWarning/activeLabel/startingTranscription` where no longer referenced — grep before deleting each), `apps/desktop/e2e/capture.spec.ts`, `apps/desktop/e2e/transcription-replay.spec.ts`, `apps/desktop/e2e/app.spec.ts`

- [ ] **Step 1: Delete** the files and fix every import (`bun run check-types` lists them). `use-capture.ts` stays (the widget's meters use it). The `session-shared-state` guarantee moves to a new `features/session-surface/session-surface.test.tsx` case: starting from Home (base app render) and the session surface render both read the same `session:changed` broadcast.
- [ ] **Step 2: `capture.spec.ts`** — rewritten as "the meters go live in the widget": onboarding → create a profile → Start session → in the session window, expand the widget → both meters show `data-state="active"`; Stop → back to the base app. `transcription-replay.spec.ts`: the tab-switch case now switches the **panel's** tabs (Answers → Thread) instead of the base app's, and the "capture survives" proof stays on the run id. `app.spec.ts`: unchanged assertions on the main window.
- [ ] **Step 3: Run** `bun run verify` and the four e2e suites → green; `pgrep -fl whisper-server` empty.
- [ ] **Step 4: Commit** `refactor(desktop): remove the tabbed overlay shell and the capture card; e2e follows the two-surface flow`.

---

### Task 15: records

**Files:**

- Modify: `docs/progress.md` (new entry `## Phase 11 — Two-surface session flow`), `docs/execution-plan.md` (note under Phase 11 that the interface moved to two surfaces), `docs/superpowers/specs/2026-09-06-two-surface-session-flow-design.md` (status → implemented, with the PR numbers), this plan's checkboxes

- [ ] **Step 1: Write the progress entry** in the existing entries' shape: the flow, the two windows and why the overlay module became the session window, what was reused/moved/removed, the per-session settings, every gate's command and output, the manual pass (Start from Home → widget → panel → Ask → Stop; second launch; quit mid-session; both windows invisible to a screen recording — record how it was checked), and what is deliberately not done (Answers/Checklist bodies, the richer History, cloud engines, language choice).
- [ ] **Step 2: Run** `bun run verify` → PASS. **Step 3: Commit** `docs: two-surface session flow — progress entry, spec marked implemented`.

**Block 5 ends:** push, open PR 5 targeting PR 4's branch.

---

## Self-review (run by the plan author before handoff)

**Spec coverage.** "Two windows, both protected" → Tasks 4, 6. "One renderer bundle, two surfaces" → Tasks 1, 4, 6. "Window lifecycle" → Tasks 5, 6, 7. "Shortcuts" → Tasks 6 (retargeting), 13 (new actions). "Sidebar" → Task 8. "Home" → Task 9 (every row, enabled/disabled state, per-session settings) with Tasks 2–3 (storage and IPC). "Widget — collapsed/expanded", "Pause and Stop" → Task 11 with Task 6's `useSessionCapture`. "Panel", "Sizing" → Tasks 10, 12. "What is reused and what is removed" → Tasks 12 (moves), 14 (removal). "Data flow" → Tasks 3, 6. "Error handling" → the runtime-missing and permission cases ride on Plan 1's status line (Task 12 places it in the Thread tab) and the widget's meters (Task 11); OS-closed windows → Task 4's `close → hide` and Task 6's router. "Testing" → each task's tests plus Task 7 and Task 14's e2e rewrites. "Delivery" → the five block boundaries.

**Placeholder scan.** No "TBD"/"TODO"/"similar to". The Block 1 `SessionSurface` and the Block 2 `HomePage` placeholders are explicit, minimal, and replaced by named later tasks. The Answers/Checklist "coming soon" bodies are the spec's own non-goal, not a plan placeholder.

**Type consistency.** `CurrentSession` (Task 1) is what `SessionManager.getCurrentSession()` returns (Task 3), what the fake completes (Task 1), and what `useSessionCapture` (Task 6), `useElapsed` (Task 11) and `ThreadTab` (Task 12) read. `SessionWindowLayout` (Task 1) is what `useWindowLayout` reports (Task 11), `registerSessionWindowIpc` validates (Task 6) and `resolveSessionWindowSize` consumes (Task 10). `ProtectedWindow` (Task 6) is satisfied by both `MainWindow` (Task 4) and `OverlayWindow`. `sessionSettingsFrom` (Task 3) is the main-side mapping; Home's draft (Task 9) builds the same four fields on the renderer side without importing it. `RoutedWindow.show` for the session window is the overlay's `restore()`, so the never-steal-focus rule survives the router (Task 6).
