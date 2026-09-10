import { ipcMain } from "electron";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, catalogEntry } from "@shared/types";
import type { DownloadModelOptions, DownloadOutcome } from "../transcription/model-download";
import { registerModelsIpc, type RegisterModelsIpcOptions } from "./models.ipc";

/** Same pattern as `panel.ipc.test.ts`: unit-test a module that calls live Electron APIs (`ipcMain.handle`) without a live Electron process. */
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function handlerFor(channel: string): Handler {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) return call[1] as Handler;
  }
  throw new Error(`no handler registered for ${channel}`);
}

let modelsDirectory: string;

beforeEach(async () => {
  vi.mocked(ipcMain.handle).mockClear();
  modelsDirectory = await mkdtemp(join(tmpdir(), "models-ipc-"));
});

afterEach(async () => {
  await rm(modelsDirectory, { recursive: true, force: true });
});

/** A fake `downloadModel` that never touches the network — resolves once `resolveWith` is called, so tests can hold a "download" open. */
function fakeDownload(): {
  download: RegisterModelsIpcOptions["download"];
  resolveWith: (outcome: DownloadOutcome) => void;
  calls: DownloadModelOptions[];
} {
  const calls: DownloadModelOptions[] = [];
  let resolveWith: (outcome: DownloadOutcome) => void = () => {
    throw new Error("resolveWith called before a download started");
  };
  const download = (options: DownloadModelOptions): Promise<DownloadOutcome> => {
    calls.push(options);
    return new Promise((resolve) => {
      resolveWith = resolve;
      options.signal.addEventListener("abort", () => resolve({ status: "cancelled" }));
    });
  };
  return {
    download,
    resolveWith: (outcome) => resolveWith(outcome),
    calls,
  };
}

function options(overrides: Partial<RegisterModelsIpcOptions> = {}): RegisterModelsIpcOptions {
  return {
    modelsDirectory,
    isSessionActive: () => false,
    broadcast: vi.fn(),
    download: fakeDownload().download,
    ...overrides,
  };
}

describe("models IPC", () => {
  it("reports what is on disk and what is not", async () => {
    const small = catalogEntry("small.en")!;
    await writeFile(join(modelsDirectory, small.file), "");
    registerModelsIpc(options());

    const list = (await handlerFor(IPC_CHANNELS.modelsList)({})) as Array<{
      entry: { id: string };
      onDisk: boolean;
    }>;

    const bySmall = list.find((state) => state.entry.id === "small.en");
    const byLarge = list.find((state) => state.entry.id === "large-v3-turbo");
    expect(bySmall?.onDisk).toBe(true);
    expect(byLarge?.onDisk).toBe(false);
  });

  it("refuses to download while a session is running, and says so", async () => {
    registerModelsIpc(options({ isSessionActive: () => true }));

    await expect(handlerFor(IPC_CHANNELS.modelsDownload)({}, "small.en")).rejects.toThrow(
      /session/i,
    );
  });

  it("runs one download at a time", async () => {
    const fake = fakeDownload();
    registerModelsIpc(options({ download: fake.download }));

    const first = handlerFor(IPC_CHANNELS.modelsDownload)({}, "small.en");
    await expect(handlerFor(IPC_CHANNELS.modelsDownload)({}, "large-v3-turbo")).rejects.toThrow(
      /already/i,
    );

    fake.resolveWith({ status: "done", path: join(modelsDirectory, "ggml-small.en.bin") });
    await first;
  });

  it("broadcasts progress to every window", async () => {
    const broadcast = vi.fn();
    const calls: DownloadModelOptions[] = [];
    const download = (opts: DownloadModelOptions): Promise<DownloadOutcome> => {
      calls.push(opts);
      opts.onProgress({ modelId: "small.en", receivedBytes: 10, totalBytes: 100 });
      opts.onProgress({ modelId: "small.en", receivedBytes: 100, totalBytes: 100 });
      return Promise.resolve({ status: "done", path: join(modelsDirectory, "ggml-small.en.bin") });
    };
    registerModelsIpc(options({ broadcast, download }));

    await handlerFor(IPC_CHANNELS.modelsDownload)({}, "small.en");

    expect(broadcast).toHaveBeenCalledWith(
      IPC_CHANNELS.modelsProgressChanged,
      expect.objectContaining({ receivedBytes: 10, totalBytes: 100 }),
    );
    expect(broadcast).toHaveBeenCalledWith(
      IPC_CHANNELS.modelsProgressChanged,
      expect.objectContaining({ receivedBytes: 100, totalBytes: 100 }),
    );
  });

  it("refuses an unknown model id rather than building a path from it", async () => {
    registerModelsIpc(options());

    await expect(handlerFor(IPC_CHANNELS.modelsDownload)({}, "../../etc/passwd")).rejects.toThrow(
      /unknown model/i,
    );
  });

  it("deletes a model that is on disk, and is a no-op for one that is not", async () => {
    const small = catalogEntry("small.en")!;
    await writeFile(join(modelsDirectory, small.file), "");
    registerModelsIpc(options());

    await handlerFor(IPC_CHANNELS.modelsRemove)({}, "small.en");
    expect(() => handlerFor(IPC_CHANNELS.modelsRemove)({}, "large-v3-turbo")).not.toThrow();

    const list = (await handlerFor(IPC_CHANNELS.modelsList)({})) as Array<{
      entry: { id: string };
      onDisk: boolean;
    }>;
    expect(list.find((state) => state.entry.id === "small.en")?.onDisk).toBe(false);
  });
});
