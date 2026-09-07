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

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
});

describe("session window IPC", () => {
  it("hands a valid layout to onLayout", async () => {
    const layouts: SessionWindowLayout[] = [];
    registerSessionWindowIpc({ onLayout: (layout) => layouts.push(layout) });

    await invoke(IPC_CHANNELS.sessionWindowSetLayout, { widget: "expanded", panel: false });

    expect(layouts).toEqual([{ widget: "expanded", panel: false }]);
  });

  it("rejects a payload that is not a layout, without calling onLayout", async () => {
    const layouts: SessionWindowLayout[] = [];
    registerSessionWindowIpc({ onLayout: (layout) => layouts.push(layout) });

    await expect(
      invoke(IPC_CHANNELS.sessionWindowSetLayout, { widget: "enormous", panel: false }),
    ).rejects.toThrow(/layout/);
    expect(layouts).toEqual([]);
  });
});
