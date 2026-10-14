import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserWindow, ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import type { ResolvedScreenSource } from "../capture/display-sources";
import type { LogRecord } from "@shared/types/log";
import { captureScreenshot } from "../capture/screenshot-capture";
import { clearSinks, registerSink, setLogLevel } from "../observability/log";
import type { SessionEventLog } from "../session/session-manager";
import { resolveScreenshotsRoot } from "../thread/screenshot-store";
import { registerThreadIpc } from "./thread.ipc";

/** A minimal in-memory `SessionEventLog` fake — this test only cares that `registerThreadIpc` appends/reads through whatever event log it is given, not about a specific backing store (the real, file-backed `SessionManager.eventLog` is exercised directly in `session-manager.test.ts`). */
function createInMemoryEventLog(): SessionEventLog {
  const events: SessionEvent[] = [];
  return {
    append: async (event) => {
      events.push(event);
    },
    readAll: async () => [...events],
  };
}

/**
 * Mirrors `profiles.ipc.test.ts`/`permissions.test.ts`'s established pattern
 * for unit-testing a file that has to call live Electron APIs
 * (`ipcMain.handle`, `BrowserWindow.getAllWindows`) without a live Electron
 * process. `../capture/screenshot-capture` is mocked separately — it needs a
 * real `desktopCapturer`, which is exactly the "thin Electron-wrapper module
 * with no dedicated test" this codebase's own Phase 4 precedent already
 * established for `capture-devices.ts`.
 */
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn() },
}));

vi.mock("../capture/screenshot-capture", () => ({
  captureScreenshot: vi.fn(),
}));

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

const FAKE_SOURCE: ResolvedScreenSource = { id: "screen:0:0", name: "Screen 1", displayId: "1" };

let userData: string;
let eventLog: SessionEventLog;
let screenshotsRoot: string;
let sentTo: { channel: string; payload: unknown }[];

beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "overlay-desktop-thread-ipc-"));
  eventLog = createInMemoryEventLog();
  screenshotsRoot = resolveScreenshotsRoot(userData);

  vi.mocked(ipcMain.handle).mockClear();
  vi.mocked(captureScreenshot).mockReset();

  sentTo = [];
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
    {
      webContents: {
        send: (channel: string, payload: unknown) => sentTo.push({ channel, payload }),
      },
      // biome-ignore-next: only the two members above are ever touched by this module
    } as unknown as InstanceType<typeof BrowserWindow>,
  ]);
});

afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

