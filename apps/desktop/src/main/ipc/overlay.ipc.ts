import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/types";
import type { OverlayWindow } from "../overlay/overlay-window";

/**
 * Exposes the debug/demo capture-visibility override to the renderer's
 * Settings screen — see `docs/adr/0008-debug-capture-visibility-toggle.md`.
 *
 * Deliberately takes the live `OverlayWindow` rather than a separate
 * `CaptureVisibilityState` directly: `OverlayWindow.setCaptureVisible` is
 * what actually calls `setContentProtection` on the real window, and this
 * subsystem's whole job is to be the one IPC-reachable path to that call —
 * nothing else in the renderer boundary may flip it.
 */
export function registerOverlayIpc(overlay: OverlayWindow): void {
  const broadcast = (visible: boolean): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.overlayCaptureVisibleChanged, visible);
    }
  };

  ipcMain.handle(IPC_CHANNELS.overlayGetCaptureVisible, () => !overlay.contentProtectionEnabled);

  ipcMain.handle(IPC_CHANNELS.overlaySetCaptureVisible, (_event, visible: unknown) => {
    if (typeof visible !== "boolean") {
      throw new Error("overlay:set-capture-visible expects a boolean");
    }
    const protectionEnabled = overlay.setCaptureVisible(visible);
    const captureVisible = !protectionEnabled;
    broadcast(captureVisible);
    return captureVisible;
  });
}
