import { existsSync, statSync } from "node:fs";
import { statfs } from "node:fs/promises";
import { totalmem } from "node:os";
import { ipcMain } from "electron";
import {
  IPC_CHANNELS,
  isRunnable,
  LLM_CATALOG,
  llmCatalogEntry,
  llmModelDownloadUrl,
  suggestedLlmModelId,
} from "@shared/types";
import type {
  DiskSpaceCheck,
  DownloadOutcome,
  DownloadProgress,
  LlmModelState,
} from "@shared/types";
import { checkDiskSpace } from "../models/disk-space";
import { computeLocalReasoningAvailable } from "../ai/reasoning-provider";
import { downloadModel, type DownloadModelOptions } from "../transcription/model-download";
import {
  llamaBinaryPath,
  llamaModelPath,
  llamaModelsDirectory,
} from "../transcription/runtime-locator";

export interface RegisterLlmModelsIpcOptions {
  /** `app.getPath("userData")` — the root every fixed-layout helper (`llamaModelPath`, `computeLocalReasoningAvailable`) resolves against. */
  userData: string;
  /** The LOCAL model in `AppSettings.answers`, read fresh on every `available()` call — never cached, matching `index.ts`'s own `resolveProvider` closure. */
  getLocalReasoningModelId: () => string;
  /** Injected so tests never depend on real weight files / a real `llama-server` binary on disk. Defaults to the real `reasoning-provider.ts` function. */
  computeLocalReasoningAvailable?: typeof computeLocalReasoningAvailable;
  /** main -> every window. Injected so this module stays free of `BrowserWindow`. Required only for `download`/`cancel`; tests that never call them may omit it. */
  broadcast?: (channel: string, payload: unknown) => void;
  /** Injected so tests never touch the network or write real weights — see `model-download.ts`. */
  download?: (options: DownloadModelOptions) => Promise<DownloadOutcome>;
  /**
   * Whether the given catalog id is currently loaded/running under the local
   * reasoning subsystem's one child slot (`local-reasoning.ts`'s
   * `activeModelId()`). A download for that id is refused outright — a
   * write-then-rename onto a file the running process still has mapped is
   * never worth the risk, even though the OS keeps the old inode alive
   * through the rename. Defaults to "never in use" for callers/tests that
   * have no local reasoning subsystem to ask.
   */
  isModelInUse?: (modelId: string) => boolean;
  /** Injected so tests never depend on the real disk's actual free space. */
  statfsImpl?: typeof statfs;
  /** This machine's physical memory in bytes (ADR-0060). Injected so tests never depend on the real machine. */
  totalMemoryBytes?: () => number;
}

/**
 * The language-model subsystem (`task-5-brief.md`, extended by roadmap §1
 * "In-app model downloads with a disk-space check"), the `LLM_CATALOG`
 * counterpart to `models.ipc.ts`. `list` returns every catalog entry,
 * verified or not — `models.ipc.ts`'s `WHISPER_CATALOG` is always fully
 * verified, so it never had to draw an unmeasured row.
 *
 * `download`/`cancel` reuse `model-download.ts`'s resumable-`.partial`-then-
 * verify downloader (generalized to take any catalog's entry shape plus an
 * explicit URL — see that module's own doc comment) rather than a second
 * copy of the same write-then-rename discipline. Every id arriving over IPC
 * is untrusted input, resolved through `llmCatalogEntry` before it ever
 * becomes a path — the same discipline `models.ipc.ts` documents for the
 * identical reason — and only a *verified* entry with a pinned `source` is
 * ever downloadable at all: an unverified entry has no measured size or
 * digest to check a transfer against, so there is nothing honest this
 * handler could do with one.
 */
