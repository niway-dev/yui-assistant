import { ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "@shared/types";
import type { LogRecord } from "@shared/types/log";
import { clearSinks, registerSink, setLogLevel } from "../observability/log";
import { registerLogIpc } from "./log.ipc";

/** Same established pattern `ask-cutoff.ipc.test.ts` already uses. */
vi.mock("electron", () => ({ ipcMain: { on: vi.fn(), removeAllListeners: vi.fn() } }));

type Handler = (event: { sender: unknown }, payload: unknown) => void;

/** The most recently registered handler — real `ipcMain.removeAllListeners` clears every earlier one, so the live handler is always the last `.on` call, not the first. */
function getHandler(): Handler {
  const calls = vi
    .mocked(ipcMain.on)
    .mock.calls.filter(([channel]) => channel === IPC_CHANNELS.logRecord);
  const call = calls.at(-1);
  if (!call) throw new Error(`no handler registered for ${IPC_CHANNELS.logRecord}`);
  return call[1] as Handler;
}

function collector(): LogRecord[] {
  const records: LogRecord[] = [];
  registerSink({ name: "collector", write: (r) => records.push(r) });
  return records;
}

const WIDGET_SENDER = { name: "widget" } as unknown as Electron.WebContents;
const OTHER_SENDER = { name: "unowned" } as unknown as Electron.WebContents;

beforeEach(() => {
  clearSinks();
  setLogLevel("debug");
  vi.mocked(ipcMain.on).mockClear();
});

afterEach(() => {
  clearSinks();
  setLogLevel("info");
});

describe("registerLogIpc", () => {
  it("accepts a well-formed record and stamps origin from the sending window's surface", () => {
    const records = collector();
    registerLogIpc({
      getSurfaceForWebContents: (wc) => (wc === WIDGET_SENDER ? "widget" : null),
    });
    const handler = getHandler();

    handler({ sender: WIDGET_SENDER }, { level: "info", event: "widget.mounted" });

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: "info", event: "widget.mounted", origin: "widget" });
  });

  it("drops a malformed record silently, counting it", () => {
    const records = collector();
    const ipc = registerLogIpc({
      getSurfaceForWebContents: (wc) => (wc === WIDGET_SENDER ? "widget" : null),
    });
    const handler = getHandler();

    handler({ sender: WIDGET_SENDER }, { level: "not-a-level", event: "widget.mounted" });
    handler({ sender: WIDGET_SENDER }, "not an object");
    handler({ sender: WIDGET_SENDER }, { event: "missing-level" });

    expect(records).toHaveLength(0);
    expect(ipc.droppedCount()).toBe(3);
  });

  /**
   * A renderer is untrusted input exactly like every other IPC payload —
   * before this fix `isLogRecordInput` only checked `err.message`, so a
   * non-string `err.stack` reached `redactMessage` (which only ever expects
   * a string) and threw INSIDE this `ipcMain.on` listener, breaking
   * logging's own rule that it never throws back at its caller.
   */
  it("rejects a record whose err.stack is not a string, rather than throwing", () => {
    const records = collector();
    const ipc = registerLogIpc({
      getSurfaceForWebContents: (wc) => (wc === WIDGET_SENDER ? "widget" : null),
    });
    const handler = getHandler();

    expect(() =>
      handler(
        { sender: WIDGET_SENDER },
        { level: "error", event: "boom", err: { message: "oops", stack: 42 } },
      ),
    ).not.toThrow();

    expect(records).toHaveLength(0);
    expect(ipc.droppedCount()).toBe(1);
  });

  it("caps a very long forwarded event string instead of writing it verbatim", () => {
    const records = collector();
    registerLogIpc({
      getSurfaceForWebContents: (wc) => (wc === WIDGET_SENDER ? "widget" : null),
    });
    const handler = getHandler();
    const longEvent = "x".repeat(5000);

    handler({ sender: WIDGET_SENDER }, { level: "info", event: longEvent });

    expect(records).toHaveLength(1);
    expect(records[0]!.event.length).toBeLessThan(5000);
  });

  it("drops a record from a WebContents it cannot map to a known surface", () => {
    const records = collector();
    const ipc = registerLogIpc({
      getSurfaceForWebContents: (wc) => (wc === WIDGET_SENDER ? "widget" : null),
    });
    const handler = getHandler();

    handler({ sender: OTHER_SENDER }, { level: "info", event: "whatever" });

    expect(records).toHaveLength(0);
    expect(ipc.droppedCount()).toBe(1);
  });

  it("replaces rather than stacks its listener when called a second time", () => {
    const records = collector();
    registerLogIpc({ getSurfaceForWebContents: () => null });
    registerLogIpc({ getSurfaceForWebContents: (wc) => (wc === WIDGET_SENDER ? "widget" : null) });

    expect(ipcMain.removeAllListeners).toHaveBeenCalledWith(IPC_CHANNELS.logRecord);
    // Only the second handler's mapping is live — a stacked first listener
    // would still drop this, since its mapping always returns null.
    getHandler()({ sender: WIDGET_SENDER }, { level: "info", event: "widget.mounted" });
    expect(records).toHaveLength(1);
  });
});
