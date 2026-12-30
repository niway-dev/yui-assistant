import { ipcMain } from "electron";
import { IPC_CHANNELS, type SyncConflictChoice, type SyncStatusDto } from "@shared/types";

export interface SyncIpcService {
  getStatus(): Promise<SyncStatusDto>;
  setEnabled(enabled: boolean): Promise<SyncStatusDto>;
  syncNow(): Promise<SyncStatusDto>;
  resolveConflict(conflictId: string, choice: SyncConflictChoice): Promise<SyncStatusDto>;
  deleteRemote(): Promise<SyncStatusDto>;
  onChange(listener: (status: SyncStatusDto) => void): () => void;
}

export interface RegisterSyncIpcOptions {
  service: SyncIpcService;
  /** main -> every window. Injected so this module stays free of BrowserWindow. */
  broadcast: (channel: string, payload?: unknown) => void;
}

/**
 * Cloud Sync IPC (docs/features/cloud-sync.md). The renderer never sends a path or a document:
 * it reads status, flips the opt-in switch, asks for a pass, resolves a
 * conflict by id and choice, or separately deletes remote copies.
 */
export function registerSyncIpc(options: RegisterSyncIpcOptions): void {
  const { service, broadcast } = options;
  service.onChange((status) => broadcast(IPC_CHANNELS.syncChanged, status));

  ipcMain.handle(IPC_CHANNELS.syncGetStatus, () => service.getStatus());
  ipcMain.handle(IPC_CHANNELS.syncSetEnabled, (_event, rawEnabled: unknown) => {
    if (typeof rawEnabled !== "boolean") {
      throw new Error("sync:set-enabled expects a boolean");
    }
    return service.setEnabled(rawEnabled);
  });
  ipcMain.handle(IPC_CHANNELS.syncNow, () => service.syncNow());
  ipcMain.handle(
    IPC_CHANNELS.syncResolveConflict,
    (_event, rawConflictId: unknown, rawChoice: unknown) => {
      if (typeof rawConflictId !== "string" || rawConflictId.length === 0) {
        throw new Error("sync:resolve-conflict expects a conflict id");
      }
      if (rawChoice !== "local" && rawChoice !== "remote") {
        throw new Error("sync:resolve-conflict expects 'local' or 'remote'");
      }
      return service.resolveConflict(rawConflictId, rawChoice);
    },
  );
  ipcMain.handle(IPC_CHANNELS.syncDeleteRemote, () => service.deleteRemote());
}
