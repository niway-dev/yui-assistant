import { app, BrowserWindow, screen } from "electron";
import { resolveContentProtection } from "./capture-visibility";
import { shouldEnableContentProtection } from "./content-protection-gate";
import { computeOverlayMove, type MoveDirection } from "./overlay-move";
import { MIN_WINDOW_SIZE, type OverlayWindowStateStore } from "./overlay-window-state";
import { platformOverlayActions, type PlatformOverlayAction } from "./platform-overlay-actions";

export interface OverlayWindow {
  readonly window: BrowserWindow;
  /**
   * Whether `setContentProtection` is in effect *right now* — false in a
   * dev-only control build (see `content-protection-gate.ts`), or whenever
   * the debug/demo override (`capture-visibility.ts`) has suspended it. Reads
   * live state, not a value captured once at construction — see
   * `setCaptureVisible`.
   */
  readonly contentProtectionEnabled: boolean;
  hide(): void;
  /** Restores visibility without stealing OS focus. Always `showInactive()` — never `show()`/`focus()`. */
  restore(): void;
  /**
   * The debug/demo override (`docs/adr/0008-debug-capture-visibility-toggle.md`):
   * suspends (or restores) content protection on the live window, so its
   * owner can record a demo or a bug report. A no-op, by construction, on a
   * build that could not protect in the first place (`baseProtectionEnabled`
   * is `false`) — there is nothing to suspend. Returns the protection state
   * actually applied afterwards, so callers never have to re-derive it.
   */
  setCaptureVisible(visible: boolean): boolean;
  /**
   * Whether mouse clicks currently pass through this window to whatever sits
   * behind it (`docs/execution-plan.md` Phase 3; `09-reimplementation-reference.md`
   * §8's "Click-through mode"). A live getter, mirroring
   * `contentProtectionEnabled` above — the same shape for the same reason:
   * this can change after construction (`setClickThrough`, below), so a
   * value captured once would go stale.
   */
  readonly clickThroughEnabled: boolean;
  /**
   * The one call site for `setIgnoreMouseEvents` — mirrors `setCaptureVisible`'s
   * shape exactly: single authoritative main-process boolean, one place that
   * ever calls the underlying Electron method. `{ forward: true }` is passed
   * unconditionally (Electron ignores the option when `enabled` is `false`),
   * so there is exactly one call site rather than a branch for on vs. off.
   */
  setClickThrough(enabled: boolean): boolean;
  /**
   * Moves the window by 10% of the primary display's work area in the given
   * direction (`09-reimplementation-reference.md` §8). Persistence is not a
   * separate path: `window.setPosition` fires the same native `move` event a
   * drag does, and `persistBoundsOnChange` (below) already listens for it —
   * a programmatic move and a drag end up going through the exact same
   * `OverlayWindowStateStore.update` call.
   */
  moveBy(direction: MoveDirection): void;
  /**
   * Resizes the window and sets whether it can be resized afterwards — the
   * session window's widget/panel size transitions (spec "Two windows, both
   * protected") use this instead of touching `BrowserWindow` directly, so
   * there is exactly one call site for the underlying Electron calls.
   */
  setSize(size: { width: number; height: number }, resizable: boolean): void;
}

export interface RegisterOverlayWindowOptions {
  preloadPath: string;
  store: OverlayWindowStateStore;
  /** Linux only, matching the Phase 1 shell's own convention — see `platform-overlay-actions.ts` for why macOS/Windows don't need one here. */
  icon?: string;
  loadRenderer: (window: BrowserWindow) => void;
  /**
   * `close` hides rather than quits (background-capable overlay), except
   * during a real app shutdown — mirrors Phase 1's shell exactly, just
   * injected instead of read from a same-file module variable, since window
   * construction now lives in its own module.
   */
  isQuitting: () => boolean;
  /** Floor for `minWidth`/`minHeight` — defaults to `MIN_WINDOW_SIZE` so every existing call site keeps today's behavior. */
  minSize?: { width: number; height: number };
  /**
   * Whether a resize/move should persist full bounds (the default, `undefined`
   * behaves as always-true) or only position — the session window's widget
   * size is transient (spec "Two windows, both protected"), so it persists
   * `{ x, y }` merged onto the store's current size instead of overwriting it.
   */
  shouldPersistSize?: () => boolean;
}

/**
 * The protected, always-on-top overlay window — `docs/execution-plan.md`
 * Phase 2, this repository's highest-risk phase. This is the app's *primary*
 * window from this phase on (see `docs/progress.md`'s Phase 2 entry for why
 * it replaces, rather than supplements, the plain shell window Phase 1
 * created): the product this app ships is an overlay, not a windowed app
 * with an overlay bolted on beside it.
 *
 * `setContentProtection(true)` is called immediately after construction,
 * before any other window method — that ordering is part of the spec's own
 * framing (`09-reimplementation-reference.md` §1), not incidental.
 */
