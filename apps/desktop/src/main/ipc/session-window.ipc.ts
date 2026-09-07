import type { BrowserWindow } from "electron";
import { ipcMain } from "electron";
import { IPC_CHANNELS, isSessionWindowLayout, type SessionWindowLayout } from "@shared/types";

export interface SessionWindowIpc {
  /**
   * main -> the session window: the `togglePanel` shortcut fired. The one
   * place that channel is ever sent, mirroring `registerOverlayIpc`'s own
   * `setClickThrough` seam — a shortcut handler outside the renderer boundary
   * calls this rather than reaching for `webContents.send` itself.
   */
  broadcastTogglePanel(): void;
}

export interface RegisterSessionWindowIpcOptions {
  /** What the session window is showing, straight from its renderer — main sizes the OS window from it (spec "Sizing"). */
  onLayout: (layout: SessionWindowLayout) => void;
  /** Read on every broadcast rather than captured once: the window can be destroyed and the harness may never open one. */
  getSessionWindow: () => BrowserWindow | null;
}

/**
 * The session window's own two channels (spec "Sizing"): the renderer reports
 * its layout so main can size the window to fit, and main relays the
 * `togglePanel` shortcut back to it.
 *
 * Deliberately its own subsystem rather than a branch inside `overlay.ipc.ts`:
 * that file is about runtime toggles on the live window (content protection,
 * click-through), while this one is about what the *session surface* is
 * showing — the same separation `src/main/index.ts` keeps between the window
 * and the surface it renders.
 */
export function registerSessionWindowIpc(
  options: RegisterSessionWindowIpcOptions,
): SessionWindowIpc {
  ipcMain.handle(IPC_CHANNELS.sessionWindowSetLayout, (_event, rawLayout: unknown): void => {
    if (!isSessionWindowLayout(rawLayout)) {
      throw new Error("session-window:set-layout expects a session window layout");
    }
    options.onLayout(rawLayout);
  });

  return {
    broadcastTogglePanel: (): void => {
      options.getSessionWindow()?.webContents.send(IPC_CHANNELS.sessionWindowTogglePanel);
    },
  };
}
