/**
 * Synthetic, programmatically-generated WAV audio fixtures for VAD testing
 * and benchmarking — never real speech, never anything read from
 * `cheating-daddy-cris/test/` (off-limits regardless, per
 * docs/adr/0002-clean-room-policy.md). Sine-tone bursts separated by
 * silence, with known onset/offset timestamps to assert against.
 *
 * Exported under this package's `./testing` subpath (the same convention
 * `packages/domain` uses for its own test-builder exports) so both this
 * package's own tests (`vad.test.ts`) and `bench/vad-bench.ts` share exactly
 * one fixture implementation.
 */

import { floatTo16BitPcm } from "../audio-math";
import { encodeWav16 } from "../wav";

export interface WavAudio {
  sampleRate: number;
  /** Mono samples in the Web-Audio float range `[-1, 1]`. */
  samples: Float32Array;
}

function readAsciiString(view: DataView, offset: number, length: number): string {
  let text = "";
  for (let i = 0; i < length; i += 1) {
    text += String.fromCharCode(view.getUint8(offset + i));
  }
  return text;
}

/** Encodes mono 16-bit PCM WAV — delegates to `wav.ts`, the package's single header writer. */
export function encodeWav(audio: WavAudio): Uint8Array {
  return encodeWav16(floatTo16BitPcm(audio.samples), audio.sampleRate);
}

/** Decodes mono 16-bit PCM WAV (a generic RIFF chunk scan — tolerates chunks other than the canonical 44-byte header {@link encodeWav} produces). */
export function decodeWav(bytes: Uint8Array): WavAudio {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (readAsciiString(view, 0, 4) !== "RIFF" || readAsciiString(view, 8, 4) !== "WAVE") {
    throw new Error("decodeWav: not a RIFF/WAVE file");
  }

  let offset = 12;
  let sampleRate = 0;
  let bitsPerSample = 16;
  let numChannels = 1;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= view.byteLength) {
    const chunkId = readAsciiString(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const chunkDataStart = offset + 8;

    if (chunkId === "fmt ") {
      numChannels = view.getUint16(chunkDataStart + 2, true);
      sampleRate = view.getUint32(chunkDataStart + 4, true);
      bitsPerSample = view.getUint16(chunkDataStart + 14, true);
    } else if (chunkId === "data") {
      dataOffset = chunkDataStart;
      dataSize = chunkSize;
    }

    offset = chunkDataStart + chunkSize + (chunkSize % 2); // RIFF chunks are word-aligned
  }

  if (dataOffset < 0) throw new Error("decodeWav: no data chunk found");
  if (numChannels !== 1)
    throw new Error("decodeWav: only mono WAV is supported by this fixture decoder");
  if (bitsPerSample !== 16)
    throw new Error("decodeWav: only 16-bit PCM is supported by this fixture decoder");

  const sampleCount = dataSize / 2;
  const samples = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    samples[i] = view.getInt16(dataOffset + i * 2, true) / 32768;
  }

  return { sampleRate, samples };
}

/** A single deterministic sine burst placed into an otherwise-silent (or noise-floor) fixture. */
export interface ToneBurst {
  startMs: number;
  durationMs: number;
  /** Peak amplitude in `[0, 1]` — RMS during the burst is `amplitude / sqrt(2)` for a pure tone. */
  amplitude: number;
  frequencyHz: number;
}

export interface SyntheticFixture {
  audio: WavAudio;
  wav: Uint8Array;
  totalDurationMs: number;
  /** Ground truth to assert against — never inferred from the audio itself. */
  bursts: readonly ToneBurst[];
}

/** A tiny seeded PRNG (mulberry32) — deterministic so fixtures with a noise floor are reproducible across runs. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GenerateBurstFixtureOptions {
  sampleRate?: number;
  totalDurationMs: number;
  bursts: readonly ToneBurst[];
  /** Peak amplitude of a uniform noise floor added under everything (silence and bursts alike). 0 = true digital silence between bursts. */
  noiseAmplitude?: number;
  seed?: number;
}

/**
 * Generates a synthetic fixture: sine-tone bursts at known offsets, over an
 * optional low-amplitude noise floor, encoded as a real WAV file. Used both
 * by `vad.test.ts` (mechanical correctness against known onset/offset
 * timestamps) and `bench/vad-bench.ts` (segmentation timing measurement).
 */
export function generateBurstFixture(options: GenerateBurstFixtureOptions): SyntheticFixture {
  const sampleRate = options.sampleRate ?? 16000;
  const totalSamples = Math.round((options.totalDurationMs / 1000) * sampleRate);
  const samples = new Float32Array(totalSamples);
  const noiseAmplitude = options.noiseAmplitude ?? 0;

  if (noiseAmplitude > 0) {
    const random = mulberry32(options.seed ?? 1);
    for (let i = 0; i < totalSamples; i += 1) {
      samples[i] = (random() * 2 - 1) * noiseAmplitude;
    }
  }

  for (const burst of options.bursts) {
    const startSample = Math.max(0, Math.round((burst.startMs / 1000) * sampleRate));
    const endSample = Math.min(
      totalSamples,
      Math.round(((burst.startMs + burst.durationMs) / 1000) * sampleRate),
    );
    for (let i = startSample; i < endSample; i += 1) {
      const tSeconds = i / sampleRate;
      samples[i] =
        (samples[i] ?? 0) + burst.amplitude * Math.sin(2 * Math.PI * burst.frequencyHz * tSeconds);
    }
  }

  const audio: WavAudio = { sampleRate, samples };
  return {
    audio,
    wav: encodeWav(audio),
    totalDurationMs: options.totalDurationMs,
    bursts: options.bursts,
  };
}
