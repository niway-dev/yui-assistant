import { app, ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/types";

/**
 * App-level metadata the renderer cannot read without Node access. Kept as its
 * own subsystem — however small — so `src/main/index.ts` stays a list of
 * `register*` calls rather than growing an inline handler for every one-off
 * channel.
 */
export function registerAppIpc(): void {
  ipcMain.handle(IPC_CHANNELS.appGetVersion, () => app.getVersion());
}
