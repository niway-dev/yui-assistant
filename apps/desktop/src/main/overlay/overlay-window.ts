import { app, BrowserWindow } from "electron";
import { resolveContentProtection } from "./capture-visibility";
import { shouldEnableContentProtection } from "./content-protection-gate";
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

  const window = new BrowserWindow({
    ...bounds,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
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

  applyPlatformActions(window, platformOverlayActions(process.platform));

  persistBoundsOnChange(window, options.store);

  // Never `show()` here either — the initial presentation follows the same
  // "never steal focus" rule as restore (see `restore()` below). A window
  // that grabs focus the instant a live session starts would be exactly the
  // kind of interruption N3 (reactive, never proactive) rules out.
  window.on("ready-to-show", () => window.showInactive());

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
 */
function persistBoundsOnChange(window: BrowserWindow, store: OverlayWindowStateStore): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedulePersist = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const [width, height] = window.getSize();
      const [x, y] = window.getPosition();
      store.update({ width, height, x, y });
    }, 300);
  };
  window.on("resize", schedulePersist);
  window.on("move", schedulePersist);
}
