/**
 * The replay's audio exports: one mixed WAV "as you heard it", or each voice
 * as its own Ogg Opus file (both run from `sessionMs` 0, so they are the same
 * length). The UI hands the bytes to `window.api.callAudio.saveExport`.
 */

import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import {
  callAudioTrackPosition,
  CALL_AUDIO_TRACKS,
  type CallAudioManifest,
  type CallAudioTrack,
  type ReplayAudioSource,
} from "@shared/types/call-audio";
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

/**
 * The part's `.mka` bytes as recorded: both tracks in one Matroska file. No
 * longer offered in the Export menu (most players play only the first track
 * of a Matroska file); kept for a raw backup path and its tests.
 */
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

/** Demuxer byte cache for the per-voice export; reads are local IPC. */
const EXPORT_CACHE_BYTES = 4 * 1024 * 1024;

/**
 * Each recorded voice of the part as its own Ogg Opus file, in `me`, `them`
 * order. The Opus packets are copied out of the `.mka` as they are (no
 * decode, no re-encode), so the files are exactly what was recorded, and
 * fast to produce. Needs no WebCodecs: demuxing and muxing are plain
 * JavaScript in mediabunny. Holds each output in memory (about 15 MB per
 * hour per voice at 32 kbps).
 */
export async function exportTrackFiles(
  source: ReplayAudioSource,
  manifest: CallAudioManifest,
  partIndex: number,
): Promise<{ track: CallAudioTrack; bytes: Uint8Array }[]> {
  const part = manifest.parts.find((p) => p.index === partIndex) ?? manifest.parts[partIndex];
  if (!part) throw new Error(`The call has no audio part ${partIndex + 1}.`);
  const {
    BufferTarget,
    CustomSource,
    EncodedAudioPacketSource,
    EncodedPacketSink,
    Input,
    MATROSKA,
    OggOutputFormat,
    Output,
    WEBM,
  } = await import("mediabunny");
  const input = new Input({
    formats: [MATROSKA, WEBM],
    source: new CustomSource({
      getSize: () => source.size(),
      // mediabunny passes an exclusive end.
      read: (start, end) => source.read(start, end - start),
      maxCacheSize: EXPORT_CACHE_BYTES,
      prefetchProfile: "fileSystem",
    }),
  });
  try {
    const audioTracks = await input.getAudioTracks();
    const files: { track: CallAudioTrack; bytes: Uint8Array }[] = [];
    for (const track of CALL_AUDIO_TRACKS) {
      const position = callAudioTrackPosition(part, track);
      if (position < 0) continue;
      const inputTrack = audioTracks[position];
      if (!inputTrack) throw new Error(`The audio file has no track for ${track}.`);
      const codec = await inputTrack.getCodec();
      if (codec !== "opus")
        throw new Error(`The ${track} track is not Opus (${codec ?? "unknown"}).`);
      const decoderConfig = await inputTrack.getDecoderConfig();
      const target = new BufferTarget();
      const output = new Output({ format: new OggOutputFormat(), target });
      const packets = new EncodedAudioPacketSource("opus");
      output.addAudioTrack(packets);
      await output.start();
      let first = true;
      for await (const packet of new EncodedPacketSink(inputTrack).packets()) {
        await packets.add(packet, first && decoderConfig ? { decoderConfig } : undefined);
        first = false;
      }
      if (first) {
        await output.cancel();
        throw new Error(`The ${track} track has no audio.`);
      }
      await output.finalize();
      if (!target.buffer) throw new Error(`The ${track} file was not written.`);
      files.push({ track, bytes: new Uint8Array(target.buffer) });
    }
    if (files.length === 0) throw new Error("The call recorded no voice to export.");
    return files;
  } finally {
    input.dispose();
  }
}