export function registerOverlayWindow(options: RegisterOverlayWindowOptions): OverlayWindow {
  const bounds = options.store.get();
  const minSize = options.minSize ?? MIN_WINDOW_SIZE;

  const window = new BrowserWindow({
    ...bounds,
    minWidth: minSize.width,
    minHeight: minSize.height,
    show: false,
    // The four properties the spec calls out by name (§1): frameless,
    // transparent, no shadow, and never fullscreen-able itself — this window
    // sits *above* whatever else is full-screen, it never becomes the
    // full-screen surface.
    frame: false,
    transparent: true,
    hasShadow: false,
    fullscreenable: false,
    resizable: true,
    autoHideMenuBar: true,
    ...(process.platform === "linux" && options.icon ? { icon: options.icon } : {}),
    webPreferences: {
      preload: options.preloadPath,
      // Same process-boundary rules as Phase 1's shell (docs/execution-plan.md):
      // stated explicitly rather than relied on as Electron's implicit default.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // The load-bearing call. Immediately after construction; nothing above
  // this line does anything but construct the BrowserWindow object.
  //
  // `baseProtectionEnabled` is fixed for the process's lifetime — it answers
  // "can this build protect at all?" (false only in the dev-only control
  // build). `debugCaptureVisible` is the one piece of state `setCaptureVisible`
  // below is allowed to change; `resolveContentProtection` combines the two
  // on every change so the two concerns never have to be re-reasoned about
  // together anywhere else.
  const baseProtectionEnabled = shouldEnableContentProtection({ isPackaged: app.isPackaged });
  let debugCaptureVisible = false;
  let contentProtectionEnabled = resolveContentProtection({
    baseProtectionEnabled,
    debugCaptureVisible,
  });
  window.setContentProtection(contentProtectionEnabled);

  // Click-through: same single-authoritative-boolean shape as content
  // protection above, but its own independent state — the two toggle
  // different Electron behaviours for different reasons and must never be
  // conflated. Starts off; nothing in this phase persists it, matching
  // `CaptureVisibilityState`'s own "always false on launch" reasoning.
  let clickThroughEnabled = false;

  applyPlatformActions(window, platformOverlayActions(process.platform));

  persistBoundsOnChange(window, options.store, options.shouldPersistSize);

  // This window is never shown from here. Which surface is visible follows
  // the session lifecycle now (spec "Window lifecycle"), and that decision
  // belongs to the window router — `src/main/index.ts` waits for both windows
  // to be ready to show and then calls `router.start()`. Whenever the router
  // does show this one it goes through `restore()`, so the "never steal
  // focus" rule (see `restore()` below) still holds: a window that grabbed
  // focus the instant a live session started would be exactly the kind of
  // interruption N3 (reactive, never proactive) rules out.
  window.on("close", (event) => {
    if (options.isQuitting()) return;
    event.preventDefault();
    window.hide();
  });

  options.loadRenderer(window);

  return {
    window,
    get contentProtectionEnabled() {
      return contentProtectionEnabled;
    },
    hide: () => window.hide(),
    restore: () => window.showInactive(),
    setCaptureVisible: (visible: boolean): boolean => {
      debugCaptureVisible = visible;
      contentProtectionEnabled = resolveContentProtection({
        baseProtectionEnabled,
        debugCaptureVisible,
      });
      window.setContentProtection(contentProtectionEnabled);
      return contentProtectionEnabled;
    },
    get clickThroughEnabled() {
      return clickThroughEnabled;
    },
    setClickThrough: (enabled: boolean): boolean => {
      clickThroughEnabled = enabled;
      window.setIgnoreMouseEvents(enabled, { forward: true });
      return clickThroughEnabled;
    },
    moveBy: (direction: MoveDirection): void => {
      const [x, y] = window.getPosition();
      const { workAreaSize } = screen.getPrimaryDisplay();
      const next = computeOverlayMove(direction, { x, y }, workAreaSize);
      window.setPosition(next.x, next.y);
    },
    setSize: (size: { width: number; height: number }, resizable: boolean): void => {
      window.setResizable(resizable);
      window.setSize(size.width, size.height, false);
    },
  };
}

function applyPlatformActions(
  window: BrowserWindow,
  actions: readonly PlatformOverlayAction[],
): void {
  for (const action of actions) {
    switch (action.call) {
      case "setAlwaysOnTop":
        window.setAlwaysOnTop(...action.args);
        break;
      case "setVisibleOnAllWorkspaces":
        window.setVisibleOnAllWorkspaces(...action.args);
        break;
      case "setSkipTaskbar":
        window.setSkipTaskbar(...action.args);
        break;
      case "setHiddenInMissionControl":
        window.setHiddenInMissionControl(...action.args);
        break;
    }
  }
}

/**
 * `resize`/`move` fire many times a second during a drag; a synchronous
 * write-then-rename on every tick would be wasteful, so the last one in a
 * burst wins.
 *
 * Shared by both window kinds this app opens — the overlay/session window
 * (via `registerOverlayWindow`, below) and the base app window
 * (`registerMainWindow` in `../windows/main-window.ts`) — rather than each
 * duplicating the same timer/getSize/getPosition/store.update block.
 *
 * `shouldPersistSize`, when given, gates whether a resize is durable: when it
 * returns `false` (e.g. the session window's widget/panel size, which is
 * transient), only `{ x, y }` is persisted, merged onto the store's current
 * size rather than overwriting it with the transient one. Omitting it (as
 * `registerMainWindow` does) means the full bounds are always persisted —
 * the same as passing a predicate that always returns `true`.
 */
export function persistBoundsOnChange(
  window: BrowserWindow,
  store: OverlayWindowStateStore,
  shouldPersistSize?: () => boolean,
): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedulePersist = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const [x, y] = window.getPosition();
      if (shouldPersistSize && !shouldPersistSize()) {
        store.update({ ...store.get(), x, y });
        return;
      }
      const [width, height] = window.getSize();
      store.update({ width, height, x, y });
    }, 300);
  };
  window.on("resize", schedulePersist);
  window.on("move", schedulePersist);
}
