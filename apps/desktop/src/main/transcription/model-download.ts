import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
  unlinkSync,
  type WriteStream,
} from "node:fs";
import { join } from "node:path";

export interface DownloadProgress {
  modelId: string;
  receivedBytes: number;
  totalBytes: number;
}

export type DownloadOutcome =
  | { status: "done"; path: string }
  | { status: "cancelled" }
  | { status: "checksum-failed"; expected: string; actual: string }
  | { status: "failed"; message: string };

/**
 * The only fields this module needs from a catalog entry — deliberately
 * narrower than either `WhisperModelEntry` or the verified half of
 * `ModelEntry` (`llm-catalog.ts`), so this stays the one downloader both
 * catalogs share (`llm-models.ipc.ts` reuses it for language models) rather
 * than each catalog growing its own near-identical copy. Both real entry
 * types satisfy this structurally, with no conversion needed at the call
 * site.
 */
export interface DownloadableEntry {
  id: string;
  file: string;
  bytes: number;
  sha256: string;
}

export interface DownloadModelOptions {
  entry: DownloadableEntry;
  /** `<userData>/models/whisper` or `<userData>/models/llm` — the layout `runtime-locator.ts` already resolves. */
  directory: string;
  /**
   * The exact URL to fetch — computed by the caller from its own catalog
   * (`modelDownloadUrl` for Whisper, `llmModelDownloadUrl` for language
   * models) rather than by this module, which has no opinion on where any
   * catalog's files are hosted.
   */
  url: string;
  signal: AbortSignal;
  onProgress: (progress: DownloadProgress) => void;
  fetchImpl?: typeof fetch;
  /**
   * How long the transfer may go without a byte before it is abandoned as
   * `failed`. Defaults to `DOWNLOAD_STALL_TIMEOUT_MS`.
   */
  stallTimeoutMs?: number;
}

/**
 * A connection that stays open but stops sending (Wi-Fi dropping without a
 * reset) never errors by itself, so without this the download would wait
 * forever at the same percentage. Long enough for a slow link between chunks.
 */
export const DOWNLOAD_STALL_TIMEOUT_MS = 30_000;

/**
 * Fetches one catalog model, resuming an interrupted transfer and verifying
 * it before it is ever visible at the path `runtime-locator.ts` resolves.
 *
 * The invariant this protects: a file at the real path is always a verified
 * file. The transfer always lands in `<file>.partial` first; only a SHA-256
 * match against the catalog earns a `renameSync` onto the real path — the
 * same write-then-rename shape `overlay-window-state.ts` uses, and for the
 * same reason, a crash mid-write must never leave something that looks
 * finished.
 *
 * A checksum failure deletes the partial (a body that already hashed wrong
 * is not a resumption point — resuming it would fail forever). Cancelling
 * does not: the partial is left exactly where it is, so cancelling now and
 * resuming later costs nothing. A stall (no byte for `stallTimeoutMs`) is a
 * `failed`, and keeps the partial the same way.
 */