export function registerLlmModelsIpc(options: RegisterLlmModelsIpcOptions): void {
  const { userData, getLocalReasoningModelId } = options;
  const computeAvailable = options.computeLocalReasoningAvailable ?? computeLocalReasoningAvailable;
  const download = options.download ?? downloadModel;
  const isModelInUse = options.isModelInUse ?? (() => false);
  const statfsImpl = options.statfsImpl ?? statfs;
  const totalMemoryBytes = options.totalMemoryBytes ?? totalmem;

  // Keyed by model id so a download for one entry never blocks a concurrent
  // download of another — "one download per model at a time" (roadmap §1),
  // narrower than `models.ipc.ts`'s single global lock, since a language
  // model is not on the hot path of a live session's audio/transcription
  // the way the Whisper model is.
  const controllers = new Map<string, AbortController>();
  const lastProgress = new Map<string, DownloadProgress>();

  function partialPathFor(file: string): string {
    return `${llamaModelPath(userData, file)}.partial`;
  }

  function existingPartialBytes(file: string): number {
    const path = partialPathFor(file);
    return existsSync(path) ? statSync(path).size : 0;
  }

  async function diskCheckFor(entry: { bytes: number; file: string }): Promise<DiskSpaceCheck> {
    return checkDiskSpace({
      totalBytes: entry.bytes,
      existingPartialBytes: existingPartialBytes(entry.file),
      volumePath: userData,
      statfsImpl,
    });
  }

  async function listState(): Promise<LlmModelState[]> {
    const engineReady = existsSync(llamaBinaryPath(userData));
    const machineMemoryBytes = totalMemoryBytes();
    const suggestedId = suggestedLlmModelId(machineMemoryBytes);
    return Promise.all(
      LLM_CATALOG.models.map(async (entry): Promise<LlmModelState> => {
        const onDisk = existsSync(llamaModelPath(userData, entry.file));
        const ready = computeAvailable(userData, entry);
        const progress = lastProgress.get(entry.id) ?? null;
        const canDownload = isRunnable(entry) && entry.source !== undefined && !onDisk;
        const diskCheck = canDownload ? await diskCheckFor(entry) : null;
        return {
          entry,
          onDisk,
          ready,
          engineReady,
          progress,
          diskCheck,
          suggested: entry.id === suggestedId,
          machineMemoryBytes,
        };
      }),
    );
  }

  ipcMain.handle(IPC_CHANNELS.llmModelsList, (): Promise<LlmModelState[]> => listState());

  ipcMain.handle(IPC_CHANNELS.llmModelsAvailable, (): boolean => {
    const selectedId = getLocalReasoningModelId();
    return computeAvailable(userData, llmCatalogEntry(selectedId) ?? undefined);
  });

  ipcMain.handle(
    IPC_CHANNELS.llmModelsDownload,
    async (_event, modelId: string): Promise<DownloadOutcome> => {
      const entry = llmCatalogEntry(modelId);
      if (!entry) throw new Error(`llm-models: unknown model id "${modelId}"`);
      if (!isRunnable(entry) || !entry.source) {
        throw new Error(`llm-models: "${modelId}" has no verified download source`);
      }
      if (isModelInUse(entry.id)) {
        throw new Error(`llm-models: "${modelId}" is in use by a running local request`);
      }
      const targetPath = llamaModelPath(userData, entry.file);
      // Never overwrite a verified existing file — a fresh `download()` call
      // for an entry already on disk would otherwise silently re-fetch and
      // re-verify bytes nobody asked to replace.
      if (existsSync(targetPath)) {
        throw new Error(`llm-models: "${modelId}" is already downloaded`);
      }
      if (controllers.has(entry.id)) {
        throw new Error(`llm-models: a download for "${modelId}" is already in progress`);
      }

      // Reserved synchronously, before the disk-space check's own `await`
      // below yields — otherwise a second call for the same id arriving
      // while that check is still in flight would race past the
      // `controllers.has` guard above and start a second transfer onto the
      // same `.partial` file.
      const controller = new AbortController();
      controllers.set(entry.id, controller);
      try {
        // Recheck at download start (roadmap §1): free space can change
        // between when Home/Settings last called `list()` and this click.
        const diskCheck = await diskCheckFor(entry);
        if (!diskCheck.fits) {
          throw new Error(
            `llm-models: not enough free disk space for "${modelId}" ` +
              `(needs ${diskCheck.requiredBytes} bytes, ${diskCheck.freeBytes} free)`,
          );
        }

        return await download({
          entry,
          directory: llamaModelsDirectory(userData),
          url: llmModelDownloadUrl(entry),
          signal: controller.signal,
          onProgress: (progress) => {
            lastProgress.set(entry.id, progress);
            options.broadcast?.(IPC_CHANNELS.llmModelsProgressChanged, progress);
          },
        });
      } finally {
        controllers.delete(entry.id);
        lastProgress.delete(entry.id);
      }
    },
  );

  ipcMain.handle(IPC_CHANNELS.llmModelsCancel, (_event, modelId: string): void => {
    const entry = llmCatalogEntry(modelId);
    if (!entry) throw new Error(`llm-models: unknown model id "${modelId}"`);
    controllers.get(entry.id)?.abort();
  });
}
