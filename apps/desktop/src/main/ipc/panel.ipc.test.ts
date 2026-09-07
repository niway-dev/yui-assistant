import { ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "@shared/types";
import { registerPanelIpc, type PanelIpcOptions } from "./panel.ipc";

/** Same pattern as `session-window.ipc.test.ts`: unit-test a module that calls live Electron APIs (`ipcMain.handle`) without a live Electron process. */
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function handlerFor(channel: string): Handler {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) return call[1] as Handler;
  }
  throw new Error(`no handler registered for ${channel}`);
}

function options(overrides: Partial<PanelIpcOptions> = {}): PanelIpcOptions {
  return {
    collapse: vi.fn(),
    isVisible: () => true,
    broadcast: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
});

describe("panel IPC", () => {
  it("asks its caller to collapse the panel when the collapse channel fires", async () => {
    const collapse = vi.fn();
    registerPanelIpc(options({ collapse }));

    await handlerFor(IPC_CHANNELS.panelCollapse)({});

    expect(collapse).toHaveBeenCalledTimes(1);
  });

  it("collapses nothing merely by being registered", () => {
    const collapse = vi.fn();
    registerPanelIpc(options({ collapse }));

    expect(collapse).not.toHaveBeenCalled();
  });

  /** Read live, never a value captured at registration — the panel can be shown or hidden by three different triggers between two reads. */
  it("reports the panel's visibility as it is at the moment of the call", async () => {
    let visible = false;
    registerPanelIpc(options({ isVisible: () => visible }));
    const read = handlerFor(IPC_CHANNELS.panelIsVisible);

    expect(await read({})).toBe(false);
    visible = true;
    expect(await read({})).toBe(true);
  });

  it("broadcasts a visibility change to every window", () => {
    const broadcast = vi.fn();
    const ipc = registerPanelIpc(options({ broadcast }));

    ipc.broadcastVisibility(false);

    expect(broadcast).toHaveBeenCalledWith(IPC_CHANNELS.panelVisibilityChanged, false);
  });
});
