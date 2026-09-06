import { app, BrowserWindow } from "electron";
import { resolveContentProtection } from "../overlay/capture-visibility";
import { shouldEnableContentProtection } from "../overlay/content-protection-gate";
import type { OverlayWindowStateStore } from "../overlay/overlay-window-state";

export const MAIN_WINDOW_MIN_SIZE = { width: 720, height: 520 } as const;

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
