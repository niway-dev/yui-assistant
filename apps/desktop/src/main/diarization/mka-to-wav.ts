/**
 * Stage B `.mka` track decoding to a temporary 16 kHz mono WAV (ADR-0096).
 *
 * `mediabunny` demuxes one Opus track from the call's Matroska file through a
 * `CustomSource` over `fs.promises.open`, and `opus-decoder` (libopus WASM)
 * decodes each packet. No FFmpeg and no renderer window: the whole decode runs
 * in the main process, mixes to mono, resamples to 16 kHz and writes the WAV
 * under `os.tmpdir()` for `sherpa-onnx-offline-speaker-diarization`.
 */
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CustomSource, EncodedPacketSink, Input, MATROSKA, type InputAudioTrack } from "mediabunny";
import { OpusDecoder } from "opus-decoder";
import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";

export const DIARIZATION_SAMPLE_RATE = 16_000;
const MAX_DEMUX_CACHE_BYTES = 4 * 1024 * 1024;
/** Packets decoded per `decodeFrames` call: about one second of 20 ms frames. */
const PACKET_BATCH_SIZE = 50;

function abortError(): Error {
  const error = new Error("mka decode aborted");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

/** Mix decoded channels to mono by averaging; a mono input is copied rather than aliased. */
export function mixToMono(channels: readonly Float32Array[], samples: number): Float32Array {
  if (channels.length === 0 || samples <= 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0]!.slice(0, samples);
  const mono = new Float32Array(samples);
  for (const channel of channels) {
    const limit = Math.min(samples, channel.length);
    for (let i = 0; i < limit; i += 1) mono[i] = mono[i]! + channel[i]!;
  }
  const scale = 1 / channels.length;
  for (let i = 0; i < samples; i += 1) mono[i] = mono[i]! * scale;
  return mono;
}

/**
 * Resample mono audio to 16 kHz. 48 kHz uses an exact 3:1 boxcar average,
 * 16 kHz passes through, and every other rate uses linear interpolation.
 */
export function resampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  if (inputRate === DIARIZATION_SAMPLE_RATE) return input.slice();
  if (input.length === 0) return new Float32Array(0);
  if (inputRate === 48_000) {
    const length = Math.floor(input.length / 3);
    const out = new Float32Array(length);
    for (let i = 0; i < length; i += 1) {
      const base = i * 3;
      out[i] = (input[base]! + input[base + 1]! + input[base + 2]!) / 3;
    }
    return out;
  }
  const ratio = inputRate / DIARIZATION_SAMPLE_RATE;
  const length = Math.max(1, Math.floor((input.length - 1) / ratio) + 1);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const position = i * ratio;
    const lower = Math.floor(position);
    const upper = Math.min(input.length - 1, lower + 1);
    const fraction = position - lower;
    out[i] = input[lower]! + (input[upper]! - input[lower]!) * fraction;
  }
  return out;
}

/** Convert float samples in [-1, 1] to interleaved 16-bit little-endian PCM bytes. */
export function float32ToPcm16(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]!));
    const value = Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
    view.setInt16(i * 2, value, true);
  }
  return out;
}

interface OpusDecoderInit {
  channels: number;
  preSkip: number;
  streamCount: number;
  coupledStreamCount: number;
  channelMappingTable: number[];
}

function descriptionBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

/** Reads the OpusHead fields the decoder needs from Matroska's CodecPrivate, with mono-safe defaults. */
async function decoderInitFor(track: InputAudioTrack): Promise<OpusDecoderInit> {
  const channels = await track.getNumberOfChannels().catch(() => 1);
  const fallback: OpusDecoderInit = {
    channels: channels === 2 ? 2 : 1,
    preSkip: 0,
    streamCount: 1,
    coupledStreamCount: channels === 2 ? 1 : 0,
    channelMappingTable: channels === 2 ? [0, 1] : [0],
  };
  const config = await track.getDecoderConfig().catch(() => null);
  const head = descriptionBytes(config?.description);
  if (!head || head.length < 19) return fallback;
  const magic = new TextDecoder().decode(head.subarray(0, 8));
  if (magic !== "OpusHead") return fallback;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const headChannels = head[9] ?? fallback.channels;
  const mappingFamily = head[18] ?? 0;
  if (mappingFamily === 0) {
    return {
      channels: headChannels === 2 ? 2 : 1,
      preSkip: view.getUint16(10, true),
      streamCount: 1,
      coupledStreamCount: headChannels === 2 ? 1 : 0,
      channelMappingTable: headChannels === 2 ? [0, 1] : [0],
    };
  }
  if (head.length < 21 + headChannels) return fallback;
  const streamCount = head[19] ?? 1;
  const coupledStreamCount = head[20] ?? 0;
  const channelMappingTable = Array.from(head.subarray(21, 21 + headChannels));
  return {
    channels: headChannels,
    preSkip: view.getUint16(10, true),
    streamCount,
    coupledStreamCount,
    channelMappingTable,
  };
}

