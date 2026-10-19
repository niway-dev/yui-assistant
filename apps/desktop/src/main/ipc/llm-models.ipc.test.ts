import { ipcMain } from "electron";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { statfs } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LLM_MODEL_ID, IPC_CHANNELS, LLM_CATALOG, llmCatalogEntry } from "@shared/types";
import type { DownloadModelOptions, DownloadOutcome } from "../transcription/model-download";
import { llamaModelPath } from "../transcription/runtime-locator";
import { registerLlmModelsIpc, type RegisterLlmModelsIpcOptions } from "./llm-models.ipc";

/** Same pattern as `models.ipc.test.ts`: unit-test a module that calls live Electron APIs (`ipcMain.handle`) without a live Electron process. */
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function handlerFor(channel: string): Handler {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) return call[1] as Handler;
  }
  throw new Error(`no handler registered for ${channel}`);
}

/** An entry the shipped catalog carries `verified: false` for — every entry with no measured size/digest, as of this task. */
const UNVERIFIED_ENTRY = LLM_CATALOG.models.find((m) => !m.verified);
if (!UNVERIFIED_ENTRY) throw new Error("test setup: LLM_CATALOG has no unverified entry");

/** A verified entry with a pinned Hugging Face source — the only kind this subsystem will ever download. */
const DOWNLOADABLE_ENTRY = LLM_CATALOG.models.find((m) => m.verified && m.source);
if (!DOWNLOADABLE_ENTRY || !DOWNLOADABLE_ENTRY.verified || !DOWNLOADABLE_ENTRY.source) {
  throw new Error("test setup: LLM_CATALOG has no verified entry with a pinned source");
}
/** Narrowed once here — a `const` object's property narrowing does not survive into a nested `it()` closure. */
const DOWNLOADABLE_SOURCE = DOWNLOADABLE_ENTRY.source;
const OTHER_DOWNLOADABLE_ENTRY = LLM_CATALOG.models.find(
  (m) => m.verified && m.source && m.id !== DOWNLOADABLE_ENTRY.id,
);
if (!OTHER_DOWNLOADABLE_ENTRY) {
  throw new Error(
    "test setup: LLM_CATALOG needs at least two verified entries with a pinned source",
  );
}

let userData: string;

beforeEach(async () => {
  vi.mocked(ipcMain.handle).mockClear();
  userData = await mkdtemp(join(tmpdir(), "llm-models-ipc-"));
});

afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

/** Plenty of free space by default — ~380 GB — so ordinary tests never accidentally hit the disk-space gate. */
function abundantStatfs(): typeof statfs {
  return (async () => ({ bavail: 100_000_000, bsize: 4096 })) as unknown as typeof statfs;
}

/** Reports free space just below a given requirement — used to exercise the "not enough space" refusal deterministically. */
function scarceStatfs(freeBytes: number): typeof statfs {
  const bsize = 4096;
  const bavail = Math.floor(freeBytes / bsize);
  return (async () => ({ bavail, bsize })) as unknown as typeof statfs;
}

function options(
  overrides: Partial<RegisterLlmModelsIpcOptions> = {},
): RegisterLlmModelsIpcOptions {
  return {
    userData,
    getLocalReasoningModelId: () => DEFAULT_LLM_MODEL_ID,
    computeLocalReasoningAvailable: () => false,
    broadcast: vi.fn(),
    statfsImpl: abundantStatfs(),
    ...overrides,
  };
}

/**
 * A fake `downloadModel` that never touches the network — resolves one
 * in-flight call, by the catalog id it was called with, once `resolveWith`
 * names that id. Keyed by id (unlike `models.ipc.test.ts`'s single-resolver
 * fixture) because this subsystem allows more than one model to download at
 * once — see the "one download per model at a time" test below.
 */
function fakeDownload(): {
  download: RegisterLlmModelsIpcOptions["download"];
  resolveWith: (modelId: string, outcome: DownloadOutcome) => void;
  calls: DownloadModelOptions[];
} {
  const calls: DownloadModelOptions[] = [];
  const resolvers = new Map<string, (outcome: DownloadOutcome) => void>();
  const download = (opts: DownloadModelOptions): Promise<DownloadOutcome> => {
    calls.push(opts);
    return new Promise((resolve) => {
      resolvers.set(opts.entry.id, resolve);
      opts.signal.addEventListener("abort", () => resolve({ status: "cancelled" }));
    });
  };
  return {
    download,
    resolveWith: (modelId, outcome) => {
      const resolve = resolvers.get(modelId);
      if (!resolve)
        throw new Error(`resolveWith("${modelId}") called before that download started`);
      resolve(outcome);
    },
    calls,
  };
}

