import { ipcMain } from "electron";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, PARAKEET_CATALOG, parakeetTotalBytes } from "@shared/types";
import type { DownloadOutcome } from "../transcription/model-download";
import type { DownloadParakeetModelOptions } from "../transcription/parakeet-download";
import { parakeetModelDirectory, sherpaBinaryPath } from "../transcription/sherpa-process";
import {
  registerTranscriptionModelIpc,
  type RegisterTranscriptionModelIpcOptions,
} from "./transcription-model.ipc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function handlerFor(channel: string): Handler {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) return call[1] as Handler;
  }
  throw new Error(`no handler registered for ${channel}`);
}

const ID = PARAKEET_CATALOG.id;
const TOTAL = parakeetTotalBytes(PARAKEET_CATALOG);
let userData: string;

beforeEach(async () => {
  vi.mocked(ipcMain.handle).mockClear();
  userData = await mkdtemp(join(tmpdir(), "transcription-model-ipc-"));
});

afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

function statfsWithFree(freeBytes: number): typeof statfs {
  const bsize = 4096;
  return (async () => ({
    bavail: Math.floor(freeBytes / bsize),
    bsize,
  })) as unknown as typeof statfs;
}

async function touch(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, "x");
}

async function installWeights(): Promise<void> {
  for (const entry of PARAKEET_CATALOG.files) {
    await touch(join(parakeetModelDirectory(userData), entry.file));
  }
}

function register(overrides: Partial<RegisterTranscriptionModelIpcOptions> = {}) {
  return registerTranscriptionModelIpc({
    userData,
    broadcast: vi.fn(),
    statfsImpl: statfsWithFree(100 * 1024 ** 3),
    ...overrides,
  });
}

/** A download that stays in flight until the test resolves it. */
function pendingDownload() {
  let resolve!: (outcome: DownloadOutcome) => void;
  const calls: DownloadParakeetModelOptions[] = [];
  const download = (options: DownloadParakeetModelOptions) => {
    calls.push(options);
    return new Promise<DownloadOutcome>((r) => (resolve = r));
  };
  return { download, calls, resolve: (outcome: DownloadOutcome) => resolve(outcome) };
}

describe("transcription model state", () => {
  it("reports a fresh machine: nothing on disk, engine missing, and the space the download needs", async () => {
    const ipc = register();
    const state = await ipc.modelState();

    expect(state).toMatchObject({
      id: ID,
      bytes: TOTAL,
      onDisk: false,
      engineReady: false,
      progress: null,
    });
    expect(state.diskCheck?.fits).toBe(true);
  });

  it("reports the checkpoint installed only when every file is present", async () => {
    await installWeights();
    await touch(sherpaBinaryPath(userData));
    const ipc = register();

    expect(await ipc.modelState()).toMatchObject({
      onDisk: true,
      engineReady: true,
      diskCheck: null,
    });
  });

  it("tells the space a download needs apart from the space that is free", async () => {
    const ipc = register({ statfsImpl: statfsWithFree(100 * 1024 ** 2) });
    expect((await ipc.modelState()).diskCheck?.fits).toBe(false);
  });
});

describe("transcription:model-download", () => {
  it("downloads into the directory the engine loads, and broadcasts progress", async () => {
    const broadcast = vi.fn();
    const fake = pendingDownload();
    register({ broadcast, download: fake.download });

    const outcome = handlerFor(IPC_CHANNELS.transcriptionModelDownload)({}, ID);
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    expect(fake.calls[0]!.modelDirectory).toBe(parakeetModelDirectory(userData));

    const progress = { modelId: ID, receivedBytes: 10, totalBytes: TOTAL };
    fake.calls[0]!.onProgress(progress);
    expect(broadcast).toHaveBeenCalledWith(
      IPC_CHANNELS.transcriptionModelProgressChanged,
      progress,
    );

    fake.resolve({ status: "done", path: parakeetModelDirectory(userData) });
    await expect(outcome).resolves.toEqual({
      status: "done",
      path: parakeetModelDirectory(userData),
    });
  });

  /**
   * A session that started before the model was on disk is `down` with
   * `model-missing`; the download finishing is what revives it (ADR-0036),
   * without the person restarting the session.
   */
  it("tells main the checkpoint is installed once a download finishes, and only then", async () => {
    const onInstalled = vi.fn();
    const fake = pendingDownload();
    register({ download: fake.download, onInstalled });

    const failed = handlerFor(IPC_CHANNELS.transcriptionModelDownload)({}, ID);
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    fake.resolve({ status: "failed", message: "offline" });
    await failed;
    expect(onInstalled).not.toHaveBeenCalled();

    const done = handlerFor(IPC_CHANNELS.transcriptionModelDownload)({}, ID);
    await vi.waitFor(() => expect(fake.calls).toHaveLength(2));
    fake.resolve({ status: "done", path: parakeetModelDirectory(userData) });
    await done;
    expect(onInstalled).toHaveBeenCalledTimes(1);
  });

  it("refuses an id that is not the catalog's — an IPC argument never becomes a path", async () => {
    register({ download: pendingDownload().download });
    await expect(
      handlerFor(IPC_CHANNELS.transcriptionModelDownload)({}, "../../etc"),
    ).rejects.toThrow(/unknown/);
  });

  it("refuses to download over an installed checkpoint", async () => {
    await installWeights();
    register({ download: pendingDownload().download });
    await expect(handlerFor(IPC_CHANNELS.transcriptionModelDownload)({}, ID)).rejects.toThrow(
      /already downloaded/,
    );
  });

  it("refuses a second download while one is in flight", async () => {
    const fake = pendingDownload();
    register({ download: fake.download });
    const handler = handlerFor(IPC_CHANNELS.transcriptionModelDownload);

    const first = handler({}, ID);
    await expect(handler({}, ID)).rejects.toThrow(/in progress/);
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    fake.resolve({ status: "cancelled" });
    await first;
  });

  it("refuses when the disk cannot hold it", async () => {
    register({ download: pendingDownload().download, statfsImpl: statfsWithFree(1024) });
    await expect(handlerFor(IPC_CHANNELS.transcriptionModelDownload)({}, ID)).rejects.toThrow(
      /disk space/,
    );
  });

  it("cancels the download in flight", async () => {
    const fake = pendingDownload();
    register({ download: fake.download });

    void handlerFor(IPC_CHANNELS.transcriptionModelDownload)({}, ID);
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    handlerFor(IPC_CHANNELS.transcriptionModelCancel)({}, ID);

    expect(fake.calls[0]!.signal.aborted).toBe(true);
    fake.resolve({ status: "cancelled" });
  });
});