/**
 * Demux and decode one track of `mkaPath` into 16 kHz mono 16-bit WAV bytes.
 * `trackIndex` is the 0-based audio track index (the `.mka` track matching
 * `manifest.parts[i].tracks[trackIndex].track`).
 */
export async function decodeMkaTrackToWav(
  mkaPath: string,
  trackIndex: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  throwIfAborted(signal);
  const handle = await open(mkaPath, "r");
  let input: Input | undefined;
  try {
    const info = await handle.stat();
    input = new Input({
      formats: [MATROSKA],
      source: new CustomSource({
        getSize: () => info.size,
        read: async (start, end) => {
          const buffer = new Uint8Array(Math.max(0, end - start));
          if (buffer.length === 0) return buffer;
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
          return bytesRead === buffer.length ? buffer : buffer.subarray(0, bytesRead);
        },
        maxCacheSize: MAX_DEMUX_CACHE_BYTES,
        prefetchProfile: "fileSystem",
      }),
    });
    const tracks = await input.getAudioTracks();
    const track = tracks[trackIndex];
    if (!track) throw new Error(`call audio has no track ${trackIndex} (${tracks.length} present)`);
    const codec = await track.getCodec();
    if (codec !== "opus")
      throw new Error(`call audio track ${trackIndex} is ${codec ?? "unknown"}, not opus`);

    const init = await decoderInitFor(track);
    const decoder = new OpusDecoder({
      forceStereo: init.channels === 2,
      preSkip: init.preSkip,
      channels: init.channels,
      streamCount: init.streamCount,
      coupledStreamCount: init.coupledStreamCount,
      channelMappingTable: init.channelMappingTable,
    });
    try {
      await decoder.ready;

      const sink = new EncodedPacketSink(track);
      const pcmChunks: Uint8Array[] = [];
      let totalPcmBytes = 0;
      let batch: Uint8Array[] = [];
      const flush = (): void => {
        if (batch.length === 0) return;
        const decoded = decoder.decodeFrames(batch);
        batch = [];
        const mono = mixToMono(decoded.channelData, decoded.samplesDecoded);
        const resampled = resampleTo16k(mono, decoded.sampleRate);
        const pcm = float32ToPcm16(resampled);
        pcmChunks.push(pcm);
        totalPcmBytes += pcm.byteLength;
      };

      for await (const packet of sink.packets()) {
        throwIfAborted(signal);
        batch.push(packet.data);
        if (batch.length >= PACKET_BATCH_SIZE) flush();
      }
      flush();
      throwIfAborted(signal);

      const pcm16 = new Uint8Array(totalPcmBytes);
      let offset = 0;
      for (const chunk of pcmChunks) {
        pcm16.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return encodeWav16(pcm16, DIARIZATION_SAMPLE_RATE);
    } finally {
      decoder.free();
    }
  } finally {
    input?.dispose();
    await handle.close().catch(() => {});
  }
}

/**
 * Decode `trackIndex` to a temporary WAV in `os.tmpdir()`, hand its path to
 * `run`, and always remove the temp directory afterwards.
 */
export async function withMkaTrackWav<T>(
  mkaPath: string,
  trackIndex: number,
  signal: AbortSignal | undefined,
  run: (wavPath: string) => Promise<T>,
): Promise<T> {
  const wav = await decodeMkaTrackToWav(mkaPath, trackIndex, signal);
  const directory = await mkdtemp(join(tmpdir(), "yui-diarization-"));
  const wavPath = join(directory, `track-${trackIndex}.wav`);
  try {
    await writeFile(wavPath, wav);
    return await run(wavPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
