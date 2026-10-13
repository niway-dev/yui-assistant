import { existsSync } from "node:fs";
import { statfs } from "node:fs/promises";
import { join } from "node:path";
import { ipcMain } from "electron";
import { IPC_CHANNELS, PARAKEET_CATALOG, parakeetTotalBytes } from "@shared/types";
import type { DownloadOutcome, DownloadProgress, TranscriptionModelState } from "@shared/types";
import { checkDiskSpace } from "../models/disk-space";
import {
  downloadParakeetModel,
  parakeetStagedBytes,
  type DownloadParakeetModelOptions,
} from "../transcription/parakeet-download";
import { parakeetModelDirectory, sherpaBinaryPath } from "../transcription/sherpa-process";

export interface RegisterTranscriptionModelIpcOptions {
  /** `app.getPath("userData")`. */
  userData: string;
  /** main -> every window. Injected so this module stays free of `BrowserWindow`. */
  broadcast: (channel: string, payload: unknown) => void;
  /** Injected so tests never touch the network or write real weights. */
  download?: (options: DownloadParakeetModelOptions) => Promise<DownloadOutcome>;
  /** Injected so tests never depend on the real disk's free space. */
  statfsImpl?: typeof statfs;
  /**
   * Called once a download has installed the checkpoint: a session that is
   * `down` for a missing model retries on its own (ADR-0036).
   */
  onInstalled?: () => void;
}

export interface TranscriptionModelIpc {
  /** Read by the engine list, so Home and Settings see the checkpoint's state with each engine. */
  modelState: () => Promise<TranscriptionModelState>;
}

/**
 * The in-app download for the transcription checkpoint, the counterpart of
 * `llm-models.ipc.ts` for the four-file Parakeet directory. Same discipline:
 * the id over IPC is untrusted and only ever compared against the catalog's,
 * an installed checkpoint is never re-downloaded, one download at a time, and
 * the disk-space check is repeated at the click rather than trusted from the
 * last listing.
 *
 * The weights are data and come from the pinned catalog (ADR-0024). The
 * engine binary is not downloaded here: `engineReady` only reports it.
 */
export function registerTranscriptionModelIpc(
  options: RegisterTranscriptionModelIpcOptions,
): TranscriptionModelIpc {
  const { userData, broadcast } = options;
  const download = options.download ?? downloadParakeetModel;
  const statfsImpl = options.statfsImpl ?? statfs;
  const catalog = PARAKEET_CATALOG;
  const modelDirectory = parakeetModelDirectory(userData);
  const totalBytes = parakeetTotalBytes(catalog);

  let controller: AbortController | null = null;
  let lastProgress: DownloadProgress | null = null;

  const onDisk = (): boolean =>
    catalog.files.every((entry) => existsSync(join(modelDirectory, entry.file)));

  const diskCheck = () =>
    checkDiskSpace({
      totalBytes,
      existingPartialBytes: parakeetStagedBytes(catalog, modelDirectory),
      volumePath: userData,
      statfsImpl,
    });

  async function modelState(): Promise<TranscriptionModelState> {
    const installed = onDisk();
    return {
      id: catalog.id,
      bytes: totalBytes,
      onDisk: installed,
      engineReady: existsSync(sherpaBinaryPath(userData)),
      progress: lastProgress,
      diskCheck: installed ? null : await diskCheck(),
    };
  }

  function requireCatalogId(modelId: unknown): void {
    if (modelId !== catalog.id) {
      throw new Error(`transcription-model: unknown model id "${String(modelId)}"`);
    }
  }

  ipcMain.handle(
    IPC_CHANNELS.transcriptionModelDownload,
    async (_event, modelId: unknown): Promise<DownloadOutcome> => {
      requireCatalogId(modelId);
      if (onDisk()) throw new Error(`transcription-model: "${catalog.id}" is already downloaded`);
      if (controller) {
        throw new Error(
          `transcription-model: a download for "${catalog.id}" is already in progress`,
        );
      }
      // Reserved before the disk check's `await`, so a second click in that
      // window is refused rather than racing onto the same staging files.
      const current = new AbortController();
      controller = current;
      try {
        const space = await diskCheck();
        if (!space.fits) {
          throw new Error(
            `transcription-model: not enough free disk space for "${catalog.id}" ` +
              `(needs ${space.requiredBytes} bytes, ${space.freeBytes} free)`,
          );
        }
        const outcome = await download({
          catalog,
          modelDirectory,
          signal: current.signal,
          onProgress: (progress) => {
            lastProgress = progress;
            broadcast(IPC_CHANNELS.transcriptionModelProgressChanged, progress);
          },
        });
        if (outcome.status === "done") options.onInstalled?.();
        return outcome;
      } finally {
        controller = null;
        lastProgress = null;
      }
    },
  );

  ipcMain.handle(IPC_CHANNELS.transcriptionModelCancel, (_event, modelId: unknown): void => {
    requireCatalogId(modelId);
    controller?.abort();
  });

  return { modelState };
}
