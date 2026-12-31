import { existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  DIARIZATION_CATALOG,
  diarizationFileByRole,
  diarizationTotalBytes,
  type DiarizationCatalog,
  type DiarizationFileRole,
} from "../../shared/models/diarization-catalog";
import {
  downloadModel,
  type DownloadModelOptions,
  type DownloadOutcome,
  type DownloadProgress,
} from "../transcription/model-download";

export interface DownloadDiarizationModelsOptions {
  catalog: DiarizationCatalog;
  /** `<userData>/models/diarization/sherpa-diarization-v1` — where both ONNX files land. */
  modelDirectory: string;
  signal: AbortSignal;
  onProgress: (progress: DownloadProgress) => void;
  fetchImpl?: typeof fetch;
  /** Test seam; defaults to the shared single-file downloader. */
  downloadFile?: (options: DownloadModelOptions) => Promise<DownloadOutcome>;
}

/** Where the diarization models are installed for one `userData` directory. */
export function diarizationModelDirectory(userData: string): string {
  return join(userData, "models", "diarization", DIARIZATION_CATALOG.directory);
}

/** The installed path of one pinned diarization file, resolved by its role. */
export function diarizationModelPath(userData: string, role: DiarizationFileRole): string {
  return join(
    diarizationModelDirectory(userData),
    diarizationFileByRole(DIARIZATION_CATALOG, role).file,
  );
}

/** Both pinned model files are present: the bundle is either complete or missing. */
export function diarizationModelsInstalled(userData: string): boolean {
  const directory = diarizationModelDirectory(userData);
  return DIARIZATION_CATALOG.files.every((entry) => existsSync(join(directory, entry.file)));
}

/** Where files land until the whole bundle is verified. */
export function diarizationStagingDirectory(modelDirectory: string): string {
  return `${modelDirectory}.partial`;
}

/**
 * Bytes already fetched toward the bundle: verified files in staging plus any
 * in-progress `.partial`. Only what is left needs fresh disk space.
 */
export function diarizationStagedBytes(
  catalog: DiarizationCatalog,
  modelDirectory: string,
): number {
  const staging = diarizationStagingDirectory(modelDirectory);
  let bytes = 0;
  for (const entry of catalog.files) {
    const verified = join(staging, entry.file);
    const partial = `${verified}.partial`;
    if (existsSync(verified)) bytes += entry.bytes;
    // Capped at the file's size: an oversize partial is deleted on the next
    // attempt (`downloadModel`), so it is not bytes the disk check can credit.
    else if (existsSync(partial)) bytes += Math.min(statSync(partial).size, entry.bytes);
  }
  return bytes;
}

/**
 * Downloads both diarization ONNX files all-or-nothing (ADR-0096).
 *
 * Each file goes through `downloadModel` — resumable `.partial`, SHA-256,
 * then rename — into a staging directory beside the real one. Only when both
 * are verified does staging become the model directory, in one rename, so the
 * loader never sees a CAM++ embedding model beside a missing segmentation
 * model.
 *
 * A failure or cancel leaves staging in place. Verified files are kept, so a
 * retry fetches only what is missing.
 */
export async function downloadDiarizationModels(
  options: DownloadDiarizationModelsOptions,
): Promise<DownloadOutcome> {
  const { catalog, modelDirectory, signal, onProgress } = options;
  const downloadFile = options.downloadFile ?? downloadModel;
  const staging = diarizationStagingDirectory(modelDirectory);
  const totalBytes = diarizationTotalBytes(catalog);
  mkdirSync(staging, { recursive: true });

  let completedBytes = 0;
  for (const entry of catalog.files) {
    if (existsSync(join(staging, entry.file))) {
      completedBytes += entry.bytes;
      continue;
    }
    const before = completedBytes;
    const outcome = await downloadFile({
      entry: {
        id: catalog.id,
        file: entry.file,
        bytes: entry.bytes,
        sha256: entry.sha256,
      },
      directory: staging,
      url: entry.url,
      signal,
      fetchImpl: options.fetchImpl,
      onProgress: (progress) =>
        onProgress({
          modelId: catalog.id,
          receivedBytes: before + progress.receivedBytes,
          totalBytes,
        }),
    });
    if (outcome.status !== "done") return outcome;
    completedBytes += entry.bytes;
  }
  onProgress({ modelId: catalog.id, receivedBytes: totalBytes, totalBytes });

  // Anything already at the real path is incomplete — a caller refuses to
  // download over an installed bundle — so it is replaced, not merged.
  rmSync(modelDirectory, { recursive: true, force: true });
  renameSync(staging, modelDirectory);
  return { status: "done", path: modelDirectory };
}