export async function downloadModel(options: DownloadModelOptions): Promise<DownloadOutcome> {
  const { entry, directory, url, signal, onProgress } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const stallTimeoutMs = options.stallTimeoutMs ?? DOWNLOAD_STALL_TIMEOUT_MS;

  // Aborts the request when no byte arrives in time; re-armed on every chunk.
  const stall = new AbortController();
  let stallTimer: ReturnType<typeof setTimeout> | undefined;
  const armStallTimer = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => stall.abort(), stallTimeoutMs);
  };
  const requestSignal = AbortSignal.any([signal, stall.signal]);
  const interrupted = (error: unknown): DownloadOutcome => {
    if (signal.aborted) return { status: "cancelled" };
    if (stall.signal.aborted) {
      return {
        status: "failed",
        message: `download stalled: no data for ${Math.round(stallTimeoutMs / 1000)} s`,
      };
    }
    return { status: "failed", message: describeError(error) };
  };

  mkdirSync(directory, { recursive: true });
  const finalPath = join(directory, entry.file);
  const partialPath = `${finalPath}.partial`;

  let receivedBytes = existsSync(partialPath) ? statSync(partialPath).size : 0;
  // Larger than the file can be is not a resumption point of anything.
  if (receivedBytes > entry.bytes) {
    unlinkSync(partialPath);
    receivedBytes = 0;
  }
  onProgress({ modelId: entry.id, receivedBytes, totalBytes: entry.bytes });

  // Every byte is already on disk — the app quit between the last write and
  // the rename, or while hashing. A range request for nothing earns a `416`,
  // so the file is verified as it stands instead: installed on a match,
  // discarded and fetched again from zero on a mismatch.
  if (receivedBytes > 0 && receivedBytes === entry.bytes) {
    const installed = await installIfVerified(partialPath, finalPath, entry.sha256);
    if (installed) return installed;
    receivedBytes = 0;
    onProgress({ modelId: entry.id, receivedBytes, totalBytes: entry.bytes });
  }

  const headers: Record<string, string> = {};
  if (receivedBytes > 0) {
    headers.Range = `bytes=${receivedBytes}-`;
  }

  let response: Response;
  armStallTimer();
  try {
    response = await fetchImpl(url, { headers, signal: requestSignal });
  } catch (error) {
    clearTimeout(stallTimer);
    return interrupted(error);
  }

  // `416 Range Not Satisfiable`: the server holds nothing past what is on
  // disk. Treated like a full partial — hash what is there; on a mismatch
  // start over from zero, which sends no range and so cannot loop here.
  if (response.status === 416 && receivedBytes > 0) {
    clearTimeout(stallTimer);
    await discardBody(response);
    const installed = await installIfVerified(partialPath, finalPath, entry.sha256);
    if (installed) return installed;
    return downloadModel(options);
  }

  if (!response.ok) {
    clearTimeout(stallTimer);
    await discardBody(response);
    return { status: "failed", message: `download returned ${response.status}` };
  }

  // A `206` means the server honoured the range and is sending only the
  // remainder; anything else (typically `200`) means it ignored the range
  // and is sending the whole body from byte zero — appending that onto what
  // is already on disk would double it into a corrupt file, so the partial
  // is truncated and the transfer starts over.
  const resuming = response.status === 206;
  if (!resuming) {
    receivedBytes = 0;
    onProgress({ modelId: entry.id, receivedBytes, totalBytes: entry.bytes });
  }

  if (!response.body) {
    clearTimeout(stallTimer);
    return { status: "failed", message: "download response had no body" };
  }

  const writeStream = createWriteStream(partialPath, { flags: resuming ? "a" : "w" });
  try {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      armStallTimer();
      await writeChunk(writeStream, value);
      receivedBytes += value.byteLength;
      onProgress({ modelId: entry.id, receivedBytes, totalBytes: entry.bytes });
    }
    await endStream(writeStream);
  } catch (error) {
    await endStream(writeStream).catch(() => {
      /* best-effort flush of whatever was already written */
    });
    return interrupted(error);
  } finally {
    clearTimeout(stallTimer);
  }

  const actual = await hashFile(partialPath);
  if (actual !== entry.sha256) {
    unlinkSync(partialPath);
    return { status: "checksum-failed", expected: entry.sha256, actual };
  }

  renameSync(partialPath, finalPath);
  return { status: "done", path: finalPath };
}

/**
 * Renames a `.partial` whose hash matches into place; deletes it otherwise
 * and returns `null`, so the caller fetches it again from zero.
 */
async function installIfVerified(
  partialPath: string,
  finalPath: string,
  sha256: string,
): Promise<DownloadOutcome | null> {
  if ((await hashFile(partialPath)) === sha256) {
    renameSync(partialPath, finalPath);
    return { status: "done", path: finalPath };
  }
  unlinkSync(partialPath);
  return null;
}

async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    /* already consumed, locked, or torn down */
  }
}

function writeChunk(stream: WriteStream, chunk: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.write(chunk, (error) => (error ? reject(error) : resolve()));
  });
}

function endStream(stream: WriteStream): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.end((error?: Error | null) => (error ? reject(error) : resolve()));
  });
}

/**
 * Hashes the finished `.partial` as one pass over the file on disk rather
 * than accumulating the digest alongside the write loop above: a resumed
 * download must hash the bytes that were already there before this call
 * started too, so a single pass over the complete file is the simpler
 * correct option, and it still streams — the whole model is never buffered
 * in memory at once.
 */
function hashFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
