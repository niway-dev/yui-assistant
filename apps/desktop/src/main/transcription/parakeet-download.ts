import { existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  parakeetFileDownloadUrl,
  parakeetTotalBytes,
  type ParakeetCatalog,
} from "../../shared/models/parakeet-catalog";
import {
  downloadModel,
  type DownloadModelOptions,
  type DownloadOutcome,
  type DownloadProgress,
} from "./model-download";

export interface DownloadParakeetModelOptions {
  catalog: ParakeetCatalog;
  /** The directory `sherpa-process.ts` loads the checkpoint from. */
  modelDirectory: string;
  signal: AbortSignal;
  onProgress: (progress: DownloadProgress) => void;
  fetchImpl?: typeof fetch;
  /** Test seam; defaults to the shared single-file downloader. */
  downloadFile?: (options: DownloadModelOptions) => Promise<DownloadOutcome>;
}

/** Where files land until the whole checkpoint is verified. */
export function parakeetStagingDirectory(modelDirectory: string): string {
  return `${modelDirectory}.partial`;
}

/**
 * Bytes already fetched toward the checkpoint: verified files in staging plus
 * any in-progress `.partial`. Only what is left needs fresh disk space.
 */
export function parakeetStagedBytes(catalog: ParakeetCatalog, modelDirectory: string): number {
  const staging = parakeetStagingDirectory(modelDirectory);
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
 * Downloads the Parakeet checkpoint all-or-nothing.
 *
 * Each file goes through `downloadModel` — resumable `.partial`, SHA-256,
 * then rename — into a staging directory beside the real one. Only when all
 * four are verified does the staging directory become the model directory,
 * in one rename. So the directory the engine reads is either absent or a
 * complete, verified checkpoint: never a v3 encoder beside a missing joiner.
 *
 * A failure or cancel leaves staging in place. Verified files are kept, so a
 * retry fetches only what is missing.
 */
export async function downloadParakeetModel(
  options: DownloadParakeetModelOptions,
): Promise<DownloadOutcome> {
  const { catalog, modelDirectory, signal, onProgress } = options;
  const downloadFile = options.downloadFile ?? downloadModel;
  const staging = parakeetStagingDirectory(modelDirectory);
  const totalBytes = parakeetTotalBytes(catalog);
  mkdirSync(staging, { recursive: true });

  let completedBytes = 0;
  for (const entry of catalog.files) {
    if (existsSync(join(staging, entry.file))) {
      completedBytes += entry.bytes;
      continue;
    }
    const before = completedBytes;
    const outcome = await downloadFile({
      entry: { id: catalog.id, file: entry.file, bytes: entry.bytes, sha256: entry.sha256 },
      directory: staging,
      url: parakeetFileDownloadUrl(catalog, entry.file),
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

  // Anything already at the real path is incomplete — the caller refuses to
  // download over an installed checkpoint — so it is replaced, not merged.
  rmSync(modelDirectory, { recursive: true, force: true });
  renameSync(staging, modelDirectory);
  return { status: "done", path: modelDirectory };
}
