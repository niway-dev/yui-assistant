import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { ipcMain } from "electron";
import {
  catalogEntry,
  IPC_CHANNELS,
  modelDownloadUrl,
  WHISPER_CATALOG,
  type DownloadOutcome,
  type DownloadProgress,
  type ModelState,
  type WhisperModelEntry,
} from "@shared/types";
import { downloadModel, type DownloadModelOptions } from "../transcription/model-download";

export interface RegisterModelsIpcOptions {
  /** `<userData>/models/whisper` — the layout `runtime-locator.ts` already resolves. */
  modelsDirectory: string;
  /** Live, re-read on every download attempt — a session can start after this subsystem is registered. */
  isSessionActive: () => boolean;
  /** main -> every window. Injected so this module stays free of `BrowserWindow`. */
  broadcast: (channel: string, payload: unknown) => void;
  /** Injected so tests never touch the network or write 1.6 GB of real weights — see `model-download.ts`. */
  download?: (options: DownloadModelOptions) => Promise<DownloadOutcome>;
}

function pathFor(directory: string, entry: WhisperModelEntry): string {
  return join(directory, entry.file);
}

/**
 * The models subsystem (`task-3-brief.md`): the seam between the renderer
 * and the catalog + downloader that already existed but that nothing called.
 *
 * Every model id arriving over IPC is untrusted input. It is resolved
 * through `catalogEntry` *before* it ever becomes a path — an id like
 * `"../../etc/passwd"` is simply an unknown model, rejected without ever
 * being joined onto `modelsDirectory`. There is no separate traversal check
 * to keep in sync with the catalog, because a path is never built from the
 * raw id at all — only from the entry the catalog itself returned.
 *
 * A 1.5 GB transfer competes with a live session for the same network — the
 * one moment nobody should be watching a progress bar — so `download`
 * refuses outright while `isSessionActive()` is true, rather than queuing
 * silently for a time nobody asked for. One `AbortController` at a time,
 * held in this module's own map, also makes a second concurrent download a
 * plain rejection instead of two transfers racing for the same file.
 */
export function registerModelsIpc(options: RegisterModelsIpcOptions): void {
  const { modelsDirectory, isSessionActive, broadcast } = options;
  const download = options.download ?? downloadModel;

  // One entry at a time in practice (download refuses a second while one is
  // live), keyed by model id so `cancel` never has to guess which run it is
  // aborting.
  const controllers = new Map<string, AbortController>();
  const lastProgress = new Map<string, DownloadProgress>();

  function resolveOrThrow(modelId: string): WhisperModelEntry {
    const entry = catalogEntry(modelId);
    if (!entry) throw new Error(`models: unknown model id "${modelId}"`);
    return entry;
  }

  function listState(): ModelState[] {
    return WHISPER_CATALOG.models.map((entry) => ({
      entry,
      onDisk: existsSync(pathFor(modelsDirectory, entry)),
      progress: lastProgress.get(entry.id) ?? null,
    }));
  }

  ipcMain.handle(IPC_CHANNELS.modelsList, (): ModelState[] => listState());

  ipcMain.handle(
    IPC_CHANNELS.modelsDownload,
    async (_event, modelId: string): Promise<DownloadOutcome> => {
      const entry = resolveOrThrow(modelId);
      if (isSessionActive()) {
        throw new Error("models: cannot download while a session is running");
      }
      if (controllers.size > 0) {
        throw new Error("models: a download is already in progress");
      }

      const controller = new AbortController();
      controllers.set(entry.id, controller);
      try {
        return await download({
          entry,
          directory: modelsDirectory,
          url: modelDownloadUrl(entry),
          signal: controller.signal,
          onProgress: (progress) => {
            lastProgress.set(entry.id, progress);
            broadcast(IPC_CHANNELS.modelsProgressChanged, progress);
          },
        });
      } finally {
        controllers.delete(entry.id);
        lastProgress.delete(entry.id);
      }
    },
  );

  ipcMain.handle(IPC_CHANNELS.modelsCancel, (_event, modelId: string): void => {
    const entry = resolveOrThrow(modelId);
    controllers.get(entry.id)?.abort();
  });

  ipcMain.handle(IPC_CHANNELS.modelsRemove, (_event, modelId: string): void => {
    const entry = resolveOrThrow(modelId);
    const filePath = pathFor(modelsDirectory, entry);
    // A no-op for a model that is not on disk — `.partial` files, if any,
    // are deliberately left alone; only the verified, final file is this
    // handler's business.
    if (existsSync(filePath)) unlinkSync(filePath);
  });
}