describe("llm-models IPC", () => {
  it("lists every catalog entry, verified or not, with what is on disk", async () => {
    await mkdir(join(userData, "models", "llm"), { recursive: true });
    await writeFile(join(userData, "models", "llm", UNVERIFIED_ENTRY.file), "");
    registerLlmModelsIpc(options());

    const list = (await handlerFor(IPC_CHANNELS.llmModelsList)({})) as Array<{
      entry: { id: string; verified: boolean };
      onDisk: boolean;
    }>;

    expect(list).toHaveLength(LLM_CATALOG.models.length);
    const seeded = list.find((state) => state.entry.id === UNVERIFIED_ENTRY.id);
    expect(seeded?.onDisk).toBe(true);
    expect(seeded?.entry.verified).toBe(false);
  });

  it("reports this machine's memory on every row and marks exactly the suggested entry (ADR-0060)", async () => {
    registerLlmModelsIpc(options({ totalMemoryBytes: () => 8 * 1024 ** 3 }));

    const list = (await handlerFor(IPC_CHANNELS.llmModelsList)({})) as Array<{
      entry: { id: string };
      suggested: boolean;
      machineMemoryBytes: number;
    }>;

    expect(list.every((state) => state.machineMemoryBytes === 8 * 1024 ** 3)).toBe(true);
    expect(list.filter((state) => state.suggested).map((state) => state.entry.id)).toEqual([
      "qwen3.5-2b-instruct",
    ]);
  });

  // P2-d (review): a real integration through `list()`, against the real
  // `computeLocalReasoningAvailable` (not the fake `options()` seeds by
  // default) — the weights alone are not enough to run local reasoning; the
  // `llama-server` binary at the fixed runtime layout must exist too.
  it("reports ready: false for a verified entry when its weight file is on disk but the llama-server binary is missing", async () => {
    const verifiedEntry = LLM_CATALOG.models.find((m) => m.verified);
    if (!verifiedEntry) throw new Error("test setup: LLM_CATALOG has no verified entry");
    await mkdir(dirname(llamaModelPath(userData, verifiedEntry.file)), { recursive: true });
    await writeFile(llamaModelPath(userData, verifiedEntry.file), "");
    // No llama-server binary written anywhere under userData.

    registerLlmModelsIpc(options({ computeLocalReasoningAvailable: undefined }));

    const list = (await handlerFor(IPC_CHANNELS.llmModelsList)({})) as Array<{
      entry: { id: string };
      onDisk: boolean;
      ready: boolean;
      engineReady: boolean;
    }>;

    const seeded = list.find((state) => state.entry.id === verifiedEntry.id);
    expect(seeded?.onDisk).toBe(true);
    expect(seeded?.ready).toBe(false);
    expect(seeded?.engineReady).toBe(false);
  });

  describe("diskCheck", () => {
    it("computes a requirement for a verified, downloadable entry that is not on disk", async () => {
      registerLlmModelsIpc(options());

      const list = (await handlerFor(IPC_CHANNELS.llmModelsList)({})) as Array<{
        entry: { id: string };
        diskCheck: { requiredBytes: number; freeBytes: number; fits: boolean } | null;
      }>;

      const seeded = list.find((state) => state.entry.id === DOWNLOADABLE_ENTRY.id);
      expect(seeded?.diskCheck).not.toBeNull();
      expect(seeded?.diskCheck?.fits).toBe(true);
      expect(seeded?.diskCheck?.requiredBytes).toBeGreaterThan(DOWNLOADABLE_ENTRY.bytes);
    });

    it("is null for an entry already fully on disk", async () => {
      await mkdir(dirname(llamaModelPath(userData, DOWNLOADABLE_ENTRY.file)), { recursive: true });
      await writeFile(llamaModelPath(userData, DOWNLOADABLE_ENTRY.file), "");
      registerLlmModelsIpc(options());

      const list = (await handlerFor(IPC_CHANNELS.llmModelsList)({})) as Array<{
        entry: { id: string };
        diskCheck: unknown;
      }>;

      expect(list.find((s) => s.entry.id === DOWNLOADABLE_ENTRY.id)?.diskCheck).toBeNull();
    });

    it("is null for an unverified entry, which cannot be downloaded at all", async () => {
      registerLlmModelsIpc(options());

      const list = (await handlerFor(IPC_CHANNELS.llmModelsList)({})) as Array<{
        entry: { id: string };
        diskCheck: unknown;
      }>;

      expect(list.find((s) => s.entry.id === UNVERIFIED_ENTRY.id)?.diskCheck).toBeNull();
    });

    it("reports fits: false when free space is scarce", async () => {
      registerLlmModelsIpc(options({ statfsImpl: scarceStatfs(1024) }));

      const list = (await handlerFor(IPC_CHANNELS.llmModelsList)({})) as Array<{
        entry: { id: string };
        diskCheck: { fits: boolean } | null;
      }>;

      expect(list.find((s) => s.entry.id === DOWNLOADABLE_ENTRY.id)?.diskCheck?.fits).toBe(false);
    });
  });

  describe("download", () => {
    it("refuses an unknown model id rather than building a path from it", async () => {
      registerLlmModelsIpc(options());

      await expect(
        handlerFor(IPC_CHANNELS.llmModelsDownload)({}, "../../etc/passwd"),
      ).rejects.toThrow(/unknown model/i);
    });

    it("refuses an unverified entry — nothing to check a transfer against", async () => {
      registerLlmModelsIpc(options());

      await expect(
        handlerFor(IPC_CHANNELS.llmModelsDownload)({}, UNVERIFIED_ENTRY.id),
      ).rejects.toThrow(/verified download source/i);
    });

    it("never overwrites a verified existing file", async () => {
      await mkdir(dirname(llamaModelPath(userData, DOWNLOADABLE_ENTRY.file)), { recursive: true });
      await writeFile(llamaModelPath(userData, DOWNLOADABLE_ENTRY.file), "");
      registerLlmModelsIpc(options());

      await expect(
        handlerFor(IPC_CHANNELS.llmModelsDownload)({}, DOWNLOADABLE_ENTRY.id),
      ).rejects.toThrow(/already downloaded/i);
    });

    it("refuses to replace a model in use by a running local request", async () => {
      registerLlmModelsIpc(
        options({ isModelInUse: (modelId) => modelId === DOWNLOADABLE_ENTRY.id }),
      );

      await expect(
        handlerFor(IPC_CHANNELS.llmModelsDownload)({}, DOWNLOADABLE_ENTRY.id),
      ).rejects.toThrow(/in use/i);
    });

    it("refuses when there is not enough free disk space, rechecked at download start", async () => {
      const fake = fakeDownload();
      registerLlmModelsIpc(options({ download: fake.download, statfsImpl: scarceStatfs(1024) }));

      await expect(
        handlerFor(IPC_CHANNELS.llmModelsDownload)({}, DOWNLOADABLE_ENTRY.id),
      ).rejects.toThrow(/not enough free disk space/i);
      expect(fake.calls).toHaveLength(0);
    });

    it("downloads to the fixed llm models directory with the catalog's Hugging Face URL", async () => {
      const fake = fakeDownload();
      registerLlmModelsIpc(options({ download: fake.download }));

      const pending = handlerFor(IPC_CHANNELS.llmModelsDownload)({}, DOWNLOADABLE_ENTRY.id);
      // The disk-space recheck awaits `statfsImpl` before `download()` is
      // actually called, so the call only lands after that microtask settles.
      await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
      fake.resolveWith(DOWNLOADABLE_ENTRY.id, {
        status: "done",
        path: llamaModelPath(userData, DOWNLOADABLE_ENTRY.file),
      });
      await pending;

      expect(fake.calls).toHaveLength(1);
      expect(fake.calls[0]?.directory).toBe(join(userData, "models", "llm"));
      expect(fake.calls[0]?.url).toBe(
        `https://huggingface.co/${DOWNLOADABLE_SOURCE.repository}/resolve/${DOWNLOADABLE_SOURCE.revision}/${DOWNLOADABLE_ENTRY.file}`,
      );
    });

    it("runs one download per model at a time, but allows a different model to download concurrently", async () => {
      const fake = fakeDownload();
      registerLlmModelsIpc(options({ download: fake.download }));

      const first = handlerFor(IPC_CHANNELS.llmModelsDownload)({}, DOWNLOADABLE_ENTRY.id);
      await expect(
        handlerFor(IPC_CHANNELS.llmModelsDownload)({}, DOWNLOADABLE_ENTRY.id),
      ).rejects.toThrow(/already in progress/i);

      // A different model is not blocked by the first one's in-flight download.
      const second = handlerFor(IPC_CHANNELS.llmModelsDownload)({}, OTHER_DOWNLOADABLE_ENTRY.id);
      await vi.waitFor(() => expect(fake.calls).toHaveLength(2));

      fake.resolveWith(DOWNLOADABLE_ENTRY.id, {
        status: "done",
        path: llamaModelPath(userData, DOWNLOADABLE_ENTRY.file),
      });
      fake.resolveWith(OTHER_DOWNLOADABLE_ENTRY.id, {
        status: "done",
        path: llamaModelPath(userData, OTHER_DOWNLOADABLE_ENTRY.file),
      });
      await Promise.all([first, second]);
    });

    it("broadcasts progress to every window", async () => {
      const broadcast = vi.fn();
      const calls: DownloadModelOptions[] = [];
      const download = (opts: DownloadModelOptions): Promise<DownloadOutcome> => {
        calls.push(opts);
        opts.onProgress({ modelId: DOWNLOADABLE_ENTRY.id, receivedBytes: 10, totalBytes: 100 });
        opts.onProgress({ modelId: DOWNLOADABLE_ENTRY.id, receivedBytes: 100, totalBytes: 100 });
        return Promise.resolve({
          status: "done",
          path: llamaModelPath(userData, DOWNLOADABLE_ENTRY.file),
        });
      };
      registerLlmModelsIpc(options({ broadcast, download }));

      await handlerFor(IPC_CHANNELS.llmModelsDownload)({}, DOWNLOADABLE_ENTRY.id);

      expect(broadcast).toHaveBeenCalledWith(
        IPC_CHANNELS.llmModelsProgressChanged,
        expect.objectContaining({ receivedBytes: 10, totalBytes: 100 }),
      );
      expect(broadcast).toHaveBeenCalledWith(
        IPC_CHANNELS.llmModelsProgressChanged,
        expect.objectContaining({ receivedBytes: 100, totalBytes: 100 }),
      );
    });
  });

  describe("cancel", () => {
    it("refuses an unknown model id", async () => {
      registerLlmModelsIpc(options());

      expect(() => handlerFor(IPC_CHANNELS.llmModelsCancel)({}, "unknown-id")).toThrow(
        /unknown model/i,
      );
    });

    it("aborts the in-flight download for that model, which then resolves cancelled", async () => {
      const fake = fakeDownload();
      registerLlmModelsIpc(options({ download: fake.download }));

      const pending = handlerFor(IPC_CHANNELS.llmModelsDownload)({}, DOWNLOADABLE_ENTRY.id);
      // Wait for `download()` to actually be in flight (past the disk-space
      // recheck's own `await`) so its abort listener is registered before
      // `cancel` fires — an abort before that would have nothing to catch it.
      await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
      await handlerFor(IPC_CHANNELS.llmModelsCancel)({}, DOWNLOADABLE_ENTRY.id);

      await expect(pending).resolves.toEqual({ status: "cancelled" });
    });
  });

  describe("available", () => {
    it("judges the *selected* entry, not the catalog's own first one — real computation deferred to computeLocalReasoningAvailable", async () => {
      const otherEntry = LLM_CATALOG.models.find((m) => m.id !== DEFAULT_LLM_MODEL_ID);
      if (!otherEntry) throw new Error("test setup: LLM_CATALOG needs at least two entries");
      const compute = vi.fn(() => true);
      registerLlmModelsIpc(
        options({
          getLocalReasoningModelId: () => otherEntry.id,
          computeLocalReasoningAvailable: compute,
        }),
      );

      expect(await handlerFor(IPC_CHANNELS.llmModelsAvailable)({})).toBe(true);
      expect(compute).toHaveBeenCalledWith(userData, llmCatalogEntry(otherEntry.id) ?? undefined);
    });

    it("reads the selection fresh on every call, never caching it", async () => {
      const otherEntry = LLM_CATALOG.models.find((m) => m.id !== DEFAULT_LLM_MODEL_ID);
      if (!otherEntry) throw new Error("test setup: LLM_CATALOG needs at least two entries");
      let selected = DEFAULT_LLM_MODEL_ID;
      const compute = vi.fn(() => false);
      registerLlmModelsIpc(
        options({
          getLocalReasoningModelId: () => selected,
          computeLocalReasoningAvailable: compute,
        }),
      );

      await handlerFor(IPC_CHANNELS.llmModelsAvailable)({});
      selected = otherEntry.id;
      await handlerFor(IPC_CHANNELS.llmModelsAvailable)({});

      expect(compute).toHaveBeenNthCalledWith(1, userData, llmCatalogEntry(DEFAULT_LLM_MODEL_ID)!);
      expect(compute).toHaveBeenNthCalledWith(2, userData, llmCatalogEntry(otherEntry.id)!);
    });
  });
});
