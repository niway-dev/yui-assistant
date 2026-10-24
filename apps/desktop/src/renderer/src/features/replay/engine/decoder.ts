/**
 * The decoder port the replay engine and the exports consume. The production
 * adapter (`mediabunny-decoder.ts`) demuxes the part's `.mka` and decodes
 * Opus with WebCodecs; tests pass a fake that yields synthetic blocks.
 */

import type { ReplayAudioSource } from "@shared/types/call-audio";

/** A run of mono PCM starting at `startMs` (`sessionMs`). */
export interface DecodedBlock {
  startMs: number;
  sampleRate: number;
  samples: Float32Array<ArrayBuffer>;
}

export interface ReplayTrackDecoder {
  /** `sessionMs` of the last key packet at or before `ms` (0 when none). */
  keyframeAtOrBeforeMs(ms: number): Promise<number>;
  /** Blocks of about `BLOCK_MS`, in order, from the packet containing `startMs`. */
  blocks(startMs: number): AsyncGenerator<DecodedBlock, void, undefined>;
}

export interface ReplayDecoder {
  /** Length of the longest track, `sessionMs`. */
  durationMs: number;
  /** In file order: index `i` is the part's `tracks[i]`. */
  tracks: ReplayTrackDecoder[];
  dispose(): void;
}

export type OpenReplayDecoder = (source: ReplayAudioSource) => Promise<ReplayDecoder>;

export function blockDurationMs(block: DecodedBlock): number {
  return (block.samples.length / block.sampleRate) * 1000;
}

/** One decoded packet's worth of PCM, as the demuxer hands it over. */
export interface PcmChunk {
  timestampMs: number;
  sampleRate: number;
  samples: Float32Array;
}

/** Two chunks closer than this count as contiguous (Matroska timestamps are whole milliseconds). */
const CONTIGUITY_TOLERANCE_MS = 2;

/**
 * Joins small decoded packets (20 ms of Opus each) into blocks of about
 * `blockMs`, so the engine schedules one source node per second instead of
 * fifty. A timestamp jump or a sample-rate change closes the current block.
 * Samples before `sessionMs` 0 (Opus pre-skip) are dropped.
 */
export async function* coalesceBlocks(
  chunks: AsyncIterable<PcmChunk>,
  blockMs: number,
): AsyncGenerator<DecodedBlock, void, undefined> {
  let parts: Float32Array[] = [];
  let length = 0;
  let startMs = 0;
  let sampleRate = 0;

  const flush = (): DecodedBlock | null => {
    if (length === 0) return null;
    const samples = new Float32Array(length);
    let at = 0;
    for (const part of parts) {
      samples.set(part, at);
      at += part.length;
    }
    const block = { startMs, sampleRate, samples };
    parts = [];
    length = 0;
    return block;
  };

  for await (const raw of chunks) {
    let chunk = raw;
    if (chunk.timestampMs < 0) {
      const skip = Math.round((-chunk.timestampMs / 1000) * chunk.sampleRate);
      if (skip >= chunk.samples.length) continue;
      chunk = {
        timestampMs: 0,
        sampleRate: chunk.sampleRate,
        samples: chunk.samples.subarray(skip),
      };
    }
    if (length > 0) {
      const expectedMs = startMs + (length / sampleRate) * 1000;
      const jumped = Math.abs(chunk.timestampMs - expectedMs) > CONTIGUITY_TOLERANCE_MS;
      if (jumped || chunk.sampleRate !== sampleRate) {
        const block = flush();
        if (block) yield block;
      }
    }
    if (length === 0) {
      startMs = chunk.timestampMs;
      sampleRate = chunk.sampleRate;
    }
    parts.push(chunk.samples);
    length += chunk.samples.length;
    if ((length / sampleRate) * 1000 >= blockMs) {
      const block = flush();
      if (block) yield block;
    }
  }
  const last = flush();
  if (last) yield last;
}
