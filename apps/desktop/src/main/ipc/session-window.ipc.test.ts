import type { BrowserWindow } from "electron";
import { ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type SessionWindowLayout } from "@shared/types";
import { registerSessionWindowIpc } from "./session-window.ipc";

/** Same pattern as `session.ipc.test.ts`: unit-test a module that calls live Electron APIs (`ipcMain.handle`) without a live Electron process. */
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function getHandlers(): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    handlers.set(call[0] as string, call[1] as Handler);
  }
  return handlers;
}

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = getHandlers().get(channel);
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return handler({}, ...args) as Promise<T>;
}

/** A window stand-in: `broadcastTogglePanel` only ever touches `webContents.send`. */
function fakeWindow(sent: { channel: string; payload: unknown }[]): BrowserWindow {
  return {
    webContents: {
      send: (channel: string, payload: unknown) => sent.push({ channel, payload }),
    },
  } as unknown as BrowserWindow;
}

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
});

describe("session window IPC", () => {
  it("hands a valid layout to onLayout", async () => {
    const layouts: SessionWindowLayout[] = [];
    registerSessionWindowIpc({
      onLayout: (layout) => layouts.push(layout),
      getSessionWindow: () => null,
    });

    await invoke(IPC_CHANNELS.sessionWindowSetLayout, { widget: "expanded", panel: false });

    expect(layouts).toEqual([{ widget: "expanded", panel: false }]);
  });

  it("rejects a payload that is not a layout, without calling onLayout", async () => {
    const layouts: SessionWindowLayout[] = [];
    registerSessionWindowIpc({
      onLayout: (layout) => layouts.push(layout),
      getSessionWindow: () => null,
    });

    await expect(
      invoke(IPC_CHANNELS.sessionWindowSetLayout, { widget: "enormous", panel: false }),
    ).rejects.toThrow(/layout/);
    expect(layouts).toEqual([]);
  });

  it("broadcastTogglePanel sends the toggle to the session window", () => {
    const sent: { channel: string; payload: unknown }[] = [];
    const window = fakeWindow(sent);
    const ipc = registerSessionWindowIpc({
      onLayout: () => {},
      getSessionWindow: () => window,
    });

    ipc.broadcastTogglePanel();

    expect(sent).toEqual([{ channel: IPC_CHANNELS.sessionWindowTogglePanel, payload: undefined }]);
  });

  it("broadcastTogglePanel does nothing when there is no session window", () => {
    const sent: { channel: string; payload: unknown }[] = [];
    const ipc = registerSessionWindowIpc({
      onLayout: () => {},
      getSessionWindow: () => null,
    });

    ipc.broadcastTogglePanel();

    expect(sent).toEqual([]);
  });
});
