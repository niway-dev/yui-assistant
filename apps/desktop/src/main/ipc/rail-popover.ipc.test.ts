import { ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "@shared/types";
import { registerRailPopoverIpc, type RegisterRailPopoverIpcOptions } from "./rail-popover.ipc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function handlerFor(channel: string): Handler {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) return call[1] as Handler;
  }
  throw new Error(`no handler registered for ${channel}`);
}

function options(
  overrides: Partial<RegisterRailPopoverIpcOptions> = {},
): RegisterRailPopoverIpcOptions {
  return {
    open: vi.fn(() => true),
    update: vi.fn(),
    close: vi.fn(),
    select: vi.fn(),
    reportHeight: vi.fn(),
    getState: vi.fn(() => null),
    openSoundSettings: vi.fn(),
    ...overrides,
  };
}

const ANCHOR = { x: 12, y: 300, width: 256, height: 48 };
const DISPLAY = { menu: "display", selectedId: "1" };

beforeEach(() => vi.mocked(ipcMain.handle).mockClear());

describe("rail popover IPC", () => {
  it("opens a menu from a valid anchor and content, and answers with whether it opened", async () => {
    const open = vi.fn(() => false);
    registerRailPopoverIpc(options({ open }));

    const answer = await handlerFor(IPC_CHANNELS.railPopoverOpen)(
      {},
      { anchor: ANCHOR, content: DISPLAY },
    );

    expect(open).toHaveBeenCalledWith({ anchor: ANCHOR, content: DISPLAY });
    expect(answer).toBe(false);
  });

  it("rejects an open with a malformed anchor or content", () => {
    const open = vi.fn();
    registerRailPopoverIpc(options({ open }));
    const handler = handlerFor(IPC_CHANNELS.railPopoverOpen);

    expect(() => handler({}, { anchor: { x: 1 }, content: DISPLAY })).toThrow(/anchor/);
    expect(() => handler({}, { anchor: ANCHOR, content: { menu: "mic" } })).toThrow(/anchor/);
    expect(() => handler({}, null)).toThrow();
    expect(open).not.toHaveBeenCalled();
  });

  it("rejects an update with malformed content", () => {
    const update = vi.fn();
    registerRailPopoverIpc(options({ update }));

    expect(() => handlerFor(IPC_CHANNELS.railPopoverUpdate)({}, { menu: "nope" })).toThrow();
    handlerFor(IPC_CHANNELS.railPopoverUpdate)({}, DISPLAY);
    expect(update).toHaveBeenCalledWith(DISPLAY);
  });

  /** A renderer can only give two reasons; blur, select, session-ended and rail-moved are main's own. */
  it("takes only escape from a renderer, and treats anything else as a plain request", () => {
    const close = vi.fn();
    registerRailPopoverIpc(options({ close }));
    const handler = handlerFor(IPC_CHANNELS.railPopoverClose);

    handler({}, "escape");
    handler({}, undefined);
    handler({}, "session-ended");

    expect(close.mock.calls).toEqual([["escape"], ["request"], ["request"]]);
  });

  it("validates a selection and a height", () => {
    const select = vi.fn();
    const reportHeight = vi.fn();
    registerRailPopoverIpc(options({ select, reportHeight }));

    handlerFor(IPC_CHANNELS.railPopoverSelect)({}, { menu: "mic", id: "usb" });
    expect(select).toHaveBeenCalledWith({ menu: "mic", id: "usb" });
    expect(() => handlerFor(IPC_CHANNELS.railPopoverSelect)({}, { menu: "mic", id: "" })).toThrow();

    handlerFor(IPC_CHANNELS.railPopoverReportHeight)({}, 312);
    expect(reportHeight).toHaveBeenCalledWith(312);
    expect(() => handlerFor(IPC_CHANNELS.railPopoverReportHeight)({}, Number.NaN)).toThrow();
    expect(() => handlerFor(IPC_CHANNELS.railPopoverReportHeight)({}, "12")).toThrow();
  });

  it("reads the state and opens Sound settings through its owner", async () => {
    const getState = vi.fn(() => ({ menu: "display" }) as never);
    const openSoundSettings = vi.fn();
    registerRailPopoverIpc(options({ getState, openSoundSettings }));

    expect(await handlerFor(IPC_CHANNELS.railPopoverGetState)({})).toEqual({ menu: "display" });
    await handlerFor(IPC_CHANNELS.railPopoverOpenSoundSettings)({});
    expect(openSoundSettings).toHaveBeenCalledTimes(1);
  });
});
