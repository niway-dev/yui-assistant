import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserWindow, ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResolvedScreenSource } from "../capture/display-sources";
import { captureScreenshot } from "../capture/screenshot-capture";
import { resolveScreenshotsRoot } from "../thread/screenshot-store";
import { createSessionEventLog, resolveSessionEventLogPath } from "../thread/session-event-log";
import { registerThreadIpc } from "./thread.ipc";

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
let eventLog: ReturnType<typeof createSessionEventLog>;
let screenshotsRoot: string;
let sentTo: { channel: string; payload: unknown }[];

beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "overlay-desktop-thread-ipc-"));
  eventLog = createSessionEventLog(resolveSessionEventLogPath(userData));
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
    registerThreadIpc({ eventLog, screenshotsRoot, getCaptureDisplayId: () => null });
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
    registerThreadIpc({ eventLog, screenshotsRoot, getCaptureDisplayId: () => "1" });

    const event = await invoke<{ t: number; kind: string; imageRef: string } | null>(
      "thread:capture-screenshot",
    );

    expect(event).not.toBeNull();
    expect(event?.kind).toBe("screen");
    expect(event?.imageRef.startsWith("screenshots/")).toBe(true);
    expect(event?.imageRef).not.toMatch(/^data:/);

    await expect(eventLog.readAll()).resolves.toEqual([event]);
    expect(sentTo).toEqual([{ channel: "thread:event-appended", payload: event }]);
  });

  it("thread:capture-screenshot returns null and appends nothing when no screen source is available", async () => {
    vi.mocked(captureScreenshot).mockResolvedValue(null);
    registerThreadIpc({ eventLog, screenshotsRoot, getCaptureDisplayId: () => null });

    await expect(invoke("thread:capture-screenshot")).resolves.toBeNull();
    await expect(eventLog.readAll()).resolves.toEqual([]);
    expect(sentTo).toEqual([]);
  });

  it("thread:get-screenshot rejects a non-string imageRef before touching disk", async () => {
    registerThreadIpc({ eventLog, screenshotsRoot, getCaptureDisplayId: () => null });
    await expect(invoke("thread:get-screenshot", 42)).rejects.toThrow(/expects a string/);
  });

  it("thread:get-screenshot round-trips a screenshot saved via thread:capture-screenshot", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    vi.mocked(captureScreenshot).mockResolvedValue({ source: FAKE_SOURCE, pngBuffer: png });
    registerThreadIpc({ eventLog, screenshotsRoot, getCaptureDisplayId: () => null });

    const event = await invoke<{ imageRef: string }>("thread:capture-screenshot");
    const dataUrl = await invoke<string | null>("thread:get-screenshot", event.imageRef);

    expect(dataUrl).toBe(`data:image/png;base64,${png.toString("base64")}`);
  });

  it("navigate() broadcasts the action to every window", () => {
    const ipc = registerThreadIpc({ eventLog, screenshotsRoot, getCaptureDisplayId: () => null });

    ipc.navigate("next-answer");

    expect(sentTo).toEqual([{ channel: "thread:navigate", payload: "next-answer" }]);
  });
});
