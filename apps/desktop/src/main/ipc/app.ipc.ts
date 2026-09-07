import { app, ipcMain } from "electron";
import { IPC_CHANNELS, type Platform } from "@shared/types";

export interface RegisterAppIpcOptions {
  /** Brings the base app forward without ending the session (spec "Window lifecycle") — the window router's decision, not this subsystem's. */
  showBase: () => void;
}

/**
 * `process.platform`'s own names (`"darwin"`, `"win32"`, everything else)
 * mapped onto the app's own `Platform` shape — the renderer only ever sees
 * `"mac" | "windows" | "linux"` (`@shared/types`'s `platform.ts`), never
 * Node's names.
 */
function resolvePlatform(platform: NodeJS.Platform): Platform {
  if (platform === "darwin") return "mac";
  if (platform === "win32") return "windows";
  return "linux";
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
  ipcMain.handle(IPC_CHANNELS.appGetPlatform, () => resolvePlatform(process.platform));
}
