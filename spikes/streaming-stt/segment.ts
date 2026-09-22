/**
 * Cuts a fixture into the exact segments the app would send an engine.
 *
 * The app never hands a whole recording to a transcription engine: the
 * renderer's VAD (`packages/overlay-core/src/vad.ts`, `DEFAULT_VAD_CONFIG`)
 * closes a segment after 560 ms of silence or 12 s of speech, and the main
 * process posts that one segment. A whole-file benchmark therefore measures
 * something the product never does — it hides both the per-segment latency
 * that people feel and the invented text that arrives with a noise-only
 * segment.
 *
 * Output is a directory of `NNN.wav` files plus `index.json`, so each engine
 * runner reads the same segments in the same order and the comparison is
 * about the engine alone.
 *
 * `--silence-ms` / `--pre-roll-ms` / `--max-seconds` override
 * `DEFAULT_VAD_CONFIG`, so the same recording can be re-cut at several
 * settings and the engine measured against each — the cut, not the engine, is
 * what decides how long a person waits to see their own words.
 *
 * Run: `bun spikes/streaming-stt/segment.ts <fixture.wav> <out-dir> [--silence-ms N] [--pre-roll-ms N] [--max-seconds N]`
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// Relative imports, not the `@invisible-assistant/overlay-core/*` specifier:
// the repository root is not a workspace member, so a spike script run from
// here resolves nothing. Importing the source directly also guarantees the
// spike segments audio with the exact code the app ships.
import { encodeWav16 } from "../../packages/overlay-core/src/wav";
import {
  chunkIntoFrames,
  createVadChannel,
  DEFAULT_VAD_CONFIG,
  type VadConfig,
} from "../../packages/overlay-core/src/vad";

export interface SegmentIndexEntry {
  file: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  endReason: string;
}

/** Minimal 16-bit PCM WAV reader — the fixtures are written by ffmpeg in exactly that format. */
export function readWav16(path: string): { sampleRate: number; samples: Float32Array } {
  const buffer = readFileSync(path);
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error(`${path}: not a RIFF/WAVE file`);
  }
  let sampleRate = 0;
  let bitsPerSample = 0;
  let channels = 0;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      channels = buffer.readUInt16LE(body + 2);
      sampleRate = buffer.readUInt32LE(body + 4);
      bitsPerSample = buffer.readUInt16LE(body + 14);
    } else if (id === "data") {
      if (bitsPerSample !== 16 || channels !== 1) {
        throw new Error(`${path}: expected 16-bit mono, got ${bitsPerSample}-bit ${channels}ch`);
      }
      const count = Math.floor(size / 2);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i += 1) samples[i] = buffer.readInt16LE(body + i * 2) / 32768;
      return { sampleRate, samples };
    }
    offset = body + size + (size % 2);
  }
  throw new Error(`${path}: no data chunk`);
}

function floatTo16BitPcm(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(i * 2, Math.round(clamped * 32767), true);
  }
  return out;
}

export function segmentFixture(
  wavPath: string,
  outDir: string,
  overrides: Partial<VadConfig> = {},
): SegmentIndexEntry[] {
  const { sampleRate, samples } = readWav16(wavPath);
  const config: VadConfig = { ...DEFAULT_VAD_CONFIG, ...overrides };
  const frames = chunkIntoFrames(samples, sampleRate, config.frameDurationMs);
  const channel = createVadChannel("mic", config);
  const index: SegmentIndexEntry[] = [];
  mkdirSync(outDir, { recursive: true });

  const write = (segment: { startTimeMs: number; endTimeMs: number; endReason: string }): void => {
    const from = Math.floor((segment.startTimeMs / 1000) * sampleRate);
    const to = Math.min(samples.length, Math.ceil((segment.endTimeMs / 1000) * sampleRate));
    const file = `${String(index.length).padStart(3, "0")}.wav`;
    writeFileSync(
      join(outDir, file),
      encodeWav16(floatTo16BitPcm(samples.subarray(from, to)), sampleRate),
    );
    index.push({
      file,
      startMs: Math.round(segment.startTimeMs),
      endMs: Math.round(segment.endTimeMs),
      durationMs: Math.round(segment.endTimeMs - segment.startTimeMs),
      endReason: segment.endReason,
    });
  };

  for (const frame of frames) {
    const completed = channel.pushFrame(frame);
    if (completed) write(completed);
  }
  const tail = channel.flush(channel.lastFrameIndex());
  if (tail) write(tail);

  writeFileSync(
    join(outDir, "index.json"),
    `${JSON.stringify({ source: wavPath, sampleRate, config, segments: index }, null, 2)}\n`,
  );
  return index;
}

if (import.meta.main) {
  const [wavPath, outDir] = process.argv.slice(2);
  if (!wavPath || !outDir) {
    console.error("usage: bun spikes/streaming-stt/segment.ts <fixture.wav> <out-dir>");
    process.exit(2);
  }
  const number = (flag: string): number | undefined => {
    const at = process.argv.indexOf(flag);
    return at === -1 ? undefined : Number(process.argv[at + 1]);
  };
  const silenceMs = number("--silence-ms");
  const preRollMs = number("--pre-roll-ms");
  const maxSeconds = number("--max-seconds");
  const index = segmentFixture(wavPath, outDir, {
    ...(silenceMs === undefined
      ? {}
      : { silenceFramesToEndSegment: Math.round(silenceMs / DEFAULT_VAD_CONFIG.frameDurationMs) }),
    ...(preRollMs === undefined ? {} : { preRollMs }),
    ...(maxSeconds === undefined ? {} : { maxSegmentSeconds: maxSeconds }),
  });
  const speech = index.reduce((total, s) => total + s.durationMs, 0);
  console.log(
    JSON.stringify({
      segments: index.length,
      speechMs: speech,
      byEndReason: index.reduce<Record<string, number>>((counts, s) => {
        counts[s.endReason] = (counts[s.endReason] ?? 0) + 1;
        return counts;
      }, {}),
    }),
  );
}
