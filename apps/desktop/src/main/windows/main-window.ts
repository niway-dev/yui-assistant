import { app, BrowserWindow, screen } from "electron";
import type { CaptureVisibilityStatus } from "@shared/types";
import { canHideFromCapture, resolveContentProtection } from "../overlay/capture-visibility";
import { mainWindowMaterial, mainWindowMaterialCalls } from "../overlay/glass-material";
import { shouldEnableContentProtection } from "../overlay/content-protection-gate";
import type { OverlayWindowStateStore } from "../overlay/overlay-window-state";
import { persistBoundsOnChange } from "../overlay/overlay-window";
import { createMainWindowModeController } from "./setup-window-bounds";

/**
 * The Home screen is designed to fit this content size with nothing to
 * scroll (its build spec's own minimum, and its first acceptance criterion).
 * Below it the side column would have to fold under the settings, and Start
 * would once again sit somewhere a person has to scroll to reach.
 */
export const MAIN_WINDOW_MIN_SIZE = { width: 1100, height: 720 } as const;

/**
 * The traffic lights sit inside the sidebar's own top-left padding rather
 * than on a title bar of their own (design doc §1, "Main window — shell").
 * The sidebar reserves the room for them; see `base.module.css`'s
 * `.sidebar` padding, which is derived from these two numbers.
 */
const TRAFFIC_LIGHT_POSITION = { x: 20, y: 22 } as const;

/**
 * macOS only. `hiddenInset` keeps the native traffic lights, the native
 * rounded corners, the native shadow and normal resizing — everything a
 * `frame: false` window would have to re-earn — and only takes the title bar
 * away, which is the part the sidebar replaces.
 *
 * Windows and Linux keep their standard frame on purpose: there are no
 * traffic lights to inset there, and a frameless window on those platforms
 * needs its own minimise/maximise/close controls drawn in the renderer. That
 * is a product decision, not a styling one, and this redesign does not make
 * it.
 */
function titleBarChrome(): Electron.BrowserWindowConstructorOptions {
  if (process.platform !== "darwin") return {};
  return { titleBarStyle: "hiddenInset", trafficLightPosition: TRAFFIC_LIGHT_POSITION };
}

export interface MainWindow {
  readonly window: BrowserWindow;
  readonly contentProtectionEnabled: boolean;
  setCaptureVisible(visible: boolean): boolean;
  show(): void;
  hide(): void;
  /**
   * `"setup"`: fixed, centred, non-resizable setup layout, and the window is
   * visible to screen capture so onboarding can be recorded; `"app"`: previous
   * bounds and the requested protection restored. The caller re-derives the
   * screen-share status afterwards.
   */
  setMode(mode: "setup" | "app"): void;
  /**
   * Puts the window in the material the screen-share status asks for
   * (ADR-0066): the OS material while hidden, solid while visible. Called by
   * `registerOverlayIpc` with the status it derived from every window — never
   * from renderer state.
   */
  applyShareMaterial(status: CaptureVisibilityStatus): void;
  /**
   * Locks the window's edges while hidden from screen share (issue #279):
   * the OS draws resize cursors there, and a share captures the cursor.
   * Merged with the setup layout's own lock. Called with the same status.
   */
  applyCaptureHidden(hidden: boolean): void;
}

export interface RegisterMainWindowOptions {
  preloadPath: string;
  store: OverlayWindowStateStore;
  icon?: string;
  loadRenderer: (window: BrowserWindow) => void;
  isQuitting: () => boolean;
}

/**
 * The base app's window (spec "Two windows, both protected"). Plain on purpose:
 * standard chrome, resizable, normal window level — everything the overlay
 * machinery adds (always-on-top, click-through) belongs to the
 * session window and nowhere else. The one thing it shares with that window is
 * the load-bearing call right after construction: every window of this app is
 * invisible to screen capture, through the same gate.
 */
export function registerMainWindow(options: RegisterMainWindowOptions): MainWindow {
  const stored = options.store.get();
  // Bounds saved by a build with a smaller minimum are lifted to this one's:
  // a `minWidth` alone constrains resizing, not the size a window opens at.
  const bounds = {
    ...stored,
    width: Math.max(stored.width, MAIN_WINDOW_MIN_SIZE.width),
    height: Math.max(stored.height, MAIN_WINDOW_MIN_SIZE.height),
  };
  const baseProtectionEnabled = shouldEnableContentProtection({ isPackaged: app.isPackaged });
  const canHide = canHideFromCapture({
    buildCanProtect: baseProtectionEnabled,
    platform: process.platform,
  });
  const window = new BrowserWindow({
    ...bounds,
    minWidth: MAIN_WINDOW_MIN_SIZE.width,
    minHeight: MAIN_WINDOW_MIN_SIZE.height,
    show: false,
    title: "Yui",
    autoHideMenuBar: true,
    ...titleBarChrome(),
    /* Every launch starts hidden from screen share, so a platform that can
       hide opens in the OS material (ghost glass); one that cannot opens solid
       (ADR-0066). `applyShareMaterial` switches it afterwards. */
    ...mainWindowMaterial(process.platform, { canHide }),
    ...(process.platform === "linux" && options.icon ? { icon: options.icon } : {}),
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  let captureVisibleRequested = false;
  // The setup wizard is recordable so a demo can film it; it never carries a
  // meeting, and leaving setup restores whatever the user asked for.
  let inSetup = false;
  const resolveProtection = (): boolean =>
    resolveContentProtection({
      baseProtectionEnabled,
      captureVisibleRequested: captureVisibleRequested || inSetup,
    });
  let contentProtectionEnabled = resolveProtection();
  window.setContentProtection(contentProtectionEnabled);

  const modeController = createMainWindowModeController(
    {
      getBounds: () => window.getBounds(),
      getWorkArea: () => screen.getDisplayMatching(window.getBounds()).workArea,
      setBounds: (bounds) => window.setBounds(bounds),
      setMinimumSize: (width, height) => window.setMinimumSize(width, height),
      setResizable: (resizable) => window.setResizable(resizable),
    },
    MAIN_WINDOW_MIN_SIZE,
  );

  // The setup size is temporary: it is never stored as the window's bounds.
  persistBoundsOnChange(window, options.store, undefined, () => !modeController.isSetup());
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
    setCaptureVisible: (visible) => {
      captureVisibleRequested = visible;
      contentProtectionEnabled = resolveProtection();
      window.setContentProtection(contentProtectionEnabled);
      return contentProtectionEnabled;
    },
    // The base app may take focus: showing it is always a deliberate request.
    show: () => window.show(),
    hide: () => window.hide(),
    setMode: (mode) => {
      modeController.setMode(mode);
      inSetup = mode === "setup";
      contentProtectionEnabled = resolveProtection();
      if (!window.isDestroyed()) window.setContentProtection(contentProtectionEnabled);
    },
    applyCaptureHidden: (hidden) => {
      if (!window.isDestroyed()) modeController.setCaptureHidden(hidden);
    },
    applyShareMaterial: (status) => {
      if (window.isDestroyed()) return;
      for (const action of mainWindowMaterialCalls(process.platform, status)) {
        switch (action.call) {
          case "setBackgroundColor":
            window.setBackgroundColor(...action.args);
            break;
          case "setVibrancy":
            window.setVibrancy(...action.args);
            break;
          case "setBackgroundMaterial":
            window.setBackgroundMaterial(...action.args);
            break;
        }
      }
    },
  };
}
