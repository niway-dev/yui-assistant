import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ipcMain } from "electron";
import { IPC_CHANNELS, type CallAudioBeginPartInput } from "@shared/types";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { createCallAudioStore, type CallAudioStore } from "../call-audio/call-audio-store";
import { registerCallAudioIpc, type CallAudioIpc, type SaveDialogOptions } from "./call-audio.ipc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() }, dialog: { showSaveDialog: vi.fn() } }));

type Handler = (event: { sender: unknown }, ...args: unknown[]) => unknown;

const SESSION_WINDOW = { id: "session-window" };
const MAIN_WINDOW = { id: "main-window" };

function handler(channel: string): Handler {
  const call = vi.mocked(ipcMain.handle).mock.calls.findLast((c) => c[0] === channel);
  if (!call) throw new Error(`no handler for ${channel}`);
  return call[1] as Handler;
}

async function invoke<T>(sender: unknown, channel: string, ...args: unknown[]): Promise<T> {
  return (await handler(channel)({ sender }, ...args)) as T;
}

const begin = (sessionId: string): CallAudioBeginPartInput => ({
  sessionId,
  startedAt: 1_000,
  sampleRate: 16_000,
  bitrate: 32_000,
  tracks: [{ track: "me", source: "mic", device: null }],
});

let root: string;
let store: CallAudioStore;
let active: string | null;
let broadcasts: { channel: string; payload: unknown }[];
let saveDialog: Mock<
  (options: SaveDialogOptions) => Promise<{ canceled: boolean; filePath?: string }>
>;
let ipc: CallAudioIpc;

beforeEach(async () => {
  vi.mocked(ipcMain.handle).mockClear();
  root = await mkdtemp(join(tmpdir(), "call-audio-ipc-"));
  for (const id of ["live", "other"]) {
    await mkdir(join(root, id), { recursive: true });
    await writeFile(
      join(root, id, "session.json"),
      JSON.stringify({ sessionId: id, endedAt: null }),
    );
  }
  store = createCallAudioStore(root);
  active = "live";
  broadcasts = [];
  saveDialog = vi.fn();
  ipc = registerCallAudioIpc({
    store,
    getActiveSessionId: () => active,
    isSessionWindow: (sender) => (sender as unknown) === SESSION_WINDOW,
    getRetentionDays: () => 30,
    broadcast: (channel, payload) => broadcasts.push({ channel, payload }),
    showSaveDialog: saveDialog,
    writeExportFile: (path, bytes) => writeFile(path, bytes),
    now: () => 5_000,
    scheduleRetention: false,
  });
});

afterEach(async () => {
  ipc.dispose();
  await store.closeAll();
  await rm(root, { recursive: true, force: true });
});

