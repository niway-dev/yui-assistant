import { existsSync } from "node:fs";
import { statfs } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ipcMain } from "electron";
import { DIARIZATION_CATALOG, IPC_CHANNELS, diarizationTotalBytes } from "@shared/types";
import type { DiarizationModelState, DownloadOutcome, DownloadProgress } from "@shared/types";
import {
  diarizationModelDirectory,
  diarizationModelsInstalled,
  diarizationStagedBytes,
  downloadDiarizationModels,
  type DownloadDiarizationModelsOptions,
} from "../diarization/diarization-download";
import { checkDiskSpace } from "../models/disk-space";
import { sherpaBinaryPath } from "../transcription/sherpa-process";

/** The Stage B offline diarization binary, beside the transcription server binary. */
const DIARIZATION_BINARY_NAME = "sherpa-onnx-offline-speaker-diarization";

export interface RegisterDiarizationModelIpcOptions {
  /** `app.getPath("userData")`. */
  userData: string;
  /** main -> every window. Injected so this module stays free of `BrowserWindow`. */
  broadcast: (channel: string, payload: unknown) => void;
  /** Injected so tests never touch the network or write real weights. */
  download?: (options: DownloadDiarizationModelsOptions) => Promise<DownloadOutcome>;
  /** Injected so tests never depend on the real disk's free space. */
  statfsImpl?: typeof statfs;
}

export interface DiarizationModelIpc {
  modelState: () => Promise<DiarizationModelState>;
}

/**
 * The in-app download for the two pinned diarization ONNX models (ADR-0096),
 * the counterpart of `transcription-model.ipc.ts` for CAM++ embeddings plus
 * Pyannote segmentation. Same discipline: an installed bundle is never
 * re-downloaded, one download at a time, and the disk-space check is repeated
 * at the click rather than trusted from the last listing.
 *
 * The weights are data and come from the pinned catalog. The offline
 * diarization binary is not downloaded here: `binaryReady` only reports it,
 * and the Stage A live path needs only the ONNX weights.
 */
export function registerDiarizationModelIpc(
  options: RegisterDiarizationModelIpcOptions,
): DiarizationModelIpc {
  const { userData, broadcast } = options;
  const download = options.download ?? downloadDiarizationModels;
  const statfsImpl = options.statfsImpl ?? statfs;
  const catalog = DIARIZATION_CATALOG;
  const modelDirectory = diarizationModelDirectory(userData);
  const totalBytes = diarizationTotalBytes(catalog);

  let controller: AbortController | null = null;
  let lastProgress: DownloadProgress | null = null;

  const diskCheck = () =>
    checkDiskSpace({
      totalBytes,
      existingPartialBytes: diarizationStagedBytes(catalog, modelDirectory),
      volumePath: userData,
      statfsImpl,
    });

  async function modelState(): Promise<DiarizationModelState> {
    const installed = diarizationModelsInstalled(userData);
    return {
      installed,
      binaryReady: existsSync(join(dirname(sherpaBinaryPath(userData)), DIARIZATION_BINARY_NAME)),
      progress: lastProgress,
    };
  }

  ipcMain.handle(
    IPC_CHANNELS.diarizationModelStatus,
    async (): Promise<DiarizationModelState> => modelState(),
  );

  ipcMain.handle(IPC_CHANNELS.diarizationModelDownload, async (): Promise<DownloadOutcome> => {
    if (diarizationModelsInstalled(userData)) {
      throw new Error(`diarization-model: "${catalog.id}" is already downloaded`);
    }
    if (controller) {
      throw new Error(`diarization-model: a download for "${catalog.id}" is already in progress`);
    }
    // Reserved before the disk check's `await`, so a second click in that
    // window is refused rather than racing onto the same staging files.
    const current = new AbortController();
    controller = current;
    try {
      const space = await diskCheck();
      if (!space.fits) {
        throw new Error(
          `diarization-model: not enough free disk space for "${catalog.id}" ` +
            `(needs ${space.requiredBytes} bytes, ${space.freeBytes} free)`,
        );
      }
      const outcome = await download({
        catalog,
        modelDirectory,
        signal: current.signal,
        onProgress: (progress) => {
          lastProgress = progress;
          broadcast(IPC_CHANNELS.diarizationModelProgressChanged, progress);
        },
      });
      return outcome;
    } finally {
      controller = null;
      lastProgress = null;
    }
  });

  ipcMain.handle(IPC_CHANNELS.diarizationModelCancel, (): void => {
    controller?.abort();
  });

  return { modelState };
}
