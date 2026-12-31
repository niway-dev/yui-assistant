/**
 * Stage B offline speaker diarization child process (ADR-0096).
 *
 * Spawns `sherpa-onnx-offline-speaker-diarization` (v1.13.8) over one
 * 16 kHz mono WAV track, with `DYLD_LIBRARY_PATH` for the prebuilt dylibs and
 * an orphan record so the next launch can reap a child a crashed app left
 * behind. A per-track timeout sends `SIGTERM`, then `SIGKILL` after 3 s.
 */
import { spawn, type ChildProcess } from "node:child_process";
import {
  parseSherpaDiarizationOutput,
  type OfflineDiarizationSpan,
} from "@invisible-assistant/overlay-core/diarization-align";
import type { Speaker } from "@invisible-assistant/overlay-core/session-context";
import { diarizationModelPath } from "./diarization-download";
import {
  engineRecordPath,
  removeEngineRecord,
  writeEngineRecord,
} from "../transcription/engine-record";
import { sherpaDiarizationBinaryPath, sherpaLibraryPath } from "../transcription/sherpa-process";

export { parseSherpaDiarizationOutput };
export type { OfflineDiarizationSpan };

/** The orphan record key for Stage B children (beside `"sherpa-onnx"`). */
export const DIARIZATION_ENGINE_NAME = "sherpa-diarization";
/** How long a terminated child gets before it is killed outright. */
export const DIARIZATION_KILL_GRACE_MS = 3_000;
/** Verified clustering thresholds on sherpa-onnx v1.13.8 (ADR-0096). */
export const DIARIZATION_CLUSTER_THRESHOLDS: Readonly<Record<Speaker, number>> = {
  me: 0.65,
  them: 0.55,
};

export interface OfflineDiarizerOptions {
  userData: string;
  resourcesPath?: string;
  /** Test seam; defaults to the staged `sherpa-onnx-offline-speaker-diarization` binary. */
  command?: { file: string; argsPrefix: string[] };
  /** Test seam; defaults to the staged sherpa `lib/` directory. */
  libraryPath?: string;
  /** Test seam for the SIGKILL fallback after `SIGTERM`. */
  killGraceMs?: number;
  /** Test seam for the child kill implementation. */
  spawnImpl?: typeof spawn;
}

export interface OfflineDiarizeTrackRequest {
  wavPath: string;
  channel: Speaker;
  /** Analysed track length; drives the per-track timeout. */
  durationMs: number;
  /** Fixed speaker count for this track; omitted/null uses the channel threshold. */
  numSpeakers?: number | null;
  signal?: AbortSignal;
  engineRunId?: string;
  /** Test seam overriding the timeout derived from `durationMs`. */
  timeoutMs?: number;
}

/**
 * Per-track timeout: `min(120 s, max(30 s, round(durationHours * 45 s)))`.
 * Short calls still get 30 s to load the two ONNX models; long calls cap at
 * 2 minutes.
 */
export function diarizationTimeoutMs(durationMs: number): number {
  const durationHours = Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 3_600_000 : 0;
  return Math.min(120_000, Math.max(30_000, Math.round(durationHours * 45_000)));
}

export interface OfflineDiarizerArgsOptions {
  segmentationModel: string;
  embeddingModel: string;
  channel: Speaker;
  numSpeakers?: number | null;
  wavPath: string;
}

/**
 * Exact sherpa-onnx v1.13.8 CLI flags: `--clustering.num-clusters` when the
 * caller pinned a count, else `--clustering.cluster-threshold` (never the
 * non-existent `--clustering.threshold`) with per-channel calibration.
 */
export function offlineDiarizerArgs(options: OfflineDiarizerArgsOptions): string[] {
  const numSpeakers =
    typeof options.numSpeakers === "number" &&
    Number.isInteger(options.numSpeakers) &&
    options.numSpeakers > 0
      ? options.numSpeakers
      : null;
  const clustering =
    numSpeakers !== null
      ? `--clustering.num-clusters=${numSpeakers}`
      : `--clustering.cluster-threshold=${
          options.channel === "me"
            ? DIARIZATION_CLUSTER_THRESHOLDS.me
            : DIARIZATION_CLUSTER_THRESHOLDS.them
        }`;
  return [
    `--segmentation.pyannote-model=${options.segmentationModel}`,
    `--embedding.model=${options.embeddingModel}`,
    clustering,
    options.wavPath,
  ];
}

function abortError(): Error {
  const error = new Error("offline diarization aborted");
  error.name = "AbortError";
  return error;
}

