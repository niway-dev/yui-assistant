import { BrowserWindow, ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type FreeSessionsView } from "@shared/types";
import { registerFreeSessionsIpc } from "./free-sessions.ipc";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn() },
}));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function invoke<T>(channel: string, ...args: unknown[]): T {
  let handler: Handler | undefined;
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) handler = call[1] as Handler;
  }
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return handler({}, ...args) as T;
}

const VIEW: FreeSessionsView = {
  local: { used: 3, included: 3 },
  account: { used: 2, included: 5 },
  enforcement: "soft",
  next: "open",
  canSignIn: true,
};

let sent: Array<{ window: number; channel: string; payload: unknown }>;
let changeListener: ((view: FreeSessionsView) => void) | null;

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
  sent = [];
  changeListener = null;
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue(
    [0, 1].map(
      (window) =>
        ({
          isDestroyed: () => false,
          webContents: {
            isDestroyed: () => false,
            send: (channel: string, payload: unknown) => sent.push({ window, channel, payload }),
          },
        }) as unknown as InstanceType<typeof BrowserWindow>,
    ),
  );
});

describe("free-sessions IPC", () => {
  it("answers free-sessions:get with the service's view", () => {
    registerFreeSessionsIpc({
      service: {
        getView: () => VIEW,
        onChange: (listener) => {
          changeListener = listener;
          return () => {};
        },
      },
    });
    expect(invoke(IPC_CHANNELS.freeSessionsGet)).toEqual(VIEW);
  });

  it("broadcasts free-sessions:changed to every window", () => {
    registerFreeSessionsIpc({
      service: {
        getView: () => VIEW,
        onChange: (listener) => {
          changeListener = listener;
          return () => {};
        },
      },
    });
    changeListener?.(VIEW);
    expect(sent).toEqual([
      { window: 0, channel: IPC_CHANNELS.freeSessionsChanged, payload: VIEW },
      { window: 1, channel: IPC_CHANNELS.freeSessionsChanged, payload: VIEW },
    ]);
  });
});
