import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS, type CaptureVisibilityStatus } from "@shared/types";
import { resolveCaptureVisibilityStatus } from "../overlay/capture-visibility";
import type { OverlayWindow } from "../overlay/overlay-window";

export interface OverlayIpc {
  /**
   * The same path `overlay:set-click-through` uses internally, exposed so a
   * caller outside the renderer boundary (the `toggleClickThrough` global
   * shortcut handler in `bootstrap()`) can flip click-through too, with the
   * exact same broadcast — mirrors why `registerSettingsIpc` returns
   * `{ apply }` for the tray menu to call. Without this, a shortcut-driven
   * toggle would change the window's real behaviour but never tell any open
   * window's indicator about it.
   */
  setClickThrough: (enabled: boolean) => boolean;
  /**
   * Re-derives the screen-share status from the windows' live protection and
   * announces it, for a change that did not come through the renderer's
   * toggle (the main window lifting protection while the setup wizard is up).
   */
  refreshCaptureVisibility: () => void;
}

/**
 * The part of a window this subsystem needs: every window this app opens is
 * invisible to screen capture, and "Visible in screen share" has to lift that
 * on all of them at once (see `setCaptureVisible` below) — `MainWindow`,
 * `OverlayWindow`, `PanelWindow` and the rail popover all satisfy this.
 */
export interface ProtectedWindow {
  readonly contentProtectionEnabled: boolean;
  setCaptureVisible(visible: boolean): boolean;
}

export interface RegisterOverlayIpcOptions {
  /** The session window: click-through is its own. Must also appear in `protectedWindows`. */
  session: OverlayWindow;
  /** Every window whose content protection the mode lifts — all of them, or the mode would leave one window still protected while the indicator claims otherwise. */
  protectedWindows: readonly ProtectedWindow[];
  /**
   * Whether this build on this platform can hide the windows at all
   * (`canHideFromCapture`). Fixed for the process's lifetime; when false
   * every status this subsystem reports says visible.
   */
  canHide: boolean;
  /**
   * Called with every status this subsystem derives — once at registration and
   * after every change — so a window whose look follows it (the main window's
   * material, ADR-0066) reads the same source of truth as the indicators.
   */
  onStatusChanged?: (status: CaptureVisibilityStatus) => void;
}

/**
 * Exposes overlay runtime toggles to the renderer: "Visible in screen share"
 * (`docs/adr/0066-visible-in-screen-share-is-a-product-mode.md`, amending
 * `docs/adr/0008-debug-capture-visibility-toggle.md`) and click-through
 * (`docs/execution-plan.md` Phase 3) live in the same file because both are
 * "one boolean on a live window, announced over IPC".
 *
 * The two toggles have deliberately different scope now that the app opens
 * several windows — the base app, the widget, the panel and the rail's
 * popover: capture visibility is app-wide, so it applies to *every*
 * protected window — a share that exposed a session window but left the base
 * app invisible would be a half-truth. Click-through is a property of the
 * floating widget alone; the base app is an ordinary window and must keep
 * receiving clicks.
 *
 * What it reports is never the request echoed back: it is
 * `resolveCaptureVisibilityStatus` over every window's own live
 * `contentProtectionEnabled`, plus `canHide`. So the indicator every surface
 * renders says what the windows actually do, and a build or platform that
 * cannot protect reads "visible" whatever was asked.
 *
 * Deliberately takes the live windows rather than reaching into their private
 * state directly: their own `setCaptureVisible`/`setClickThrough` are what
 * actually call the underlying Electron methods, and this subsystem's whole
 * job is to be the one IPC-reachable path to those calls — nothing else in
 * the renderer boundary may flip either one.
 */
export function registerOverlayIpc(options: RegisterOverlayIpcOptions): OverlayIpc {
  const { session: overlay, protectedWindows, canHide, onStatusChanged } = options;
  const currentStatus = (): CaptureVisibilityStatus =>
    resolveCaptureVisibilityStatus({ canHide, windows: protectedWindows });

  const broadcastCaptureVisibility = (status: CaptureVisibilityStatus): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.overlayCaptureVisibilityChanged, status);
    }
  };

  const broadcastClickThrough = (enabled: boolean): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.overlayClickThroughChanged, enabled);
    }
  };

  onStatusChanged?.(currentStatus());
  ipcMain.handle(IPC_CHANNELS.overlayGetCaptureVisibility, () => currentStatus());

  const refreshCaptureVisibility = (): CaptureVisibilityStatus => {
    // Read back from the windows' own live getters, never from a request: it
    // is a no-op on a build that could not protect in the first place, and
    // every renderer must see what actually happened.
    const status = currentStatus();
    onStatusChanged?.(status);
    broadcastCaptureVisibility(status);
    return status;
  };

  ipcMain.handle(IPC_CHANNELS.overlaySetCaptureVisible, (_event, visible: unknown) => {
    if (typeof visible !== "boolean") {
      throw new Error("overlay:set-capture-visible expects a boolean");
    }
    for (const window of protectedWindows) window.setCaptureVisible(visible);
    return refreshCaptureVisibility();
  });

  const setClickThrough = (enabled: boolean): boolean => {
    const applied = overlay.setClickThrough(enabled);
    broadcastClickThrough(applied);
    return applied;
  };

  ipcMain.handle(IPC_CHANNELS.overlayGetClickThrough, () => overlay.clickThroughEnabled);

  ipcMain.handle(IPC_CHANNELS.overlaySetClickThrough, (_event, enabled: unknown) => {
    if (typeof enabled !== "boolean") {
      throw new Error("overlay:set-click-through expects a boolean");
    }
    return setClickThrough(enabled);
  });

  return { setClickThrough, refreshCaptureVisibility: () => void refreshCaptureVisibility() };
}
