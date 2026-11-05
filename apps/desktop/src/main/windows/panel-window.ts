import { app, BrowserWindow } from "electron";
import type { RailSide } from "@shared/types";
import { resolveContentProtection } from "../overlay/capture-visibility";
import { shouldEnableContentProtection } from "../overlay/content-protection-gate";
import {
  applyCaptureHiddenShadow,
  overlayWindowMaterial,
  overlayWindowType,
} from "../overlay/glass-material";
import { persistBoundsOnChange } from "../overlay/overlay-window";
import type { OverlayWindowStateStore } from "../overlay/overlay-window-state";
import { applyPlatformActions, platformOverlayActions } from "../overlay/platform-overlay-actions";

/**
 * The panel's size the first time it opens, before it has ever been resized:
 * the design's own 580×620. Smaller than the old 680×672 because it now sits
 * *beside* a rail, and the rail takes its share of the screen.
 */
export const PANEL_DEFAULT_SIZE = { width: 580, height: 620 } as const;

/** Floor for the panel's `minWidth`/`minHeight` — its own, smaller than the widget/base app's `MIN_WINDOW_SIZE`, since the panel is a thread view rather than a whole app surface. */
export const PANEL_MIN_SIZE = { width: 360, height: 320 } as const;

/** Horizontal gap between the rail and the panel docked beside it. */
export const PANEL_GAP = 12;

export interface PanelWindow {
  readonly window: BrowserWindow;
  /** Same live-getter shape as `OverlayWindow`/`MainWindow` — see their own doc comments for why this reads current state rather than a value captured once. */
  readonly contentProtectionEnabled: boolean;
  /** `showInactive()` — the panel never steals focus when it appears, mirroring `OverlayWindow.restore()`. */
  show(): void;
  hide(): void;
  setCaptureVisible(visible: boolean): boolean;
  /** Locks resizing and drops the OS shadow while hidden from screen share, restores both when visible (issue #279, ADR-0066). */
  applyCaptureHidden(hidden: boolean): void;
}

/**
 * The panel is resizable by the person (the size is a persisted preference)
 * except while hidden from screen share: the OS draws resize cursors on a
 * window's edges and a share captures the cursor, which would reveal it
 * (issue #279, ADR-0073). Its OS shadow goes with it, for the same reason
 * (`applyCaptureHiddenShadow`). Pure on the target so it is testable without a window.
 */
export function applyPanelCaptureHidden(
  target: { setResizable(resizable: boolean): void; setHasShadow(hasShadow: boolean): void },
  hidden: boolean,
): void {
  target.setResizable(!hidden);
  applyCaptureHiddenShadow(target, hidden);
}

export interface RegisterPanelWindowOptions {
  preloadPath: string;
  store: OverlayWindowStateStore;
  /** Linux only, matching the other two windows' own convention. */
  icon?: string;
  loadRenderer: (window: BrowserWindow) => void;
  isQuitting: () => boolean;
  /** Where the panel opens the very first time: docked beside the rail. */
  initialBounds: () => PanelRect;
}

export interface PanelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where the panel sits when main places it: beside the rail, toward the
 * interior of the display, a 12px gap away, top aligned with the rail — and
 * never covering the rail.
 *
 * "Never covering the rail" is what sets the width on a small screen: the
 * panel opens at the widest size that keeps the rail clear, down to its own
 * minimum (below which the window itself refuses to shrink). Everything is
 * clamped into the work area. Pure and Electron-free on purpose, like
 * `resolveRailBounds`: the only part of panel placement that can be
 * unit-tested without a live `BrowserWindow`.
 */
export function dockPanelBounds(
  rail: PanelRect,
  side: RailSide,
  workArea: PanelRect,
  desired: { width: number; height: number },
  minWidth: number = PANEL_MIN_SIZE.width,
): PanelRect {
  const available =
    side === "right"
      ? rail.x - PANEL_GAP - workArea.x
      : workArea.x + workArea.width - (rail.x + rail.width) - PANEL_GAP;
  const width = Math.min(desired.width, Math.max(available, minWidth), workArea.width);
  const x = side === "right" ? rail.x - PANEL_GAP - width : rail.x + rail.width + PANEL_GAP;

  const height = Math.min(desired.height, workArea.height);
  const maxY = workArea.y + workArea.height - height;
  return {
    x: Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width)),
    y: Math.max(workArea.y, Math.min(rail.y, maxY)),
    width,
    height,
  };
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
    // Frameless and never-fullscreenable are still the spec's own properties
    // (§1). Transparent, its look drawn by CSS — see `overlayWindowMaterial`.
    ...overlayWindowMaterial(process.platform, { shadow: true }),
    ...overlayWindowType(process.platform),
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
  // fixed for the process's lifetime, `captureVisibleRequested` the one thing
  // `setCaptureVisible` below is allowed to change — never a new path.
  const baseProtectionEnabled = shouldEnableContentProtection({ isPackaged: app.isPackaged });
  let captureVisibleRequested = false;
  let contentProtectionEnabled = resolveContentProtection({
    baseProtectionEnabled,
    captureVisibleRequested,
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
    applyCaptureHidden: (hidden: boolean): void => {
      if (!window.isDestroyed()) applyPanelCaptureHidden(window, hidden);
    },
    setCaptureVisible: (visible: boolean): boolean => {
      captureVisibleRequested = visible;
      contentProtectionEnabled = resolveContentProtection({
        baseProtectionEnabled,
        captureVisibleRequested,
      });
      window.setContentProtection(contentProtectionEnabled);
      return contentProtectionEnabled;
    },
  };
}
