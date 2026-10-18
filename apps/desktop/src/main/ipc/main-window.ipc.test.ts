import { ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "@shared/types";
import { registerMainWindowIpc } from "./main-window.ipc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function handler(): Handler {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === IPC_CHANNELS.mainWindowSetMode) return call[1] as Handler;
  }
  throw new Error("no handler registered");
}

beforeEach(() => vi.mocked(ipcMain.handle).mockClear());

describe("main window IPC", () => {
  it("applies a valid mode", () => {
    const setMode = vi.fn();
    registerMainWindowIpc({ setMode });
    handler()({}, "setup");
    expect(setMode).toHaveBeenCalledWith("setup");
  });

  it("rejects anything that is not a known mode", () => {
    const setMode = vi.fn();
    registerMainWindowIpc({ setMode });
    for (const bad of ["fullscreen", 1, null, undefined, {}]) {
      expect(() => handler()({}, bad)).toThrow();
    }
    expect(setMode).not.toHaveBeenCalled();
  });
});
