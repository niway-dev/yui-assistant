import { globalShortcut } from "electron";
import { SHORTCUT_ACTIONS, type ShortcutAction, type ShortcutSettings } from "@shared/types";

/**
 * Global (system-wide) keyboard shortcuts — they fire even while a different
 * application owns focus, which is the entire point (`09-reimplementation-reference.md`
 * §8). Pattern adapted from Kaipu's `src/main/shortcuts/global-shortcuts.ts`
 * (`register`/`apply`/`unregister`/`getStatus`), reused per
 * `docs/adr/0005-kaipu-reuse-approval.md` — adapted, not copied: this module
 * returns an object from a factory instead of Kaipu's module-level singleton
 * (`let deps`), matching this repository's own composition-root convention
 * from Phase 1 (`SettingsStore`/`registerSettingsIpc` are constructed and
 * injected explicitly, never module-level state) and, as a direct
 * consequence, keeping this file trivially test-isolated: each test gets its
 * own instance instead of sharing one process-wide `status` object.
 *
 * `globalShortcut.register` can throw (a malformed accelerator) or return
 * `false` (another app already owns that combination) — both are captured
 * in the status map `getStatus()` returns, never swallowed, so the editor UI
 * can show "this binding didn't take" instead of silently pretending it
 * worked.
 *
 * `apply()` is unregister-all-then-re-register-from-current-settings, and it
 * is genuinely idempotent and cheap — which is what makes both
 * "re-registration after a window that suspends shortcuts is destroyed" and
 * the editor's suspend/resume flow trivially correct: `bootstrap()` calls
 * `apply()` again on the overlay window's `closed` event (defensive — covers
 * the window being destroyed while shortcuts happen to be suspended, without
 * relying on the renderer's own cleanup having run first) and the
 * `shortcuts:resume` IPC handler calls it too; both are just "call `apply()`
 * again," no separate code path for either trigger.
 */
export type ShortcutHandlers = Record<ShortcutAction, () => void>;

export interface RegisterGlobalShortcutsOptions {
  getShortcuts: () => ShortcutSettings;
  handlers: ShortcutHandlers;
}

export interface GlobalShortcuts {
  /** (Re)register every global shortcut from the current settings. Idempotent. */
  apply: () => void;
  /** Per-action registration result (false = malformed accelerator, or owned by another app). */
  getStatus: () => Record<ShortcutAction, boolean>;
  /** Release every global shortcut, without re-registering. Call on quit, or to suspend while recording. */
  unregisterAll: () => void;
}

/** Wires dependencies and performs the initial registration. Call once, after `app.whenReady`. */
export function registerGlobalShortcuts(options: RegisterGlobalShortcutsOptions): GlobalShortcuts {
  const status = Object.fromEntries(SHORTCUT_ACTIONS.map((action) => [action, false])) as Record<
    ShortcutAction,
    boolean
  >;

  const tryRegister = (accelerator: string, handler: () => void): boolean => {
    try {
      return globalShortcut.register(accelerator, handler);
    } catch (error) {
      console.error(`failed to register global shortcut "${accelerator}"`, error);
      return false;
    }
  };

  const apply = (): void => {
    globalShortcut.unregisterAll();
    const shortcuts = options.getShortcuts();
    for (const action of SHORTCUT_ACTIONS) {
      status[action] = tryRegister(shortcuts[action], options.handlers[action]);
    }
  };

  apply();

  return {
    apply,
    getStatus: () => ({ ...status }),
    unregisterAll: () => globalShortcut.unregisterAll(),
  };
}
