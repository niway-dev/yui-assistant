import { app, BrowserWindow } from "electron";
import { resolveContentProtection } from "../overlay/capture-visibility";
import { shouldEnableContentProtection } from "../overlay/content-protection-gate";
import { persistBoundsOnChange } from "../overlay/overlay-window";
import type { OverlayWindowStateStore } from "../overlay/overlay-window-state";
import {
  platformOverlayActions,
  type PlatformOverlayAction,
} from "../overlay/platform-overlay-actions";

/** The panel's own fixed size the very first time it opens, before it has ever been resized. */
export const PANEL_DEFAULT_SIZE = { width: 680, height: 760 } as const;

/** Floor for the panel's `minWidth`/`minHeight` — its own, smaller than the widget/base app's `MIN_WINDOW_SIZE`, since the panel is a thread view rather than a whole app surface. */
export const PANEL_MIN_SIZE = { width: 360, height: 320 } as const;

/** Horizontal gap left between the widget's right edge and the panel's first position. */
const PLACEMENT_GAP = 12;

export interface PanelWindow {
  readonly window: BrowserWindow;
  /** Same live-getter shape as `OverlayWindow`/`MainWindow` — see their own doc comments for why this reads current state rather than a value captured once. */
  readonly contentProtectionEnabled: boolean;
  /** `showInactive()` — the panel never steals focus when it appears, mirroring `OverlayWindow.restore()`. */
  show(): void;
  hide(): void;
  setCaptureVisible(visible: boolean): boolean;
}

export interface RegisterPanelWindowOptions {
  preloadPath: string;
  store: OverlayWindowStateStore;
  /** Linux only, matching the other two windows' own convention. */
  icon?: string;
  loadRenderer: (window: BrowserWindow) => void;
  isQuitting: () => boolean;
  /** Where the panel opens the very first time: to the right of the widget. */
  initialBounds: () => { x: number; y: number };
}

/**
 * Places the panel to the right of the widget the very first time it opens
 * (spec "Two windows, both protected"), clamped so it never lands outside
 * the given work area — a monitor edge or a widget parked near one must not
 * push the panel off-screen. Pure and Electron-free on purpose: this is the
 * only part of panel window construction that can be unit-tested without a
 * live `BrowserWindow` (`registerPanelWindow` below has none).
 */
export function firstPanelPosition(
  widget: { x: number; y: number; width: number; height: number },
  workArea: { x: number; y: number; width: number; height: number },
  size: { width: number; height: number },
): { x: number; y: number } {
  const maxX = workArea.x + workArea.width - size.width;
  const x = Math.max(workArea.x, Math.min(widget.x + widget.width + PLACEMENT_GAP, maxX));

  const maxY = workArea.y + workArea.height - size.height;
  const y = Math.max(workArea.y, Math.min(widget.y, maxY));

  return { x, y };
}

/**
 * The panel window (spec "Two windows, both protected"): tabs, thread, and
 * composer, placed independently of the widget once it has been moved once.
 * Its own module rather than a branch inside `registerOverlayWindow` — see
 * this task's commit message for why — but every construction choice below
 * mirrors that window exactly: same frameless/transparent/no-shadow/never-
 * fullscreenable shape, the same `webPreferences`, the same protection call
 * immediately after construction, and always-on-top applied through the same
 * `platformOverlayActions()` so the panel floats over full-screen apps
 * exactly as the widget does.
 *
 * `setContentProtection(...)` is called immediately after construction,
 * before any other window method — that ordering is part of the spec's own
 * framing, not incidental (see `overlay-window.ts`'s identical comment at
 * its own call site).
 */
export function registerPanelWindow(options: RegisterPanelWindowOptions): PanelWindow {
  const bounds = options.store.get();
  const initial = bounds.x === undefined || bounds.y === undefined ? options.initialBounds() : {};

  const window = new BrowserWindow({
    ...bounds,
    ...initial,
    minWidth: PANEL_MIN_SIZE.width,
    minHeight: PANEL_MIN_SIZE.height,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    fullscreenable: false,
    resizable: true,
    autoHideMenuBar: true,
    ...(process.platform === "linux" && options.icon ? { icon: options.icon } : {}),
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // The load-bearing call. Immediately after construction; nothing above
  // this line does anything but construct the BrowserWindow object. Same
  // two-piece derivation as the other two windows — `baseProtectionEnabled`
  // fixed for the process's lifetime, `debugCaptureVisible` the one thing
  // `setCaptureVisible` below is allowed to change — never a new path.
  const baseProtectionEnabled = shouldEnableContentProtection({ isPackaged: app.isPackaged });
  let debugCaptureVisible = false;
  let contentProtectionEnabled = resolveContentProtection({
    baseProtectionEnabled,
    debugCaptureVisible,
  });
  window.setContentProtection(contentProtectionEnabled);

  applyPlatformActions(window, platformOverlayActions(process.platform));

  // No `shouldPersistSize`: unlike the widget, the panel always persists
  // both size and position — there is no transient "collapsed" state to
  // protect it from.
  persistBoundsOnChange(window, options.store);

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
    show: () => window.showInactive(),
    hide: () => window.hide(),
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
