import { app, BrowserWindow } from "electron";
import { resolveContentProtection } from "../overlay/capture-visibility";
import { mainWindowMaterial } from "../overlay/glass-material";
import { shouldEnableContentProtection } from "../overlay/content-protection-gate";
import type { OverlayWindowStateStore } from "../overlay/overlay-window-state";
import { persistBoundsOnChange } from "../overlay/overlay-window";

export const MAIN_WINDOW_MIN_SIZE = { width: 720, height: 520 } as const;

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
    ...titleBarChrome(),
    /* Glass here too. The design doc gives this window an opaque
       `--surface-page`, on the reasoning that a window which is 80% of the
       pixels has nothing useful to show through — true of the *content*, and
       wrong about the feel: seen next to the frosted overlay, an opaque main
       window reads as a different product. The renderer keeps a dark wash over
       the material so the body text still has a ground (`base.module.css`);
       what comes through is colour and depth, not detail. */
    ...mainWindowMaterial(process.platform),
    ...(process.platform === "linux" && options.icon ? { icon: options.icon } : {}),
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  const baseProtectionEnabled = shouldEnableContentProtection({ isPackaged: app.isPackaged });
  let debugCaptureVisible = false;
  let contentProtectionEnabled = resolveContentProtection({
    baseProtectionEnabled,
    debugCaptureVisible,
  });
  window.setContentProtection(contentProtectionEnabled);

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
    setCaptureVisible: (visible) => {
      debugCaptureVisible = visible;
      contentProtectionEnabled = resolveContentProtection({
        baseProtectionEnabled,
        debugCaptureVisible,
      });
      window.setContentProtection(contentProtectionEnabled);
      return contentProtectionEnabled;
    },
    // The base app may take focus: showing it is always a deliberate request.
    show: () => window.show(),
    hide: () => window.hide(),
  };
}