describe("registerThreadIpc", () => {
  it("thread:get-events returns whatever the event log currently holds", async () => {
    registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => screenshotsRoot,
      getCaptureDisplayId: () => null,
    });
    await eventLog.append({ t: 1, kind: "checklist", itemId: "c1", status: "done" });

    await expect(invoke("thread:get-events")).resolves.toEqual([
      { t: 1, kind: "checklist", itemId: "c1", status: "done" },
    ]);
  });

  it("thread:capture-screenshot saves the PNG, appends a screen event with a relative imageRef, and broadcasts it", async () => {
    vi.mocked(captureScreenshot).mockResolvedValue({
      source: FAKE_SOURCE,
      pngBuffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    });
    registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => screenshotsRoot,
      getCaptureDisplayId: () => "1",
    });

    const event = await invoke<{ t: number; kind: string; imageRef: string } | null>(
      "thread:capture-screenshot",
    );

    expect(event).not.toBeNull();
    expect(event?.kind).toBe("screen");
    expect(event?.imageRef.startsWith("screenshots/")).toBe(true);
    expect(event?.imageRef).not.toMatch(/^data:/);

    await expect(eventLog.readAll()).resolves.toEqual([event]);
    expect(sentTo).toEqual([
      { channel: "thread:event-appended", payload: event },
      { channel: "thread:screenshot-captured", payload: undefined },
    ]);
  });

  it("thread:capture-screenshot-for-ask saves an attachment without appending a standalone screen event", async () => {
    vi.mocked(captureScreenshot).mockResolvedValue({
      source: FAKE_SOURCE,
      pngBuffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    });
    registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => screenshotsRoot,
      getCaptureDisplayId: () => "1",
    });

    const attachment = await invoke<{ imageRef: string } | null>(
      "thread:capture-screenshot-for-ask",
    );

    expect(attachment?.imageRef).toMatch(/^screenshots\//);
    await expect(eventLog.readAll()).resolves.toEqual([]);
    // No thread event, but the rail still learns a screenshot was taken.
    expect(sentTo).toEqual([{ channel: "thread:screenshot-captured", payload: undefined }]);
  });

  it("thread:capture-screenshot logs the display id and the real error text under err.message, and rethrows when the capture itself throws", async () => {
    clearSinks();
    setLogLevel("debug");
    const records: LogRecord[] = [];
    registerSink({ name: "capture-failed-collector", write: (r) => records.push(r) });
    vi.mocked(captureScreenshot).mockRejectedValue(new Error("desktopCapturer exploded"));
    registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => screenshotsRoot,
      getCaptureDisplayId: () => "1",
    });

    await expect(invoke("thread:capture-screenshot")).rejects.toThrow("desktopCapturer exploded");

    const capturedFailed = records.find((r) => r.level === "error");
    expect(capturedFailed).toBeDefined();
    expect(capturedFailed?.fields?.displayId).toBe("1");
    expect(capturedFailed?.fields?.fn).toBe("thread.ipc:capture.failed");
    // `err.message` is the sanctioned free-text channel: the real error
    // text must survive there, not be dropped to a `messageChars` count.
    expect(capturedFailed?.err?.message).toBe("desktopCapturer exploded");
    clearSinks();
  });

  it("thread:capture-screenshot returns null and appends nothing when no screen source is available", async () => {
    vi.mocked(captureScreenshot).mockResolvedValue(null);
    registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => screenshotsRoot,
      getCaptureDisplayId: () => null,
    });

    await expect(invoke("thread:capture-screenshot")).resolves.toBeNull();
    await expect(eventLog.readAll()).resolves.toEqual([]);
    expect(sentTo).toEqual([]);
  });

  it("thread:get-screenshot rejects a non-string imageRef before touching disk", async () => {
    registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => screenshotsRoot,
      getCaptureDisplayId: () => null,
    });
    await expect(invoke("thread:get-screenshot", 42)).rejects.toThrow(/expects a string/);
  });

  it("thread:get-screenshot round-trips a screenshot saved via thread:capture-screenshot", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    vi.mocked(captureScreenshot).mockResolvedValue({ source: FAKE_SOURCE, pngBuffer: png });
    registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => screenshotsRoot,
      getCaptureDisplayId: () => null,
    });

    const event = await invoke<{ imageRef: string }>("thread:capture-screenshot");
    const dataUrl = await invoke<string | null>("thread:get-screenshot", event.imageRef);

    expect(dataUrl).toBe(`data:image/png;base64,${png.toString("base64")}`);
  });

  it("navigate() broadcasts the action to every window", () => {
    const ipc = registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => screenshotsRoot,
      getCaptureDisplayId: () => null,
    });

    ipc.navigate("next-answer");

    expect(sentTo).toEqual([{ channel: "thread:navigate", payload: "next-answer" }]);
  });

  it("thread:capture-screenshot returns null and never calls captureScreenshot when no session is active (docs/execution-plan.md Phase 9)", async () => {
    registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => null,
      getCaptureDisplayId: () => null,
    });

    await expect(invoke("thread:capture-screenshot")).resolves.toBeNull();
    expect(captureScreenshot).not.toHaveBeenCalled();
    expect(sentTo).toEqual([]);
  });

  it("thread:get-screenshot returns null (not an error) when no session is active", async () => {
    registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => null,
      getCaptureDisplayId: () => null,
    });

    await expect(invoke("thread:get-screenshot", "screenshots/x.png")).resolves.toBeNull();
  });

  it("appendAndBroadcast() appends the event and broadcasts exactly one thread:event-appended (the seam the transcription engine appends speech through)", async () => {
    const ipc = registerThreadIpc({
      eventLog,
      getScreenshotsRoot: () => screenshotsRoot,
      getCaptureDisplayId: () => null,
    });
    const event: SessionEvent = { t: 42, kind: "speech", speaker: "them", text: "hello" };

    await ipc.appendAndBroadcast(event);

    await expect(eventLog.readAll()).resolves.toEqual([event]);
    expect(sentTo).toEqual([{ channel: "thread:event-appended", payload: event }]);
  });
});
