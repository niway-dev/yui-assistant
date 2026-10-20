import { ipcMain } from "electron";
import { IPC_CHANNELS, type UpdateStatus } from "@shared/types";
import type { AutoUpdater } from "../updater/auto-updater";

/** The renderer's view of the auto-update subsystem (ADR-0061): status, check now, install. */
export function registerUpdatesIpc(updates: AutoUpdater): void {
  ipcMain.handle(IPC_CHANNELS.updatesGetStatus, (): UpdateStatus => updates.getStatus());
  ipcMain.handle(IPC_CHANNELS.updatesCheck, (): UpdateStatus => updates.checkNow());
  ipcMain.handle(IPC_CHANNELS.updatesInstall, (): boolean => updates.install());
}
