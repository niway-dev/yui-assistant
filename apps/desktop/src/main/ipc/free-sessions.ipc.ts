import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS, type FreeSessionsView } from "@shared/types";
import type { FreeSessionsService } from "../free-sessions/free-sessions-service";

export interface RegisterFreeSessionsIpcOptions {
  service: Pick<FreeSessionsService, "getView" | "onChange">;
}

/**
 * The free-sessions view (ADR-0095), following `account.ipc.ts`: `get`
 * answers the current counts and next state, and every change is broadcast as
 * `free-sessions:changed` to all windows, whoever caused it (a charge, a
 * claim accepted by the server, a sign-in or sign-out). No claim id, account
 * id or token crosses this surface.
 */
export function registerFreeSessionsIpc({ service }: RegisterFreeSessionsIpcOptions): void {
  service.onChange((view: FreeSessionsView) => {
    for (const window of BrowserWindow.getAllWindows()) {
      // A closing window must not break the charge or refresh that emitted this.
      try {
        if (window.isDestroyed() || window.webContents.isDestroyed()) continue;
        window.webContents.send(IPC_CHANNELS.freeSessionsChanged, view);
      } catch (error) {
        console.warn("free-sessions: could not send the view to a window", error);
      }
    }
  });

  ipcMain.handle(IPC_CHANNELS.freeSessionsGet, () => service.getView());
}