function timeoutError(timeoutMs: number): Error {
  const error = new Error(`offline diarization timed out after ${timeoutMs} ms`);
  error.name = "TimeoutError";
  return error;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function isDiarizationAbortError(error: unknown): boolean {
  return isAbortError(error);
}

export async function runOfflineDiarizer(
  options: OfflineDiarizerOptions,
  request: OfflineDiarizeTrackRequest,
): Promise<OfflineDiarizationSpan[]> {
  if (request.signal?.aborted) throw abortError();
  const segmentationModel = diarizationModelPath(options.userData, "segmentation");
  const embeddingModel = diarizationModelPath(options.userData, "embedding");
  const args = offlineDiarizerArgs({
    segmentationModel,
    embeddingModel,
    channel: request.channel,
    numSpeakers: request.numSpeakers,
    wavPath: request.wavPath,
  });
  const file =
    options.command?.file ?? sherpaDiarizationBinaryPath(options.userData, options.resourcesPath);
  const libraryPath =
    options.libraryPath ?? sherpaLibraryPath(options.userData, options.resourcesPath);
  const spawnImpl = options.spawnImpl ?? spawn;
  const child: ChildProcess = spawnImpl(file, [...(options.command?.argsPrefix ?? []), ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, DYLD_LIBRARY_PATH: libraryPath },
  });

  const timeoutMs = request.timeoutMs ?? diarizationTimeoutMs(request.durationMs);
  const killGraceMs = options.killGraceMs ?? DIARIZATION_KILL_GRACE_MS;
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  let stderrLength = 0;
  child.stdout?.on("data", (chunk: Buffer) => stdoutChunks.push(chunk.toString("utf8")));
  child.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8");
    stderrChunks.push(text);
    stderrLength += text.length;
    while (stderrLength > 8_000 && stderrChunks.length > 1) {
      stderrLength -= stderrChunks.shift()!.length;
    }
  });

  const exitPromise = new Promise<OfflineDiarizationSpan[]>((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let spawnFailure: Error | null = null;
    let terminating = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;

    const cleanup = (): void => {
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer);
      if (killTimer !== undefined) clearTimeout(killTimer);
      if (onAbort) request.signal?.removeEventListener("abort", onAbort);
    };
    const finish = (error: Error | null): void => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(parseSherpaDiarizationOutput(stdoutChunks.join("")));
    };
    const terminate = (): void => {
      if (settled || terminating) return;
      terminating = true;
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill("SIGTERM");
      killTimer = setTimeout(() => {
        if (!settled) child.kill("SIGKILL");
      }, killGraceMs);
    };
    onAbort = (): void => {
      aborted = true;
      terminate();
    };

    timeoutTimer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);
    request.signal?.addEventListener("abort", onAbort, { once: true });

    child.once("error", (error) => {
      spawnFailure = error;
      // A spawn failure (ENOENT/EACCES) has no pid and may not emit `close`.
      if (child.pid === undefined) {
        finish(new Error(`offline diarization could not start: ${error.message}`));
      }
    });
    child.once("close", (code, signal) => {
      if (timedOut) {
        finish(timeoutError(timeoutMs));
        return;
      }
      if (aborted) {
        finish(abortError());
        return;
      }
      if (spawnFailure) {
        finish(new Error(`offline diarization could not start: ${spawnFailure.message}`));
        return;
      }
      if (code !== 0) {
        const tail = stderrChunks.join("").trim();
        finish(
          new Error(
            `offline diarization exited with ${code ?? signal ?? "unknown"}${
              tail.length > 0 ? `: ${tail}` : ""
            }`,
          ),
        );
        return;
      }
      finish(null);
    });
  });

  const pid = child.pid;
  let recordPath: string | undefined;
  if (pid !== undefined) {
    // The child may exit while its record is written; keep the rejection
    // handled until the caller awaits `exitPromise` below.
    void exitPromise.catch(() => {});
    recordPath = engineRecordPath(options.userData, DIARIZATION_ENGINE_NAME);
    await writeEngineRecord({
      path: recordPath,
      pid,
      port: 0,
      binaryPath: file,
      engineRunId: request.engineRunId ?? "",
    }).catch(() => {
      // Best effort: a record that could not be written only costs the reap.
    });
  }
  try {
    return await exitPromise;
  } finally {
    if (pid !== undefined && recordPath !== undefined) {
      await removeEngineRecord(recordPath, pid).catch(() => {});
    }
  }
}
