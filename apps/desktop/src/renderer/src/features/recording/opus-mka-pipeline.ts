import {
  EncodedAudioPacketSource,
  EncodedPacket,
  MkvOutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
} from "mediabunny";
import { CALL_AUDIO_FRAME_MS, type CallAudioBitrate } from "@shared/types";
import { buildOpusHead, createUpsampler } from "./recorder-timeline";

/**
 * Encoding and muxing for the call recorder: one WebCodecs `AudioEncoder`
 * (Opus, mono) per track, both feeding one mediabunny Matroska `Output`
 * whose bytes stream out through `write(position, bytes)` — to main, which
 * owns the file. The recorder decides *what* to encode (`recorder-timeline.ts`);
 * this module only turns samples into `audio.mka`.
 *
 * `appendOnly`: the muxer never seeks back to patch a header, so a crash
 * leaves every finished cluster (about one second each) readable. The price
 * is that the file has no duration field and no SeekHead; the Cues are still
 * written at the end on a clean finish.
 *
 * Not testable under jsdom (no `AudioEncoder`): verified only by type checks
 * and by the recorder tests against a fake pipeline.
 */

export interface RecorderPipeline {
  /** The rate the encoder takes: what the manifest records as `sampleRate`. */
  readonly sampleRate: number;
  /** Timeline-rate (16 kHz) samples for one track. Copied; the caller may reuse the buffer. */
  encode(trackIndex: number, samples: Float32Array): void;
  /** `count` timeline-rate samples of silence. */
  encodeSilence(trackIndex: number, count: number): void;
  /** Timeline-rate samples handed to the encoder that are not in the file yet: the backpressure signal. */
  pendingSamples(trackIndex: number): number;
  /** The first failure, once one happened; nothing more is encoded after it. */
  error(): unknown;
  /** Flushes the encoders, finalizes the file and waits for its last bytes to be written. */
  finish(): Promise<void>;
  /** Stops without finalizing. */
  abort(): Promise<void>;
}

export interface OpusEncoderChoice {
  sampleRate: number;
  config: AudioEncoderConfig;
}

type IsConfigSupported = (config: AudioEncoderConfig) => Promise<AudioEncoderSupport>;

/**
 * The first Opus configuration this runtime accepts: 16 kHz (what capture
 * produces) before 48 kHz, with the voice tuning before without it. `null`
 * when there is no WebCodecs encoder or no Opus at all.
 */
export async function chooseOpusEncoder(
  bitrate: CallAudioBitrate,
  isConfigSupported: IsConfigSupported | null = typeof AudioEncoder === "undefined"
    ? null
    : (config) => AudioEncoder.isConfigSupported(config),
): Promise<OpusEncoderChoice | null> {
  if (!isConfigSupported) return null;
  for (const sampleRate of [16_000, 48_000]) {
    const base: AudioEncoderConfig = { codec: "opus", sampleRate, numberOfChannels: 1, bitrate };
    const candidates: AudioEncoderConfig[] = [
      // `application` is in the WebCodecs Opus registry but not yet in TypeScript's DOM types.
      {
        ...base,
        opus: {
          application: "voip",
          frameDuration: CALL_AUDIO_FRAME_MS * 1000,
        } as OpusEncoderConfig,
      },
      base,
    ];
    for (const config of candidates) {
      try {
        const support = await isConfigSupported(config);
        if (support.supported) return { sampleRate, config: support.config ?? config };
      } catch {
        // A config the runtime cannot even parse is simply not supported.
      }
    }
  }
  return null;
}

/** libopus' usual encoder delay at 48 kHz; used only when the encoder gives no header of its own. */
const DEFAULT_OPUS_PRE_SKIP = 312;

