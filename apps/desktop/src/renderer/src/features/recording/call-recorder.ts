import {
  audioModeWantsChannel,
  DEFAULT_CALL_AUDIO_BITRATE,
  SEGMENT_SAMPLE_RATE,
  type AudioMode,
  type CallAudioBitrate,
  type CallAudioGap,
  type CallAudioTrackInfo,
  type CaptureChannel,
  type DesktopApi,
} from "@shared/types";
import type { CaptureFrameListener } from "@renderer/features/capture/capture-engine";
import { log, logError } from "@renderer/lib/log";
import {
  chooseOpusEncoder,
  createOpusMkaPipeline,
  type OpusEncoderChoice,
  type RecorderPipeline,
} from "./opus-mka-pipeline";
import {
  TRACK_LAG_PAD_MS,
  TrackTimeline,
  finalizeGaps,
  interleavePeaks,
  samplesToMs,
} from "./recorder-timeline";

/**
 * Records one session's call audio (plan WP1 "Recorder"): taps the capture
 * engine's frames, places them on the session timeline (`recorder-timeline.ts`),
 * encodes them (`opus-mka-pipeline.ts`) and streams `audio.mka` and
 * `peaks.bin` to main, which owns the files.
 *
 * It never slows the transcript: a frame is placed and handed to the encoder
 * synchronously, a backlog drops audio (a `dropout` gap) instead of waiting,
 * and every failure ends in a log line and a recorder that stops listening.
 */

export type CallRecorderState =
  | "idle"
  | "starting"
  | "recording"
  | "paused"
  | "stopping"
  | "stopped"
  | "failed";

export interface CallRecorderOptions {
  sessionId: string;
  /** The part's start (epoch ms): `sessionMs = 0` inside it. The session's `startedAt` for its first part. */
  startedAt: number;
  /** The call's part being recorded (ADR-0083); main writes `part-<n+1>/`. Absent = the next free part. */
  partIndex?: number;
  audioMode: AudioMode;
  bitrate?: CallAudioBitrate;
}

export interface CallRecorderDeps {
  api: Pick<DesktopApi["callAudio"], "beginPart" | "write" | "endPart">;
  onFrame: (listener: CaptureFrameListener) => () => void;
  now: () => number;
  chooseEncoder: (bitrate: CallAudioBitrate) => Promise<OpusEncoderChoice | null>;
  createPipeline: typeof createOpusMkaPipeline;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
  /** How often lagging tracks are padded; peaks are flushed every second tick (~2 s). */
  tickMs: number;
}

export interface CallRecorder {
  readonly sessionId: string;
  getState(): CallRecorderState;
  subscribe(listener: () => void): () => void;
  /** Opens the part and starts listening; `false` when this runtime cannot record (nothing is written then). */
  start(): Promise<boolean>;
  /** Capture paused: the timeline keeps running, the span is a `paused` gap. */
  pause(): void;
  resume(): void;
  /** Pads, flushes, finalizes the file and ends the part. Never rejects. */
  stop(): Promise<void>;
}

/** Both tracks in contract order (`me` before `them`), only those this session captures. */
export function tracksFor(audioMode: AudioMode): CallAudioTrackInfo[] {
  const tracks: CallAudioTrackInfo[] = [];
  if (audioModeWantsChannel(audioMode, "mic"))
    tracks.push({ track: "me", source: "mic", device: null });
  if (audioModeWantsChannel(audioMode, "system")) {
    tracks.push({ track: "them", source: "system", device: null });
  }
  return tracks;
}

