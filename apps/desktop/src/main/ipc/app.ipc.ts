import { app, ipcMain } from "electron";
import { IPC_CHANNELS, platformFromNodePlatform } from "@shared/types";

export interface RegisterAppIpcOptions {
  /** Brings the base app forward without ending the session (spec "Window lifecycle") — the window router's decision, not this subsystem's. */
  showBase: () => void;
}

/**
 * App-level actions and metadata the renderer cannot reach without Node
 * access. Kept as its own subsystem — however small — so `src/main/index.ts`
 * stays a list of `register*` calls rather than growing an inline handler for
 * every one-off channel.
 */
export function registerAppIpc(options: RegisterAppIpcOptions): void {
  ipcMain.handle(IPC_CHANNELS.appGetVersion, () => app.getVersion());
  ipcMain.handle(IPC_CHANNELS.appShowBase, () => options.showBase());
  ipcMain.handle(IPC_CHANNELS.appGetPlatform, () => platformFromNodePlatform(process.platform));
}
