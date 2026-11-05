import { BrowserWindow } from "electron";
import {
  overlayWindowMaterial,
  overlayWindowType,
  showFocusableOverlay,
} from "../overlay/glass-material";
import { applyPlatformActions, platformOverlayActions } from "../overlay/platform-overlay-actions";
import { POPOVER_WIDTH } from "./rail-placement";
import { POPOVER_FALLBACK_HEIGHT, type PopoverHost } from "./rail-popover-controller";

export interface CreatePopoverWindowOptions {
  preloadPath: string;
  /** Linux only, matching the other windows' own convention. */
  icon?: string;
  loadRenderer: (window: BrowserWindow) => void;
  isQuitting: () => boolean;
  /** The window lost focus: the person clicked elsewhere. */
  onBlur: () => void;
}

/**
 * The selector popover's `BrowserWindow`, as the controller's {@link PopoverHost}.
 *
 * The same construction as the rail and the panel — frameless, never
 * fullscreenable, the same glass material, the same `webPreferences`, and
 * always-on-top and visible on every workspace and over full-screen apps
 * through the same `platformOverlayActions()` — with the differences a menu
 * needs:
 *
 * - **Focusable.** Shown with `show()`, or on macOS (where the window is a
 *   non-activating panel) with `showInactive()` + `focus()` so the app never
 *   activates. Esc and the arrow keys only reach a
 *   window that has focus. (The rail and the panel use `showInactive()`
 *   because they must never take focus from the call; a menu the person just
 *   opened is the opposite.) Focus goes back to the rail when it closes.
 * - **Not resizable by the person, no taskbar entry**, and `acceptFirstMouse`
 *   so the first click on a row selects it.
 * - **`backgroundThrottling: false`**, so its renderer keeps laying out while
 *   hidden and can report a height for the next menu before the window is
 *   shown, instead of showing it at the wrong size.
 *
 * `setContentProtection(...)` is applied by the controller immediately after
 * this returns, before anything else touches the window: the controller owns
 * the protection state because the window does not exist until a menu opens.
 */
export function createPopoverWindow(options: CreatePopoverWindowOptions): PopoverHost {
  const window = new BrowserWindow({
    width: POPOVER_WIDTH,
    height: POPOVER_FALLBACK_HEIGHT,
    show: false,
    frame: false,
    ...overlayWindowMaterial(process.platform, { shadow: true }),
    ...overlayWindowType(process.platform),
    fullscreenable: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    acceptFirstMouse: true,
    ...(process.platform === "linux" && options.icon ? { icon: options.icon } : {}),
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  applyPlatformActions(window, platformOverlayActions(process.platform));

  window.on("blur", options.onBlur);
  // Closed by the OS (Cmd+W) it would be destroyed and the controller would
  // build another next time; hiding keeps the one instance the design asks for.
  window.on("close", (event) => {
    if (options.isQuitting()) return;
    event.preventDefault();
    window.hide();
  });

  options.loadRenderer(window);

  return {
    setBounds: (bounds) => window.setBounds(bounds),
    show: () => {
      showFocusableOverlay(window, process.platform);
      // Above the panel docked at the same spot, which was ordered front earlier.
      window.moveTop();
    },
    hide: () => window.hide(),
    isVisible: () => window.isVisible(),
    isDestroyed: () => window.isDestroyed(),
    send: (channel, payload) => {
      if (!window.isDestroyed()) window.webContents.send(channel, payload);
    },
    setContentProtection: (enabled) => window.setContentProtection(enabled),
    setHasShadow: (hasShadow) => window.setHasShadow(hasShadow),
  };
}
