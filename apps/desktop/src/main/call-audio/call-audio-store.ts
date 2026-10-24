import { randomBytes } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { join } from "node:path";
import {
  isValidSessionId,
  readSessionMetadata,
  sessionDir,
} from "@invisible-assistant/overlay-core/session-store";
import {
  CALL_AUDIO_CODEC,
  CALL_AUDIO_DIR_NAME,
  CALL_AUDIO_FILENAME,
  CALL_AUDIO_FRAME_MS,
  CALL_AUDIO_MANIFEST_FILENAME,
  CALL_AUDIO_PEAKS_FILENAME,
  PEAKS_PER_SECOND,
  callAudioPartDirName,
  isCallAudioTrack,
  type CallAudioBeginPartInput,
  type CallAudioBeginPartResult,
  type CallAudioDeleteReason,
  type CallAudioEndPartInput,
  type CallAudioFile,
  type CallAudioGap,
  type CallAudioManifest,
  type CallAudioReadInput,
  type CallAudioRetentionDays,
  type CallAudioWriteInput,
} from "@shared/types";

/**
 * Call audio on disk (`shared/types/call-audio.ts` "On disk"): one
 * `audio/` folder inside the session's own folder, so `deleteSession`
 * removes it with the call. Main is the only process that touches these
 * files; the rail window streams bytes in through `write`, History reads
 * ranges back through `readRange`.
 *
 * Stateful only where it must be: a part being recorded keeps its two files
 * open, so a write is one positional `write` on an open handle and never an
 * open-append-close per 20 ms of audio. Everything else reads and writes the
 * manifest from disk each time.
 */

/** Largest range one `readRange` returns. The replay engine reads ~1 s blocks; this only bounds a bad request. */
export const CALL_AUDIO_MAX_READ_BYTES = 8 * 1024 * 1024;

const DAY_MS = 86_400_000;

interface OpenFile {
  handle: FileHandle;
  /** End of the furthest byte written: where an append (`position: null`) goes. */
  end: number;
  /** Writes run one after another, in arrival order. */
  queue: Promise<void>;
}

interface OpenPart {
  sessionId: string;
  partIndex: number;
  trackCount: number;
  files: Record<CallAudioFile, OpenFile>;
}

export interface CallAudioStore {
  beginPart(input: CallAudioBeginPartInput): Promise<CallAudioBeginPartResult>;
  write(input: CallAudioWriteInput): Promise<void>;
  endPart(input: CallAudioEndPartInput): Promise<CallAudioManifest>;
  readManifest(sessionId: string): Promise<CallAudioManifest | null>;
  readRange(input: CallAudioReadInput): Promise<Uint8Array>;
  /** `null` when the call never saved audio (nothing to delete, nothing written). */
  deleteAudio(
    sessionId: string,
    reason: CallAudioDeleteReason,
    now: number,
  ): Promise<CallAudioManifest | null>;
  /** Deletes every complete call audio older than `retentionDays`; returns the session ids it removed. */
  runRetention(now: number, retentionDays: CallAudioRetentionDays): Promise<string[]>;
  /**
   * Completes the parts a crash or a force quit left `recording` (no open
   * handle in this process), with the duration their `peaks.bin` proves.
   * Run at launch, before anything records. Returns the session ids fixed.
   */
  recoverInterrupted(): Promise<string[]>;
  /** Whether this process is recording into `sessionId` right now. */
  isRecording(sessionId: string): boolean;
  /** Closes every open handle without completing anything (quit, tests). */
  closeAll(): Promise<void>;
}

/** Whether a call that ended at `endedAt` is past its audio's retention at `now`. */
export function retentionExpired(
  endedAt: number | null,
  now: number,
  retentionDays: CallAudioRetentionDays,
): boolean {
  if (retentionDays === null || endedAt === null) return false;
  return now - endedAt > retentionDays * DAY_MS;
}

