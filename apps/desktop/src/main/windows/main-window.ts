import { app, BrowserWindow, screen } from "electron";
import { canHideFromCapture, resolveContentProtection } from "../overlay/capture-visibility";
import { mainWindowMaterial } from "../overlay/glass-material";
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
  /** `"setup"`: fixed, centred, non-resizable setup layout; `"app"`: previous bounds restored. */
  setMode(mode: "setup" | "app"): void;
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
    /* Transparent on macOS when the app can hide, so the renderer's CSS can
       paint ghost glass (hidden) or the solid ground (visible); solid
       everywhere else (ADR-0065). */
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
  let contentProtectionEnabled = resolveContentProtection({
    baseProtectionEnabled,
    captureVisibleRequested,
  });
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
      contentProtectionEnabled = resolveContentProtection({
        baseProtectionEnabled,
        captureVisibleRequested,
      });
      window.setContentProtection(contentProtectionEnabled);
      return contentProtectionEnabled;
    },
    // The base app may take focus: showing it is always a deliberate request.
    show: () => window.show(),
    hide: () => window.hide(),
    setMode: modeController.setMode,
  };
}
