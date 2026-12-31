import { ipcMain } from "electron";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DIARIZATION_CATALOG, IPC_CHANNELS, diarizationTotalBytes } from "@shared/types";
import type { DownloadOutcome } from "../transcription/model-download";
import type { DownloadDiarizationModelsOptions } from "../diarization/diarization-download";
import { diarizationModelDirectory } from "../diarization/diarization-download";
import { sherpaBinaryPath } from "../transcription/sherpa-process";
import {
  registerDiarizationModelIpc,
  type RegisterDiarizationModelIpcOptions,
} from "./diarization-model.ipc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function handlerFor(channel: string): Handler {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) return call[1] as Handler;
  }
  throw new Error(`no handler registered for ${channel}`);
}

const TOTAL = diarizationTotalBytes(DIARIZATION_CATALOG);
let userData: string;

beforeEach(async () => {
  vi.mocked(ipcMain.handle).mockClear();
  userData = await mkdtemp(join(tmpdir(), "diarization-model-ipc-"));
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

async function installModels(): Promise<void> {
  for (const entry of DIARIZATION_CATALOG.files) {
    await touch(join(diarizationModelDirectory(userData), entry.file));
  }
}

async function installOfflineBinary(): Promise<void> {
  await touch(join(dirname(sherpaBinaryPath(userData)), "sherpa-onnx-offline-speaker-diarization"));
}

function register(overrides: Partial<RegisterDiarizationModelIpcOptions> = {}) {
  return registerDiarizationModelIpc({
    userData,
    broadcast: vi.fn(),
    statfsImpl: statfsWithFree(100 * 1024 ** 3),
    ...overrides,
  });
}

/** A download that stays in flight until the test resolves it. */
function pendingDownload() {
  let resolve!: (outcome: DownloadOutcome) => void;
  const calls: DownloadDiarizationModelsOptions[] = [];
  const download = (options: DownloadDiarizationModelsOptions) => {
    calls.push(options);
    return new Promise<DownloadOutcome>((r) => (resolve = r));
  };
  return { download, calls, resolve: (outcome: DownloadOutcome) => resolve(outcome) };
}

describe("diarization model state", () => {
  it("reports a fresh machine: no models on disk and no offline binary", async () => {
    register();
    const state = await handlerFor(IPC_CHANNELS.diarizationModelStatus)({});

    expect(state).toEqual({ installed: false, binaryReady: false, progress: null });
  });

  it("reports the bundle installed only when both files are present", async () => {
    register();
    await touch(join(diarizationModelDirectory(userData), DIARIZATION_CATALOG.files[0]!.file));
    expect(await handlerFor(IPC_CHANNELS.diarizationModelStatus)({})).toMatchObject({
      installed: false,
    });

    await installModels();
    await installOfflineBinary();
    expect(await handlerFor(IPC_CHANNELS.diarizationModelStatus)({})).toEqual({
      installed: true,
      binaryReady: true,
      progress: null,
    });
  });
});

describe("diarization:model-download", () => {
  it("downloads into the diarization model directory and broadcasts progress", async () => {
    const broadcast = vi.fn();
    const fake = pendingDownload();
    register({ broadcast, download: fake.download });

    const outcome = handlerFor(IPC_CHANNELS.diarizationModelDownload)({});
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    expect(fake.calls[0]!.modelDirectory).toBe(diarizationModelDirectory(userData));

    const progress = {
      modelId: DIARIZATION_CATALOG.id,
      receivedBytes: 10,
      totalBytes: TOTAL,
    };
    fake.calls[0]!.onProgress(progress);
    expect(broadcast).toHaveBeenCalledWith(IPC_CHANNELS.diarizationModelProgressChanged, progress);

    fake.resolve({ status: "done", path: diarizationModelDirectory(userData) });
    await expect(outcome).resolves.toEqual({
      status: "done",
      path: diarizationModelDirectory(userData),
    });
  });

  it("refuses to download over an installed bundle", async () => {
    await installModels();
    register({ download: pendingDownload().download });
    await expect(handlerFor(IPC_CHANNELS.diarizationModelDownload)({})).rejects.toThrow(
      /already downloaded/,
    );
  });

  it("refuses a second download while one is in flight", async () => {
    const fake = pendingDownload();
    register({ download: fake.download });
    const handler = handlerFor(IPC_CHANNELS.diarizationModelDownload);

    const first = handler({});
    await expect(handler({})).rejects.toThrow(/in progress/);
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    fake.resolve({ status: "cancelled" });
    await first;
  });

  it("refuses when the disk cannot hold the bundle", async () => {
    register({ download: pendingDownload().download, statfsImpl: statfsWithFree(1024) });
    await expect(handlerFor(IPC_CHANNELS.diarizationModelDownload)({})).rejects.toThrow(
      /disk space/,
    );
  });

  it("cancels the download in flight and clears progress", async () => {
    const fake = pendingDownload();
    register({ download: fake.download });

    void handlerFor(IPC_CHANNELS.diarizationModelDownload)({});
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    handlerFor(IPC_CHANNELS.diarizationModelCancel)({});

    expect(fake.calls[0]!.signal.aborted).toBe(true);
    fake.resolve({ status: "cancelled" });
  });

  it("returns the state from modelState() for the engine list", async () => {
    const ipc = register();
    expect(await ipc.modelState()).toEqual({
      installed: false,
      binaryReady: false,
      progress: null,
    });
  });
});
