import { ipcMain } from "electron";
import { IPC_CHANNELS, isMainWindowMode, type MainWindowMode } from "@shared/types";

export interface MainWindowIpcOptions {
  setMode: (mode: MainWindowMode) => void;
}

/** The renderer asks for the setup layout while the wizard is on screen; main validates and applies it. */
export function registerMainWindowIpc(options: MainWindowIpcOptions): void {
  ipcMain.handle(IPC_CHANNELS.mainWindowSetMode, (_event, mode: unknown) => {
    if (!isMainWindowMode(mode)) throw new Error("mainWindow:set-mode expects 'setup' or 'app'");
    options.setMode(mode);
  });
}
