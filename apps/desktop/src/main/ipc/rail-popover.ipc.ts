import { ipcMain } from "electron";
import {
  IPC_CHANNELS,
  isRailPopoverAnchor,
  isRailPopoverContent,
  isRailPopoverSelection,
  type RailPopoverState,
  type RailPopoverOpenRequest,
  type RailPopoverCloseReason,
  type RailPopoverContent,
  type RailPopoverSelection,
} from "@shared/types";

export interface RegisterRailPopoverIpcOptions {
  open: (request: RailPopoverOpenRequest) => boolean;
  update: (content: RailPopoverContent) => void;
  close: (reason: RailPopoverCloseReason) => void;
  select: (selection: RailPopoverSelection) => void;
  reportHeight: (height: number) => void;
  getState: () => RailPopoverState | null;
  openSoundSettings: () => void;
}

/**
 * The selector popover's channels. All the behaviour lives in
 * `windows/rail-popover-controller.ts`; this only validates what crosses the
 * boundary and hands it over, in the shape the other `*.ipc.ts` files use.
 * `close` accepts the two reasons a renderer can have (the rail dismissing it,
 * Esc in the popover); `blur`, `select`, `session-ended` and `rail-moved` are
 * main's own to give.
 */
export function registerRailPopoverIpc(options: RegisterRailPopoverIpcOptions): void {
  ipcMain.handle(IPC_CHANNELS.railPopoverOpen, (_event, raw: unknown): boolean => {
    const request = raw as { anchor?: unknown; content?: unknown } | null;
    if (
      typeof request !== "object" ||
      request === null ||
      !isRailPopoverAnchor(request.anchor) ||
      !isRailPopoverContent(request.content)
    ) {
      throw new Error("rail-popover:open expects an anchor rectangle and a menu content");
    }
    return options.open({ anchor: request.anchor, content: request.content });
  });

  ipcMain.handle(IPC_CHANNELS.railPopoverUpdate, (_event, raw: unknown): void => {
    if (!isRailPopoverContent(raw)) throw new Error("rail-popover:update expects a menu content");
    options.update(raw);
  });

  ipcMain.handle(IPC_CHANNELS.railPopoverClose, (_event, raw: unknown): void => {
    options.close(raw === "escape" ? "escape" : "request");
  });

  ipcMain.handle(IPC_CHANNELS.railPopoverGetState, () => options.getState());

  ipcMain.handle(IPC_CHANNELS.railPopoverReportHeight, (_event, raw: unknown): void => {
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      throw new Error("rail-popover:report-height expects a finite number");
    }
    options.reportHeight(raw);
  });

  ipcMain.handle(IPC_CHANNELS.railPopoverSelect, (_event, raw: unknown): void => {
    if (!isRailPopoverSelection(raw)) {
      throw new Error("rail-popover:select expects a menu and a non-empty id");
    }
    options.select(raw);
  });

  ipcMain.handle(IPC_CHANNELS.railPopoverOpenSoundSettings, () => options.openSoundSettings());
}
