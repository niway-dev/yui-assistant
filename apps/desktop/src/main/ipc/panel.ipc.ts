import { ipcMain } from "electron";
import { IPC_CHANNELS, isPanelTab, type PanelTab } from "@shared/types";

export interface RegisterPanelIpcOptions {
  /** Hides the panel window — the window router's decision, not this subsystem's. */
  collapse: () => void;
  /** Whether the panel window is on screen right now, read live from the window itself. */
  isVisible: () => boolean;
  /** Whether the person placed the panel by hand (`rail-controller.ts` owns the flag). */
  getMoved: () => boolean;
  /** "Return beside rail": clears the flag and docks the panel again. */
  returnToRail: () => void;
  /**
   * The rail asking for a tab: show the panel if hidden (without taking
   * focus), then tell the panel window to select it. Both halves need the
   * real windows, so the composer in `src/main/index.ts` supplies them.
   */
  showTab: (tab: PanelTab) => void;
}

export interface PanelIpc {
  /** Tells every window the panel's visibility changed — call it from the window's own `show`/`hide`, so it reports what happened rather than what was asked for. */
  broadcastVisibility(visible: boolean): void;
  /** Tells every window the panel's `moved` flag flipped. */
  broadcastMoved(moved: boolean): void;
}

export interface PanelIpcOptions extends RegisterPanelIpcOptions {
  /** main -> every window. Injected so this module stays free of `BrowserWindow`. */
  broadcast: (channel: string, payload: unknown) => void;
}

/**
 * The panel window's own channels (spec "Two windows, both protected").
 *
 * `collapse` is the panel asking to be taken off screen. It cannot hide
 * itself: which of this app's windows is visible is one decision, made in
 * `windows/window-router.ts` — a renderer that called `hide()` on its own
 * window would leave the router believing the panel is still up, and the next
 * `togglePanel` would hide an already-hidden window instead of bringing it
 * back. So this handler reaches the same `router.togglePanel()` the global
 * shortcut does.
 *
 * `isVisible`/`visibility-changed` are the read side, and they exist because
 * the panel is a *window* now: the widget's own panel toggle names what the
 * next press will do ("Show the panel" / "Hide the panel"), and it lives in a
 * different window from the thing it toggles. Same get-plus-broadcast shape
 * as the click-through indicator in `overlay.ipc.ts`, and for the same
 * reason — the state can change from three places (this button, the panel's
 * own collapse, the `togglePanel` shortcut) and every window must read the
 * same answer.
 *
 * Its own subsystem, however small, for the reason `app.ipc.ts` gives for
 * being one: `src/main/index.ts` stays a list of `register*` calls rather
 * than growing an inline handler per one-off channel.
 */
export function registerPanelIpc(options: PanelIpcOptions): PanelIpc {
  ipcMain.handle(IPC_CHANNELS.panelCollapse, () => options.collapse());
  ipcMain.handle(IPC_CHANNELS.panelIsVisible, () => options.isVisible());
  ipcMain.handle(IPC_CHANNELS.panelGetMoved, () => options.getMoved());
  ipcMain.handle(IPC_CHANNELS.panelReturnToRail, () => options.returnToRail());

  // The tab the panel is showing lives here, in memory: the panel window
  // reports every change, and the rail (a different window) reads it to
  // highlight its Checklist row. Not persisted — it is a view state of a
  // window that is rebuilt with the session.
  let tab: PanelTab = "thread";
  ipcMain.handle(IPC_CHANNELS.panelGetTab, () => tab);
  ipcMain.handle(IPC_CHANNELS.panelReportTab, (_event, raw: unknown): void => {
    if (!isPanelTab(raw)) throw new Error("panel:report-tab expects a panel tab");
    if (raw === tab) return;
    tab = raw;
    options.broadcast(IPC_CHANNELS.panelTabChanged, tab);
  });
  ipcMain.handle(IPC_CHANNELS.panelShowTab, (_event, raw: unknown): void => {
    if (!isPanelTab(raw)) throw new Error("panel:show-tab expects a panel tab");
    options.showTab(raw);
  });

  return {
    broadcastVisibility: (visible: boolean): void => {
      options.broadcast(IPC_CHANNELS.panelVisibilityChanged, visible);
    },
    broadcastMoved: (moved: boolean): void => {
      options.broadcast(IPC_CHANNELS.panelMovedChanged, moved);
    },
  };
}
