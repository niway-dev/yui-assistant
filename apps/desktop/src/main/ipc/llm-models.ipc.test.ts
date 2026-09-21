import { ipcMain } from "electron";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LLM_MODEL_ID, IPC_CHANNELS, LLM_CATALOG, llmCatalogEntry } from "@shared/types";
import { llamaModelPath } from "../transcription/runtime-locator";
import { registerLlmModelsIpc, type RegisterLlmModelsIpcOptions } from "./llm-models.ipc";

/**
 * `download`/`remove` were dropped from this surface (task-5-fix-report.md,
 * "Remove the download placeholder"): no shipped `LLM_CATALOG` entry has a
 * download source, so `download` could only ever settle `"failed"` and
 * `remove` could only ever no-op — a narrower, honestly-labelled IPC
 * contract than `models.ipc.ts`'s that would still have to be widened, not
 * just filled in, once Task 7 adds a real source. This file only covers
 * `list`/`available`.
 */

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
    }>;

    const seeded = list.find((state) => state.entry.id === verifiedEntry.id);
    expect(seeded?.onDisk).toBe(true);
    expect(seeded?.ready).toBe(false);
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