export function createCallRecorder(
  options: CallRecorderOptions,
  overrides: Partial<CallRecorderDeps> & Pick<CallRecorderDeps, "onFrame">,
): CallRecorder {
  const deps: CallRecorderDeps = {
    api: overrides.api ?? window.api.callAudio,
    now: Date.now,
    chooseEncoder: (bitrate) => chooseOpusEncoder(bitrate),
    createPipeline: createOpusMkaPipeline,
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
    tickMs: 1_000,
    ...overrides,
  };
  const { sessionId, startedAt } = options;
  const bitrate = options.bitrate ?? DEFAULT_CALL_AUDIO_BITRATE;
  const tracks = tracksFor(options.audioMode);
  const rate = SEGMENT_SAMPLE_RATE;

  let state: CallRecorderState = "idle";
  const listeners = new Set<() => void>();
  const setState = (next: CallRecorderState): void => {
    if (state === next) return;
    state = next;
    for (const listener of listeners) listener();
  };

  const pausedGaps: CallAudioGap[] = [];
  let pausedAtMs: number | null = null;
  const sessionNow = (): number => deps.now() - startedAt;
  const isPaused = (startMs: number, endMs: number): boolean =>
    pausedGaps.some((gap) => gap.startMs < endMs && gap.endMs > startMs) ||
    (pausedAtMs !== null && endMs > pausedAtMs);

  const timelines = tracks.map(
    (info) => new TrackTimeline({ track: info.track, sampleRate: rate, isPaused }),
  );
  const positionOf = (channel: CaptureChannel): number =>
    tracks.findIndex((info) => info.track === (channel === "mic" ? "me" : "them"));

  let pipeline: RecorderPipeline | null = null;
  let partIndex: number | null = null;
  let unsubscribe: (() => void) | null = null;
  let ticker: unknown = null;
  let ticks = 0;
  let peaksWritten = 0;
  let peakWrites: Promise<void> = Promise.resolve();
  let startPromise: Promise<boolean> | null = null;
  let stopPromise: Promise<void> | null = null;

  const fail = (fn: string, error: unknown): void => {
    if (state === "failed" || state === "stopped") return;
    logError(`call-recorder:${fn}`, error);
    unsubscribe?.();
    unsubscribe = null;
    setState("failed");
  };

  const flushPeaks = (): void => {
    if (partIndex === null) return;
    const rows = interleavePeaks(timelines);
    if (rows.byteLength === 0) return;
    const position = peaksWritten;
    peaksWritten += rows.byteLength;
    const write = { sessionId, partIndex, file: "peaks" as const, position };
    peakWrites = peakWrites
      .then(() => deps.api.write({ ...write, bytes: new Uint8Array(rows.buffer) }))
      .catch((error) => logError("call-recorder:peaks", error));
  };

  const padLagging = (targetSamples: number): void => {
    timelines.forEach((timeline, index) => {
      const silence = timeline.padToSamples(targetSamples);
      if (silence > 0) pipeline?.encodeSilence(index, silence);
    });
  };

  const onFrame: CaptureFrameListener = (channel, frame, frameEpochMs) => {
    if (state !== "recording" || !pipeline) return;
    const index = positionOf(channel);
    const timeline = timelines[index];
    if (!timeline) return;
    timeline.queuedSamples = pipeline.pendingSamples(index);
    const placed = timeline.place(frame, frameEpochMs - startedAt);
    if (placed.kind === "write") {
      if (placed.silenceBefore > 0) pipeline.encodeSilence(index, placed.silenceBefore);
      pipeline.encode(index, placed.samples);
    }
    if (pipeline.error() !== null) fail("encode", pipeline.error());
  };

  const tick = (): void => {
    if (state !== "recording" && state !== "paused") return;
    padLagging(Math.max(0, Math.round(((sessionNow() - TRACK_LAG_PAD_MS) * rate) / 1000)));
    ticks += 1;
    if (ticks % 2 === 0) flushPeaks();
    if (pipeline?.error() != null) fail("encode", pipeline.error());
  };

  const start = async (): Promise<boolean> => {
    if (tracks.length === 0) return false;
    setState("starting");
    try {
      const choice = await deps.chooseEncoder(bitrate);
      if (!choice) {
        log("warn", "callAudio.unsupported");
        setState("failed");
        return false;
      }
      // The muxer writes its header as soon as it starts; those bytes wait
      // here for the part main opens below.
      let resolvePart: (index: number) => void = () => {};
      const partReady = new Promise<number>((resolve) => {
        resolvePart = resolve;
      });
      const created = await deps.createPipeline({
        trackCount: tracks.length,
        timelineSampleRate: rate,
        encoder: choice,
        write: async (position, bytes) => {
          const index = await partReady;
          await deps.api.write({ sessionId, partIndex: index, file: "audio", position, bytes });
        },
      });
      try {
        const begun = await deps.api.beginPart({
          sessionId,
          startedAt,
          ...(options.partIndex !== undefined ? { partIndex: options.partIndex } : {}),
          sampleRate: created.sampleRate,
          bitrate,
          tracks,
        });
        partIndex = begun.partIndex;
        resolvePart(begun.partIndex);
      } catch (error) {
        await created.abort();
        throw error;
      }
      pipeline = created;
      unsubscribe = deps.onFrame(onFrame);
      ticker = deps.setInterval(tick, deps.tickMs);
      // A pause that landed while starting still counts from when it landed.
      setState(pausedAtMs === null ? "recording" : "paused");
      log("info", "callAudio.recording", { tracks: tracks.length, sampleRate: created.sampleRate });
      return true;
    } catch (error) {
      fail("start", error);
      return false;
    }
  };

  const stop = async (): Promise<void> => {
    if (startPromise) await startPromise;
    unsubscribe?.();
    unsubscribe = null;
    if (ticker !== null) deps.clearInterval(ticker);
    ticker = null;
    if (partIndex === null || !pipeline) {
      if (state !== "failed") setState("stopped");
      return;
    }
    const failed = state === "failed";
    if (!failed) setState("stopping");
    if (pausedAtMs !== null) {
      pausedGaps.push({ track: null, startMs: pausedAtMs, endMs: sessionNow(), reason: "paused" });
      pausedAtMs = null;
    }
    const lengthSamples = Math.max(...timelines.map((t) => t.writtenSamples));
    padLagging(lengthSamples);
    for (const timeline of timelines) timeline.finish();
    flushPeaks();
    try {
      await pipeline.finish();
    } catch (error) {
      logError("call-recorder:finish", error);
    }
    await peakWrites;
    const durationMs = samplesToMs(lengthSamples, rate);
    const gaps = finalizeGaps([...pausedGaps, ...timelines.flatMap((t) => t.gaps)], durationMs);
    try {
      await deps.api.endPart({ sessionId, partIndex, durationMs, gaps });
      log("info", "callAudio.stopped", { durationMs, gaps: gaps.length });
    } catch (error) {
      logError("call-recorder:endPart", error);
    }
    if (!failed) setState("stopped");
  };

  return {
    sessionId,
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: () => {
      startPromise ??= start();
      return startPromise;
    },
    pause: () => {
      if (pausedAtMs !== null) return;
      if (state !== "recording" && state !== "starting") return;
      pausedAtMs = sessionNow();
      if (state === "recording") setState("paused");
    },
    resume: () => {
      if (pausedAtMs === null) return;
      pausedGaps.push({ track: null, startMs: pausedAtMs, endMs: sessionNow(), reason: "paused" });
      pausedAtMs = null;
      if (state === "paused") setState("recording");
    },
    stop: () => {
      stopPromise ??= stop();
      return stopPromise;
    },
  };
}
