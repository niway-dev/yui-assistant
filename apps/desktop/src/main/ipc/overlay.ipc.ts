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
 * Exposes overlay runtime toggles to the renderer's Settings screen: the
 * debug/demo capture-visibility override
 * (`docs/adr/0008-debug-capture-visibility-toggle.md`) and click-through
 * (`docs/execution-plan.md` Phase 3) live in the same file because both are
 * "one boolean on the live `OverlayWindow`, announced over IPC" — the same
 * reasoning that keeps capture-visibility out of a dedicated file of its
 * own.
 *
 * Deliberately takes the live `OverlayWindow` rather than reaching into its
 * private state directly: `OverlayWindow.setCaptureVisible`/`setClickThrough`
 * are what actually call the underlying Electron methods, and this
 * subsystem's whole job is to be the one IPC-reachable path to those calls —
 * nothing else in the renderer boundary may flip either one.
 */
export function registerOverlayIpc(overlay: OverlayWindow): OverlayIpc {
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
    const protectionEnabled = overlay.setCaptureVisible(visible);
    const captureVisible = !protectionEnabled;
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
