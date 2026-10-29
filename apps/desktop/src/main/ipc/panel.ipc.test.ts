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
    getMoved: () => false,
    returnToRail: vi.fn(),
    showTab: vi.fn(),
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

  it("reports whether the panel was placed by hand, read live", async () => {
    let moved = false;
    registerPanelIpc(options({ getMoved: () => moved }));
    const read = handlerFor(IPC_CHANNELS.panelGetMoved);

    expect(await read({})).toBe(false);
    moved = true;
    expect(await read({})).toBe(true);
  });

  it("broadcasts a moved change to every window", () => {
    const broadcast = vi.fn();
    registerPanelIpc(options({ broadcast })).broadcastMoved(true);

    expect(broadcast).toHaveBeenCalledWith(IPC_CHANNELS.panelMovedChanged, true);
  });

  it("returns the panel to the rail on request", async () => {
    const returnToRail = vi.fn();
    registerPanelIpc(options({ returnToRail }));

    await handlerFor(IPC_CHANNELS.panelReturnToRail)({});

    expect(returnToRail).toHaveBeenCalledTimes(1);
  });

  it("hands a valid tab to showTab and rejects anything else", async () => {
    const showTab = vi.fn();
    registerPanelIpc(options({ showTab }));
    const show = handlerFor(IPC_CHANNELS.panelShowTab);

    await show({}, "checklist");
    expect(showTab).toHaveBeenCalledWith("checklist");

    await show({}, "script");
    expect(showTab).toHaveBeenCalledWith("script");

    expect(() => show({}, "settings")).toThrow(/panel tab/);
    expect(showTab).toHaveBeenCalledTimes(2);
  });

  it("remembers the tab the panel reports, broadcasts changes only, and answers reads", async () => {
    const broadcast = vi.fn();
    registerPanelIpc(options({ broadcast }));
    const report = handlerFor(IPC_CHANNELS.panelReportTab);
    const read = handlerFor(IPC_CHANNELS.panelGetTab);

    expect(await read({})).toBe("thread");
    await report({}, "checklist");
    await report({}, "checklist");

    expect(await read({})).toBe("checklist");
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(broadcast).toHaveBeenCalledWith(IPC_CHANNELS.panelTabChanged, "checklist");
    expect(() => report({}, "nope")).toThrow(/panel tab/);
  });
});
