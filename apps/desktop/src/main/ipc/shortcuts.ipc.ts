import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS, isShortcutAction, type ShortcutSettings } from "@shared/types";
import type { SettingsStore } from "../infrastructure/settings-store";
import type { GlobalShortcuts } from "../shortcuts/global-shortcuts";

/**
 * Wires the global-shortcut subsystem to the renderer's shortcut editor.
 * Deliberately its own file, not folded into `settings.ipc.ts`: rebinding a
 * shortcut isn't just "persist a field" (`settings:update`'s job) — it has
 * to re-`apply()` the live `globalShortcut` registration too, and
 * suspend/resume/status have no equivalent in generic settings at all.
 * `settings:update` is never given a `shortcuts` patch (see `AppSettings`,
 * `src/shared/types/settings.ts`) specifically so this file stays the one
 * path a rebinding can travel.
 */
export function registerShortcutsIpc(params: {
  store: SettingsStore;
  shortcuts: GlobalShortcuts;
}): void {
  const { store, shortcuts } = params;

  const broadcast = (settings: ShortcutSettings): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.shortcutsChanged, settings);
    }
  };

  ipcMain.handle(IPC_CHANNELS.shortcutsGet, () => store.get().shortcuts);

  ipcMain.handle(IPC_CHANNELS.shortcutsUpdate, (_event, patch: unknown) => {
    const { action, accelerator } = validateShortcutPatch(patch);
    const next = { ...store.get().shortcuts, [action]: accelerator };
    const settings = store.update({ shortcuts: next });
    shortcuts.apply();
    broadcast(settings.shortcuts);
    return settings.shortcuts;
  });

  ipcMain.handle(IPC_CHANNELS.shortcutsGetStatus, () => shortcuts.getStatus());

  // Suspends live registration so the editor's own key-capture (a DOM
  // `keydown` listener, per ADR-0010) isn't fighting the same combination
  // bound as a real global shortcut while the user is recording a new one.
  ipcMain.handle(IPC_CHANNELS.shortcutsSuspend, () => {
    shortcuts.unregisterAll();
  });

  ipcMain.handle(IPC_CHANNELS.shortcutsResume, () => {
    shortcuts.apply();
  });
}

/** Trust nothing from the renderer: validate both fields before touching persisted state. */
function validateShortcutPatch(patch: unknown): { action: string; accelerator: string } {
  if (typeof patch !== "object" || patch === null) {
    throw new Error("shortcuts:update expects an object");
  }
  const { action, accelerator } = patch as Record<string, unknown>;
  if (!isShortcutAction(action)) {
    throw new Error(`Unknown shortcut action: ${String(action)}`);
  }
  if (typeof accelerator !== "string" || accelerator.trim().length === 0) {
    throw new Error("shortcuts:update expects a non-empty accelerator string");
  }
  return { action, accelerator };
}