function assertSessionId(sessionId: unknown): asserts sessionId is string {
  if (!isValidSessionId(sessionId)) {
    throw new Error(`call-audio-store: invalid session id: ${JSON.stringify(sessionId)}`);
  }
}

function assertPartIndex(partIndex: unknown): asserts partIndex is number {
  if (typeof partIndex !== "number" || !Number.isInteger(partIndex) || partIndex < 0) {
    throw new Error(`call-audio-store: invalid part index: ${JSON.stringify(partIndex)}`);
  }
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isEnoent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

function fileName(file: CallAudioFile): string {
  if (file === "audio") return CALL_AUDIO_FILENAME;
  if (file === "peaks") return CALL_AUDIO_PEAKS_FILENAME;
  throw new Error(`call-audio-store: unknown file: ${JSON.stringify(file)}`);
}

/** A gap as the recorder sends it, checked before it lands in the manifest. */
export function isCallAudioGap(value: unknown): value is CallAudioGap {
  if (typeof value !== "object" || value === null) return false;
  const gap = value as Record<string, unknown>;
  return (
    (gap["track"] === null || isCallAudioTrack(gap["track"])) &&
    isNonNegativeInteger(gap["startMs"]) &&
    isNonNegativeInteger(gap["endMs"]) &&
    (gap["endMs"] as number) >= (gap["startMs"] as number) &&
    (gap["reason"] === "paused" || gap["reason"] === "dropout" || gap["reason"] === "not-captured")
  );
}

export function createCallAudioStore(sessionsRoot: string): CallAudioStore {
  const openParts = new Map<string, OpenPart>();
  const partKey = (sessionId: string, partIndex: number): string => `${sessionId}#${partIndex}`;

  const audioDir = (sessionId: string): string =>
    join(sessionDir(sessionsRoot, sessionId), CALL_AUDIO_DIR_NAME);
  const manifestPath = (sessionId: string): string =>
    join(audioDir(sessionId), CALL_AUDIO_MANIFEST_FILENAME);
  const partDir = (sessionId: string, partIndex: number): string =>
    join(audioDir(sessionId), callAudioPartDirName(partIndex));
  const filePath = (sessionId: string, partIndex: number, file: CallAudioFile): string =>
    join(partDir(sessionId, partIndex), fileName(file));

  const readManifest = async (sessionId: string): Promise<CallAudioManifest | null> => {
    assertSessionId(sessionId);
    let raw: string;
    try {
      raw = await readFile(manifestPath(sessionId), "utf8");
    } catch (error) {
      if (isEnoent(error)) return null;
      throw error;
    }
    return JSON.parse(raw) as CallAudioManifest;
  };

  /** Temp file + rename: a crash mid-write leaves the old manifest, never half a new one. */
  const writeManifest = async (sessionId: string, manifest: CallAudioManifest): Promise<void> => {
    const target = manifestPath(sessionId);
    const temp = `${target}.tmp-${randomBytes(4).toString("hex")}`;
    await mkdir(audioDir(sessionId), { recursive: true });
    await writeFile(temp, `${JSON.stringify(manifest, null, 2)}\n`);
    await rename(temp, target);
  };

  const fileSize = async (path: string): Promise<number> => {
    try {
      return (await stat(path)).size;
    } catch (error) {
      if (isEnoent(error)) return 0;
      throw error;
    }
  };

  const closePart = async (part: OpenPart, sync: boolean): Promise<void> => {
    openParts.delete(partKey(part.sessionId, part.partIndex));
    for (const file of Object.values(part.files)) {
      await file.queue.catch(() => {});
      if (sync) await file.handle.sync();
      await file.handle.close();
    }
  };

  const deleteAudio: CallAudioStore["deleteAudio"] = async (sessionId, reason, now) => {
    assertSessionId(sessionId);
    const manifest = await readManifest(sessionId);
    if (!manifest) return null;
    for (const part of openParts.values()) {
      if (part.sessionId === sessionId) await closePart(part, false);
    }
    for (const part of manifest.parts) {
      await rm(partDir(sessionId, part.index), { recursive: true, force: true });
    }
    const deleted: CallAudioManifest = {
      ...manifest,
      status: "deleted",
      deletedAt: now,
      deleteReason: reason,
    };
    await writeManifest(sessionId, deleted);
    return deleted;
  };

  const listSessionIds = async (): Promise<string[]> => {
    try {
      const entries = await readdir(sessionsRoot, { withFileTypes: true });
      return entries.filter((e) => e.isDirectory() && isValidSessionId(e.name)).map((e) => e.name);
    } catch (error) {
      if (isEnoent(error)) return [];
      throw error;
    }
  };

  const isRecording = (sessionId: string): boolean =>
    [...openParts.values()].some((part) => part.sessionId === sessionId);

  return {
    readManifest,
    isRecording,

    beginPart: async (input) => {
      assertSessionId(input.sessionId);
      const { sessionId } = input;
      const existing = await readManifest(sessionId);
      const parts = existing && existing.status !== "deleted" ? existing.parts : [];
      // A resumed call (ADR-0083) names its part, so `part-<n+1>/` matches
      // the call's own part even when an earlier part recorded nothing.
      const partIndex =
        input.partIndex ?? parts.reduce((next, part) => Math.max(next, part.index + 1), 0);
      if (parts.some((part) => part.index === partIndex)) {
        throw new Error(`call-audio-store: part ${partIndex} of ${sessionId} was already recorded`);
      }
      await mkdir(partDir(sessionId, partIndex), { recursive: true });
      const openFile = async (file: CallAudioFile): Promise<OpenFile> => ({
        handle: await open(filePath(sessionId, partIndex, file), "w"),
        end: 0,
        queue: Promise.resolve(),
      });
      const audio = await openFile("audio");
      const peaks = await openFile("peaks");
      openParts.set(partKey(sessionId, partIndex), {
        sessionId,
        partIndex,
        trackCount: input.tracks.length,
        files: { audio, peaks },
      });
      await writeManifest(sessionId, {
        version: 1,
        status: "recording",
        codec: CALL_AUDIO_CODEC,
        sampleRate: input.sampleRate,
        bitrate: input.bitrate,
        peaksPerSecond: PEAKS_PER_SECOND,
        parts: [
          ...parts,
          {
            index: partIndex,
            startedAt: input.startedAt,
            durationMs: null,
            tracks: input.tracks,
            gaps: [],
            bytes: null,
            audioBytes: null,
            peaksBytes: null,
          },
        ],
      });
      return { partIndex };
    },

    write: async (input) => {
      assertSessionId(input.sessionId);
      assertPartIndex(input.partIndex);
      const part = openParts.get(partKey(input.sessionId, input.partIndex));
      if (!part) {
        throw new Error(
          `call-audio-store: no part ${input.partIndex} is being recorded for ${input.sessionId}`,
        );
      }
      if (input.position !== null && !isNonNegativeInteger(input.position)) {
        throw new Error("call-audio-store: write position must be a non-negative integer or null");
      }
      if (!(input.bytes instanceof Uint8Array)) {
        throw new Error("call-audio-store: write expects bytes");
      }
      fileName(input.file);
      const target = part.files[input.file];
      const run = target.queue.then(async () => {
        const position = input.position ?? target.end;
        await target.handle.write(input.bytes, 0, input.bytes.byteLength, position);
        target.end = Math.max(target.end, position + input.bytes.byteLength);
      });
      // The chain survives a failed write; the caller still sees the failure.
      target.queue = run.catch(() => {});
      return run;
    },

    endPart: async (input) => {
      assertSessionId(input.sessionId);
      assertPartIndex(input.partIndex);
      if (!isNonNegativeInteger(input.durationMs)) {
        throw new Error("call-audio-store: durationMs must be a non-negative integer");
      }
      if (!Array.isArray(input.gaps) || !input.gaps.every(isCallAudioGap)) {
        throw new Error("call-audio-store: gaps must be a list of call audio gaps");
      }
      const part = openParts.get(partKey(input.sessionId, input.partIndex));
      if (!part) {
        throw new Error(
          `call-audio-store: no part ${input.partIndex} is being recorded for ${input.sessionId}`,
        );
      }
      await closePart(part, true);
      const manifest = await readManifest(input.sessionId);
      if (!manifest) throw new Error("call-audio-store: the manifest vanished while recording");
      const audioBytes = await fileSize(filePath(input.sessionId, input.partIndex, "audio"));
      const peaksBytes = await fileSize(filePath(input.sessionId, input.partIndex, "peaks"));
      const bytes = audioBytes + peaksBytes;
      const completed: CallAudioManifest = {
        ...manifest,
        status: "complete",
        parts: manifest.parts.map((p) =>
          p.index === input.partIndex
            ? {
                ...p,
                durationMs: input.durationMs,
                gaps: input.gaps,
                bytes,
                audioBytes,
                peaksBytes,
              }
            : p,
        ),
      };
      await writeManifest(input.sessionId, completed);
      return completed;
    },

    readRange: async (input) => {
      assertSessionId(input.sessionId);
      assertPartIndex(input.partIndex);
      if (!isNonNegativeInteger(input.offset) || !isNonNegativeInteger(input.length)) {
        throw new Error("call-audio-store: offset and length must be non-negative integers");
      }
      const length = Math.min(input.length, CALL_AUDIO_MAX_READ_BYTES);
      let handle: FileHandle;
      try {
        handle = await open(filePath(input.sessionId, input.partIndex, input.file), "r");
      } catch (error) {
        if (isEnoent(error)) return new Uint8Array(0);
        throw error;
      }
      try {
        const buffer = new Uint8Array(length);
        const { bytesRead } = await handle.read(buffer, 0, length, input.offset);
        // A copy when short: IPC clones a view's whole buffer, not just the view.
        return bytesRead === length ? buffer : buffer.slice(0, bytesRead);
      } finally {
        await handle.close();
      }
    },

    deleteAudio,

    runRetention: async (now, retentionDays) => {
      if (retentionDays === null) return [];
      const removed: string[] = [];
      for (const sessionId of await listSessionIds()) {
        if (isRecording(sessionId)) continue;
        const manifest = await readManifest(sessionId).catch(() => null);
        if (manifest?.status !== "complete") continue;
        const metadata = await readSessionMetadata(sessionsRoot, sessionId).catch(() => null);
        if (!retentionExpired(metadata?.endedAt ?? null, now, retentionDays)) continue;
        await deleteAudio(sessionId, "retention", now);
        removed.push(sessionId);
      }
      return removed;
    },

    recoverInterrupted: async () => {
      const fixed: string[] = [];
      for (const sessionId of await listSessionIds()) {
        if (isRecording(sessionId)) continue;
        const manifest = await readManifest(sessionId).catch(() => null);
        if (manifest?.status !== "recording") continue;
        const parts: CallAudioManifest["parts"] = [];
        for (const part of manifest.parts) {
          if (part.durationMs !== null) {
            parts.push(part);
            continue;
          }
          const audioBytes = await fileSize(filePath(sessionId, part.index, "audio"));
          const peaksBytes = await fileSize(filePath(sessionId, part.index, "peaks"));
          const rows = Math.floor(peaksBytes / Math.max(1, part.tracks.length));
          parts.push({
            ...part,
            durationMs: rows * CALL_AUDIO_FRAME_MS,
            bytes: audioBytes + peaksBytes,
            audioBytes,
            peaksBytes,
          });
        }
        await writeManifest(sessionId, { ...manifest, status: "complete", parts });
        fixed.push(sessionId);
      }
      return fixed;
    },

    closeAll: async () => {
      for (const part of openParts.values()) await closePart(part, false);
    },
  };
}