describe("call audio IPC", () => {
  it("records the active session from the session window and announces the finished part", async () => {
    const { partIndex } = await invoke<{ partIndex: number }>(
      SESSION_WINDOW,
      IPC_CHANNELS.callAudioBeginPart,
      begin("live"),
    );
    await invoke(SESSION_WINDOW, IPC_CHANNELS.callAudioWrite, {
      sessionId: "live",
      partIndex,
      file: "audio",
      position: null,
      bytes: new Uint8Array([1, 2]),
    });
    await invoke(SESSION_WINDOW, IPC_CHANNELS.callAudioEndPart, {
      sessionId: "live",
      partIndex,
      durationMs: 20,
      gaps: [],
    });

    const manifest = await invoke<{ status: string }>(
      MAIN_WINDOW,
      IPC_CHANNELS.callAudioGetManifest,
      "live",
    );
    expect(manifest.status).toBe("complete");
    expect(broadcasts).toContainEqual({ channel: IPC_CHANNELS.callAudioChanged, payload: "live" });
  });

  it("refuses to record into a session other than the active one", async () => {
    await expect(
      invoke(SESSION_WINDOW, IPC_CHANNELS.callAudioBeginPart, begin("other")),
    ).rejects.toThrow();
    expect(await store.readManifest("other")).toBeNull();
  });

  it("refuses recording from any window but the session window", async () => {
    await expect(
      invoke(MAIN_WINDOW, IPC_CHANNELS.callAudioBeginPart, begin("live")),
    ).rejects.toThrow();
    await invoke(SESSION_WINDOW, IPC_CHANNELS.callAudioBeginPart, begin("live"));
    await expect(
      invoke(MAIN_WINDOW, IPC_CHANNELS.callAudioWrite, {
        sessionId: "live",
        partIndex: 0,
        file: "audio",
        position: null,
        bytes: new Uint8Array([1]),
      }),
    ).rejects.toThrow();
  });

  it("refuses to record with no session running", async () => {
    active = null;
    await expect(
      invoke(SESSION_WINDOW, IPC_CHANNELS.callAudioBeginPart, begin("live")),
    ).rejects.toThrow();
  });

  it("lets a part finish after its session closed elsewhere, so the audio is not left half written", async () => {
    await invoke(SESSION_WINDOW, IPC_CHANNELS.callAudioBeginPart, begin("live"));
    active = null;
    await invoke(SESSION_WINDOW, IPC_CHANNELS.callAudioEndPart, {
      sessionId: "live",
      partIndex: 0,
      durationMs: 0,
      gaps: [],
    });
    expect((await store.readManifest("live"))?.status).toBe("complete");
  });

  it("refuses a malformed id on the read channels", async () => {
    await expect(invoke(MAIN_WINDOW, IPC_CHANNELS.callAudioGetManifest, "../x")).rejects.toThrow();
    await expect(
      invoke(MAIN_WINDOW, IPC_CHANNELS.callAudioRead, {
        sessionId: "../x",
        partIndex: 0,
        file: "audio",
        offset: 0,
        length: 1,
      }),
    ).rejects.toThrow();
  });

  it("deletes a stored call's audio and announces it, but never the call being recorded", async () => {
    active = "other";
    await mkdir(join(root, "done"), { recursive: true });
    await writeFile(join(root, "done", "session.json"), JSON.stringify({ endedAt: 1 }));
    await store.beginPart(begin("done"));
    await store.endPart({ sessionId: "done", partIndex: 0, durationMs: 0, gaps: [] });

    await invoke(MAIN_WINDOW, IPC_CHANNELS.callAudioDelete, "done");
    expect((await store.readManifest("done"))?.status).toBe("deleted");
    expect(broadcasts).toContainEqual({ channel: IPC_CHANNELS.callAudioChanged, payload: "done" });

    await expect(invoke(MAIN_WINDOW, IPC_CHANNELS.callAudioDelete, "other")).rejects.toThrow();
  });

  it("refuses an export while a session runs, without opening the save dialog", async () => {
    active = "live";
    const result = await invoke(MAIN_WINDOW, IPC_CHANNELS.callAudioSaveExport, {
      sessionId: "other",
      kind: "audio-mixed",
      suggestedName: "call.wav",
      mimeType: "audio/wav",
      bytes: new Uint8Array([1]),
    });
    expect(result).toEqual({ savedTo: null, refused: "session-active" });
    expect(saveDialog).not.toHaveBeenCalled();
  });

  it("saves an export where the person picked and reports a cancel as null", async () => {
    active = null;
    const target = join(root, "export.srt");
    saveDialog.mockResolvedValueOnce({ canceled: false, filePath: target });
    const input = {
      sessionId: "other",
      kind: "transcript",
      suggestedName: "call.srt",
      mimeType: "text/plain",
      bytes: new Uint8Array([104, 105]),
    };
    expect(await invoke(MAIN_WINDOW, IPC_CHANNELS.callAudioSaveExport, input)).toEqual({
      savedTo: target,
    });
    expect(await readFile(target, "utf8")).toBe("hi");

    saveDialog.mockResolvedValueOnce({ canceled: true, filePath: undefined });
    expect(await invoke(MAIN_WINDOW, IPC_CHANNELS.callAudioSaveExport, input)).toEqual({
      savedTo: null,
    });
  });

  it("offers only a bare file name to the save dialog, never a path from the renderer", async () => {
    active = null;
    saveDialog.mockResolvedValueOnce({ canceled: true });
    await invoke(MAIN_WINDOW, IPC_CHANNELS.callAudioSaveExport, {
      sessionId: "other",
      kind: "transcript",
      suggestedName: "../../etc/passwd",
      mimeType: "text/plain",
      bytes: new Uint8Array([1]),
    });
    expect(saveDialog.mock.calls[0]![0]).toMatchObject({ defaultPath: "passwd" });
  });
});
