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

function options(
  overrides: Partial<Parameters<typeof registerSessionWindowIpc>[0]> = {},
): Parameters<typeof registerSessionWindowIpc>[0] {
  return { onLayout: vi.fn(), getSide: () => "right", broadcast: vi.fn(), ...overrides };
}

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
});

describe("session window IPC", () => {
  it("hands a valid layout to onLayout", async () => {
    const layouts: SessionWindowLayout[] = [];
    registerSessionWindowIpc(options({ onLayout: (layout) => layouts.push(layout) }));

    await invoke(IPC_CHANNELS.sessionWindowSetLayout, { widget: "expanded" });

    expect(layouts).toEqual([{ widget: "expanded" }]);
  });

  it("rejects a payload that is not a layout, without calling onLayout", async () => {
    const layouts: SessionWindowLayout[] = [];
    registerSessionWindowIpc(options({ onLayout: (layout) => layouts.push(layout) }));

    await expect(
      invoke(IPC_CHANNELS.sessionWindowSetLayout, { widget: "enormous" }),
    ).rejects.toThrow(/layout/);
    expect(layouts).toEqual([]);
  });

  it("answers which edge the rail is on, read live", async () => {
    let side: "left" | "right" = "right";
    registerSessionWindowIpc(options({ getSide: () => side }));

    expect(await invoke(IPC_CHANNELS.sessionWindowGetSide)).toBe("right");
    side = "left";
    expect(await invoke(IPC_CHANNELS.sessionWindowGetSide)).toBe("left");
  });

  it("broadcasts an edge change to every window", () => {
    const broadcast = vi.fn();
    const ipc = registerSessionWindowIpc(options({ broadcast }));

    ipc.broadcastSide("left");

    expect(broadcast).toHaveBeenCalledWith(IPC_CHANNELS.sessionWindowSideChanged, "left");
  });
});