export async function createOpusMkaPipeline(options: {
  trackCount: number;
  timelineSampleRate: number;
  encoder: OpusEncoderChoice;
  write: (position: number, bytes: Uint8Array) => Promise<void>;
}): Promise<RecorderPipeline> {
  const { timelineSampleRate, encoder: choice } = options;
  const factor = choice.sampleRate / timelineSampleRate;
  if (!Number.isInteger(factor) || factor < 1) {
    throw new Error(
      `opus pipeline: cannot resample ${timelineSampleRate} Hz to ${choice.sampleRate} Hz`,
    );
  }
  let failure: unknown = null;
  const fail = (error: unknown): void => {
    failure ??= error;
  };

  const output = new Output({
    format: new MkvOutputFormat({ appendOnly: true }),
    target: new StreamTarget(
      new WritableStream<StreamTargetChunk>({
        write: (chunk) => options.write(chunk.position, chunk.data),
      }),
    ),
  });

  const tracks = Array.from({ length: options.trackCount }, () => {
    const source = new EncodedAudioPacketSource("opus");
    output.addAudioTrack(source);
    return {
      source,
      encoder: null as AudioEncoder | null,
      upsample: factor > 1 ? createUpsampler(factor) : (s: Float32Array) => s.slice(),
      encodedFrames: 0,
      pending: 0,
      sentMeta: false,
      chain: Promise.resolve(),
    };
  });
  await output.start();

  tracks.forEach((track) => {
    const encoder = new AudioEncoder({
      output: (chunk, metadata) => {
        const packet = EncodedPacket.fromEncodedChunk(chunk);
        let meta = metadata;
        if (!track.sentMeta) {
          track.sentMeta = true;
          const decoderConfig = metadata?.decoderConfig ?? {
            codec: "opus",
            sampleRate: choice.sampleRate,
            numberOfChannels: 1,
          };
          meta = {
            ...metadata,
            decoderConfig: {
              ...decoderConfig,
              description:
                decoderConfig.description ??
                buildOpusHead({
                  channels: 1,
                  inputSampleRate: choice.sampleRate,
                  preSkip: DEFAULT_OPUS_PRE_SKIP,
                }),
            },
          };
        }
        const drained = Math.round(
          ((chunk.duration ?? CALL_AUDIO_FRAME_MS * 1000) * timelineSampleRate) / 1_000_000,
        );
        track.chain = track.chain
          .then(() => track.source.add(packet, meta))
          .then(() => {
            track.pending = Math.max(0, track.pending - drained);
          })
          .catch(fail);
      },
      error: fail,
    });
    encoder.configure(choice.config);
    track.encoder = encoder;
  });

  const encode = (trackIndex: number, samples: Float32Array): void => {
    const track = tracks[trackIndex];
    if (!track?.encoder || failure !== null || samples.length === 0) return;
    try {
      const data = track.upsample(samples) as Float32Array<ArrayBuffer>;
      const audioData = new AudioData({
        format: "f32",
        sampleRate: choice.sampleRate,
        numberOfFrames: data.length,
        numberOfChannels: 1,
        timestamp: Math.round((track.encodedFrames / choice.sampleRate) * 1_000_000),
        data,
      });
      track.encoder.encode(audioData);
      audioData.close();
      track.encodedFrames += data.length;
      track.pending += samples.length;
    } catch (error) {
      fail(error);
    }
  };

  const silence = new Float32Array(timelineSampleRate);

  return {
    sampleRate: choice.sampleRate,
    encode,
    encodeSilence: (trackIndex, count) => {
      for (let left = count; left > 0; left -= silence.length) {
        encode(trackIndex, silence.subarray(0, Math.min(left, silence.length)));
      }
    },
    pendingSamples: (trackIndex) => tracks[trackIndex]?.pending ?? 0,
    error: () => failure,
    finish: async () => {
      for (const track of tracks) {
        if (track.encoder && track.encoder.state === "configured") {
          await track.encoder.flush().catch(fail);
        }
        await track.chain;
        track.encoder?.close();
        track.source.close();
      }
      if (failure !== null) {
        await output.cancel().catch(() => {});
        throw failure instanceof Error ? failure : new Error(String(failure));
      }
      await output.finalize();
    },
    abort: async () => {
      for (const track of tracks) {
        if (track.encoder && track.encoder.state !== "closed") track.encoder.close();
      }
      await output.cancel().catch(() => {});
    },
  };
}
