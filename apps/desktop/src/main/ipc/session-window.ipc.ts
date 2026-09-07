import { ipcMain } from "electron";
import { IPC_CHANNELS, isSessionWindowLayout, type SessionWindowLayout } from "@shared/types";

export interface RegisterSessionWindowIpcOptions {
  /** What the widget window is showing, straight from its renderer — main sizes the OS window from it (spec "Sizing"). */
  onLayout: (layout: SessionWindowLayout) => void;
}

/**
 * The widget window's own layout channel (spec "Sizing"): the renderer
 * reports what it is showing so main can size the window to fit.
 *
 * Used to also relay the `togglePanel` shortcut back to a panel region
 * living inside this same renderer (`broadcastTogglePanel`); the panel is
 * now its own OS window, so its visibility is `window-router.ts`'s business
 * — `src/main/index.ts` calls `router.togglePanel()` directly, and this
 * module keeps exactly the one channel that is still its own concern.
 *
 * Deliberately its own subsystem rather than a branch inside `overlay.ipc.ts`:
 * that file is about runtime toggles on the live window (content protection,
 * click-through), while this one is about what the *widget surface* is
 * showing — the same separation `src/main/index.ts` keeps between the window
 * and the surface it renders.
 */
export function registerSessionWindowIpc(options: RegisterSessionWindowIpcOptions): void {
  ipcMain.handle(IPC_CHANNELS.sessionWindowSetLayout, (_event, rawLayout: unknown): void => {
    if (!isSessionWindowLayout(rawLayout)) {
      throw new Error("session-window:set-layout expects a session window layout");
    }
    options.onLayout(rawLayout);
  });
}
