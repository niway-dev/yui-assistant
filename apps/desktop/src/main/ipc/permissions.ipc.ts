import { ipcMain } from "electron";
import { IPC_CHANNELS, isPermissionKind } from "@shared/types";
import {
  checkPermissions,
  openSystemSettings,
  requestPermission,
} from "../permissions/permissions";

/**
 * Exposes the permission subsystem to the renderer's onboarding flow and
 * Settings page — `docs/execution-plan.md` Phase 4. Trusts nothing from the
 * renderer: every `kind` argument is validated against the closed
 * `PermissionKind` set before it reaches a real Electron call, same pattern
 * `settings.ipc.ts`'s `validate()` and `shortcuts.ipc.ts` already use.
 */
export function registerPermissionsIpc(): void {
  ipcMain.handle(IPC_CHANNELS.permissionsCheck, () => checkPermissions());

  ipcMain.handle(IPC_CHANNELS.permissionsRequest, async (_event, kind: unknown) => {
    if (!isPermissionKind(kind)) throw new Error(`Unsupported permission kind: ${String(kind)}`);
    return requestPermission(kind);
  });

  ipcMain.handle(IPC_CHANNELS.permissionsOpenSettings, async (_event, kind: unknown) => {
    if (!isPermissionKind(kind)) throw new Error(`Unsupported permission kind: ${String(kind)}`);
    await openSystemSettings(kind);
  });
}
