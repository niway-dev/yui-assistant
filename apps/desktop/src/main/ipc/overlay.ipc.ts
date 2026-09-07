import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/types";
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
}

/**
 * The part of a window this subsystem needs: every window this app opens is
 * invisible to screen capture, and the debug/demo override has to lift that
 * on all of them at once (see `setCaptureVisible` below) — `MainWindow` and
 * `OverlayWindow` both satisfy this.
 */
export interface ProtectedWindow {
  readonly contentProtectionEnabled: boolean;
  setCaptureVisible(visible: boolean): boolean;
}

export interface RegisterOverlayIpcOptions {
  /** The session window: click-through and the reported capture state are its own. Must also appear in `protectedWindows`. */
  session: OverlayWindow;
  /** Every window whose content protection the override lifts — all of them, or the override would leave one window still protected while the banner claims otherwise. */
  protectedWindows: readonly ProtectedWindow[];
}

/**
 * Exposes overlay runtime toggles to the renderer's Settings screen: the
 * debug/demo capture-visibility override
 * (`docs/adr/0008-debug-capture-visibility-toggle.md`) and click-through
 * (`docs/execution-plan.md` Phase 3) live in the same file because both are
 * "one boolean on a live window, announced over IPC" — the same reasoning
 * that keeps capture-visibility out of a dedicated file of its own.
 *
 * The two toggles have deliberately different scope now that the app opens
 * three windows — the base app, the widget and the panel (spec "Two windows,
 * both protected", which names the two session windows): capture visibility is
 * an app-wide override, so it applies to *every* protected window — a demo
 * recording that exposed a session window but left the base app invisible
 * would be a half-truth. Click-through is a property of the floating widget
 * alone; the base app is an ordinary window and must keep receiving clicks.
 *
 * Deliberately takes the live windows rather than reaching into their private
 * state directly: their own `setCaptureVisible`/`setClickThrough` are what
 * actually call the underlying Electron methods, and this subsystem's whole
 * job is to be the one IPC-reachable path to those calls — nothing else in
 * the renderer boundary may flip either one.
 */
export function registerOverlayIpc(options: RegisterOverlayIpcOptions): OverlayIpc {
  const { session: overlay, protectedWindows } = options;
  const broadcastCaptureVisible = (visible: boolean): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.overlayCaptureVisibleChanged, visible);
    }
  };

  const broadcastClickThrough = (enabled: boolean): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.overlayClickThroughChanged, enabled);
    }
  };

  ipcMain.handle(IPC_CHANNELS.overlayGetCaptureVisible, () => !overlay.contentProtectionEnabled);

  ipcMain.handle(IPC_CHANNELS.overlaySetCaptureVisible, (_event, visible: unknown) => {
    if (typeof visible !== "boolean") {
      throw new Error("overlay:set-capture-visible expects a boolean");
    }
    for (const window of protectedWindows) window.setCaptureVisible(visible);
    // Reported from the session window's own live getter (it is one of
    // `protectedWindows`, so the loop above has already applied to it): the
    // override is a no-op on a build that could not protect in the first
    // place, and the renderer must see what actually happened.
    const captureVisible = !overlay.contentProtectionEnabled;
    broadcastCaptureVisible(captureVisible);
    return captureVisible;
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

  return { setClickThrough };
}
