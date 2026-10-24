/**
 * The replay's audio exports: one mixed WAV "as you heard it", or the part's
 * `.mka` exactly as recorded (both tracks, same length). The UI hands the
 * bytes to `window.api.callAudio.saveExport`.
 */

import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import type { CallAudioManifest, ReplayAudioSource } from "@shared/types/call-audio";
import type { DecodedBlock, OpenReplayDecoder } from "./decoder";

const defaultOpenDecoder: OpenReplayDecoder = async (source) => {
  const { openMediabunnyDecoder } = await import("./mediabunny-decoder");
  return openMediabunnyDecoder(source);
};

export interface RenderMixedWavOptions {
  /** Output rate; defaults to the manifest's capture rate (16 kHz), which is all the voice carries. */
  sampleRate?: number;
  /** Defaults to the mediabunny decoder. */
  openDecoder?: OpenReplayDecoder;
}

/**
 * Adds `block` into `out` (16-bit PCM at `outRate`, sample 0 = `sessionMs` 0),
 * resampling linearly and clipping the sum to the 16-bit range.
 */
export function mixBlockInto(out: Int16Array, outRate: number, block: DecodedBlock): void {
  const { samples, sampleRate } = block;
  if (samples.length === 0) return;
  const startS = block.startMs / 1000;
  const endS = startS + samples.length / sampleRate;
  const first = Math.max(0, Math.ceil(startS * outRate));
  const last = Math.min(out.length, Math.ceil(endS * outRate));
  for (let j = first; j < last; j += 1) {
    const pos = (j / outRate - startS) * sampleRate;
    const i0 = Math.floor(pos);
    const a = samples[i0] ?? 0;
    const b = samples[i0 + 1] ?? a;
    const value = a + (b - a) * (pos - i0);
    const sum = (out[j] ?? 0) + Math.round(value * 32767);
    out[j] = sum > 32767 ? 32767 : sum < -32768 ? -32768 : sum;
  }
}

/**
 * Decodes every track of the part and sums them into one mono 16-bit WAV.
 * Holds the whole output in memory (about 115 MB per hour at 16 kHz, briefly
 * twice that while the WAV is assembled).
 */
export async function renderMixedWav(
  source: ReplayAudioSource,
  manifest: CallAudioManifest,
  partIndex: number,
  options: RenderMixedWavOptions = {},
): Promise<Uint8Array> {
  const part = manifest.parts.find((p) => p.index === partIndex) ?? manifest.parts[partIndex];
  if (!part) throw new Error(`The call has no audio part ${partIndex + 1}.`);
  const outRate = options.sampleRate ?? manifest.sampleRate;
  const decoder = await (options.openDecoder ?? defaultOpenDecoder)(source);
  try {
    const durationMs = part.durationMs ?? decoder.durationMs;
    const out = new Int16Array(Math.ceil((durationMs / 1000) * outRate));
    for (const track of decoder.tracks) {
      for await (const block of track.blocks(0)) mixBlockInto(out, outRate, block);
    }
    return encodeWav16(new Uint8Array(out.buffer, out.byteOffset, out.byteLength), outRate);
  } finally {
    decoder.dispose();
  }
}

/** Range-read chunk for the copy; bounded so one IPC message stays small. */
const COPY_CHUNK_BYTES = 4 * 1024 * 1024;

/** The part's `.mka` bytes as recorded: both tracks in one Matroska file. */
export async function copyTracksFile(source: ReplayAudioSource): Promise<Uint8Array> {
  const size = await source.size();
  const out = new Uint8Array(size);
  let offset = 0;
  while (offset < size) {
    const chunk = await source.read(offset, Math.min(COPY_CHUNK_BYTES, size - offset));
    if (chunk.byteLength === 0) break;
    out.set(chunk.subarray(0, size - offset), offset);
    offset += Math.min(chunk.byteLength, size - offset);
  }
  return offset === size ? out : out.slice(0, offset);
}
