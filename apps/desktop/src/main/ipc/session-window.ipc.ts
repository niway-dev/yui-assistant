import { ipcMain } from "electron";
import {
  IPC_CHANNELS,
  isSessionWindowLayout,
  type RailSide,
  type SessionWindowLayout,
} from "@shared/types";

export interface RegisterSessionWindowIpcOptions {
  /** What the widget window is showing, straight from its renderer — main sizes the OS window from it (spec "Sizing"). */
  onLayout: (layout: SessionWindowLayout) => void;
  /** The display edge the rail is on right now, read live. */
  getSide: () => RailSide;
  /** main -> every window. Injected so this module stays free of `BrowserWindow`. */
  broadcast: (channel: string, payload: unknown) => void;
}

export interface SessionWindowIpc {
  /** Tells every window the rail changed edge — called by whatever placed it, so it reports what happened. */
  broadcastSide(side: RailSide): void;
}

/**
 * The rail window's own channels: the layout its renderer reports so main can
 * size the window to fit (spec "Sizing"), and the edge it is on, which the
 * renderer needs to round the right corners and point its icons the right way.
 *
 * Deliberately its own subsystem rather than a branch inside `overlay.ipc.ts`:
 * that file is about runtime toggles on the live window (content protection,
 * click-through), while this one is about what the *widget surface* is
 * showing — the same separation `src/main/index.ts` keeps between the window
 * and the surface it renders.
 */
export function registerSessionWindowIpc(
  options: RegisterSessionWindowIpcOptions,
): SessionWindowIpc {
  ipcMain.handle(IPC_CHANNELS.sessionWindowSetLayout, (_event, rawLayout: unknown): void => {
    if (!isSessionWindowLayout(rawLayout)) {
      throw new Error("session-window:set-layout expects a session window layout");
    }
    options.onLayout(rawLayout);
  });
  ipcMain.handle(IPC_CHANNELS.sessionWindowGetSide, () => options.getSide());

  return {
    broadcastSide: (side) => options.broadcast(IPC_CHANNELS.sessionWindowSideChanged, side),
  };
}
