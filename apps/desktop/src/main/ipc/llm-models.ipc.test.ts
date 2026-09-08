import { ipcMain } from "electron";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LLM_MODEL_ID, IPC_CHANNELS, LLM_CATALOG, llmCatalogEntry } from "@shared/types";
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

/** An entry the shipped catalog carries `verified: false` for — every entry, as of this task. */
const UNVERIFIED_ENTRY = LLM_CATALOG.models.find((m) => !m.verified);
if (!UNVERIFIED_ENTRY) throw new Error("test setup: LLM_CATALOG has no unverified entry");

let userData: string;

beforeEach(async () => {
  vi.mocked(ipcMain.handle).mockClear();
  userData = await mkdtemp(join(tmpdir(), "llm-models-ipc-"));
});

afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

function options(
  overrides: Partial<RegisterLlmModelsIpcOptions> = {},
): RegisterLlmModelsIpcOptions {
  return {
    userData,
    isSessionActive: () => false,
    getLocalReasoningModelId: () => DEFAULT_LLM_MODEL_ID,
    computeLocalReasoningAvailable: () => false,
    ...overrides,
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

  it("refuses an unknown model id rather than building a path from it, for download and remove alike", async () => {
    registerLlmModelsIpc(options());

    await expect(
      handlerFor(IPC_CHANNELS.llmModelsDownload)({}, "../../etc/passwd"),
    ).rejects.toThrow(/unknown model/i);
    await expect(handlerFor(IPC_CHANNELS.llmModelsRemove)({}, "../../etc/passwd")).rejects.toThrow(
      /unknown model/i,
    );
  });

  it("refuses to download while a session is running, and says so", async () => {
    registerLlmModelsIpc(options({ isSessionActive: () => true }));

    await expect(
      handlerFor(IPC_CHANNELS.llmModelsDownload)({}, UNVERIFIED_ENTRY.id),
    ).rejects.toThrow(/session/i);
  });

  // No shipped entry carries a download source yet (Task 7, deferred) — the
  // handler settles with a status rather than throwing, the same "never an
  // unhandled rejection" contract `models.download` already keeps.
  it("settles with a failed outcome, never a throw, for a model with no configured download source", async () => {
    registerLlmModelsIpc(options());

    const outcome = await handlerFor(IPC_CHANNELS.llmModelsDownload)({}, UNVERIFIED_ENTRY.id);

    expect(outcome).toMatchObject({ status: "failed" });
  });

  it("deletes a model that is on disk, and is a no-op for one that is not", async () => {
    await mkdir(join(userData, "models", "llm"), { recursive: true });
    await writeFile(join(userData, "models", "llm", UNVERIFIED_ENTRY.file), "");
    registerLlmModelsIpc(options());

    await handlerFor(IPC_CHANNELS.llmModelsRemove)({}, UNVERIFIED_ENTRY.id);
    const otherEntry = LLM_CATALOG.models.find((m) => m.id !== UNVERIFIED_ENTRY.id);
    if (otherEntry) {
      await expect(
        handlerFor(IPC_CHANNELS.llmModelsRemove)({}, otherEntry.id),
      ).resolves.toBeUndefined();
    }

    const list = (await handlerFor(IPC_CHANNELS.llmModelsList)({})) as Array<{
      entry: { id: string };
      onDisk: boolean;
    }>;
    expect(list.find((state) => state.entry.id === UNVERIFIED_ENTRY.id)?.onDisk).toBe(false);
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
