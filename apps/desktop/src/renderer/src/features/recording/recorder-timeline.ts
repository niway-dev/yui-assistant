import {
  CALL_AUDIO_GAP_FILL_THRESHOLD_MS,
  CALL_AUDIO_MAX_QUEUE_MS,
  PEAKS_PER_SECOND,
  type CallAudioGap,
  type CallAudioTrack,
} from "@shared/types";

/**
 * The call recorder's timeline arithmetic, kept pure so it is tested without
 * an encoder (plan WP1 "recorder timeline math").
 *
 * Each track keeps its own sample count from `sessionMs = 0`. A frame lands
 * where its stamp says (`sessionMs = frameEpochMs − startedAt`, the clock
 * speech onsets use), never where the previous one ended: a hole is filled
 * with silence, an overlap is cut, so a transcript line's time is the audio's
 * time for the whole call.
 */

/** A silence the recorder inserted shorter than this is not worth a gap entry (start-up latency, a hiccup). */
export const GAP_REPORT_MIN_MS = 1_000;
/**
 * How far behind the wall clock a track may fall before the recorder pads it
 * with silence on its own (a channel that never delivers, a pause). Generous
 * on purpose: a real frame arriving later than this would be cut as overlap.
 */
export const TRACK_LAG_PAD_MS = 3_000;

export function msToSamples(ms: number, sampleRate: number): number {
  return Math.round((ms * sampleRate) / 1000);
}

export function samplesToMs(samples: number, sampleRate: number): number {
  return Math.round((samples * 1000) / sampleRate);
}

export type Placement =
  | {
      kind: "write";
      /** Silence to encode before `samples`. */
      silenceBefore: number;
      /** What to encode: the frame, or its tail when its head overlapped. A view; copy to keep. */
      samples: Float32Array;
    }
  | { kind: "drop"; reason: "overlap" | "backpressure" };

export interface TrackTimelineOptions {
  track: CallAudioTrack;
  sampleRate: number;
  /** Whether `[startMs, endMs]` overlaps a pause: silence there is the pause's, not a dropout. */
  isPaused: (startMs: number, endMs: number) => boolean;
  maxQueueMs?: number;
  gapFillThresholdMs?: number;
}

export class TrackTimeline {
  readonly track: CallAudioTrack;
  /** Samples placed on this track's timeline so far (frames and silence). */
  writtenSamples = 0;
  /** Samples handed to the encoder and not yet in the file; the recorder keeps it current. */
  queuedSamples = 0;
  /** Dropouts and not-captured spans of this track, in `sessionMs`. */
  readonly gaps: CallAudioGap[] = [];

  private readonly sampleRate: number;
  private readonly isPaused: TrackTimelineOptions["isPaused"];
  private readonly maxQueueSamples: number;
  private readonly fillThresholdSamples: number;
  private readonly peakWindow: number;
  private hadRealFrame = false;
  /** The silence currently being inserted: where it began, and whether frames were dropped in it. */
  private silenceRun: { startSample: number; dropped: boolean } | null = null;
  private peakMax = 0;
  private peakFill = 0;
  private peaks: number[] = [];

  constructor(options: TrackTimelineOptions) {
    this.track = options.track;
    this.sampleRate = options.sampleRate;
    this.isPaused = options.isPaused;
    this.maxQueueSamples = msToSamples(
      options.maxQueueMs ?? CALL_AUDIO_MAX_QUEUE_MS,
      this.sampleRate,
    );
    this.fillThresholdSamples = msToSamples(
      options.gapFillThresholdMs ?? CALL_AUDIO_GAP_FILL_THRESHOLD_MS,
      this.sampleRate,
    );
    this.peakWindow = Math.round(this.sampleRate / PEAKS_PER_SECOND);
  }

  get writtenMs(): number {
    return samplesToMs(this.writtenSamples, this.sampleRate);
  }

  /** Where one captured frame goes, and what to encode for it. */
  place(frame: Float32Array, sessionMs: number): Placement {
    let start = msToSamples(sessionMs, this.sampleRate);
    let samples = frame;
    if (start < 0) {
      if (start + samples.length <= 0) return { kind: "drop", reason: "overlap" };
      samples = samples.subarray(-start);
      start = 0;
    }
    let delta = start - this.writtenSamples;
    if (delta < 0) {
      if (delta <= -samples.length) return { kind: "drop", reason: "overlap" };
      samples = samples.subarray(-delta);
      delta = 0;
    }
    if (this.queuedSamples > this.maxQueueSamples) {
      this.silenceRun ??= { startSample: this.writtenSamples, dropped: false };
      this.silenceRun.dropped = true;
      return { kind: "drop", reason: "backpressure" };
    }
    const silenceBefore = delta > this.fillThresholdSamples ? delta : 0;
    if (silenceBefore > 0) this.addSilence(silenceBefore);
    this.closeSilenceRun();
    this.addSamples(samples);
    this.hadRealFrame = true;
    return { kind: "write", silenceBefore, samples };
  }

  /** Pads with silence up to `sessionMs`; returns how many samples of silence to encode (0 when already there). */
  padTo(sessionMs: number): number {
    return this.padToSamples(msToSamples(sessionMs, this.sampleRate));
  }

  /** `padTo` on the sample grid: how the recorder brings every track to one exact length at the end. */
  padToSamples(target: number): number {
    const missing = target - this.writtenSamples;
    if (missing <= 0) return 0;
    this.addSilence(missing);
    return missing;
  }

  /** Closes what is open at the end of the recording: the last silence and the last, partial peak window. */
  finish(): void {
    this.closeSilenceRun();
    if (this.peakFill > 0) {
      this.peaks.push(peakByte(this.peakMax));
      this.peakMax = 0;
      this.peakFill = 0;
    }
  }

  pendingPeakCount(): number {
    return this.peaks.length;
  }

  takePeaks(count: number): number[] {
    return this.peaks.splice(0, count);
  }

  private addSamples(samples: Float32Array): void {
    for (let i = 0; i < samples.length; i += 1) {
      const magnitude = Math.abs(samples[i]!);
      if (magnitude > this.peakMax) this.peakMax = magnitude;
      this.peakFill += 1;
      if (this.peakFill === this.peakWindow) {
        this.peaks.push(peakByte(this.peakMax));
        this.peakMax = 0;
        this.peakFill = 0;
      }
    }
    this.writtenSamples += samples.length;
  }

  private addSilence(count: number): void {
    this.silenceRun ??= { startSample: this.writtenSamples, dropped: false };
    let left = count;
    const toWindowEnd = this.peakWindow - this.peakFill;
    if (left < toWindowEnd) {
      this.peakFill += left;
    } else {
      this.peaks.push(peakByte(this.peakMax));
      left -= toWindowEnd;
      const whole = Math.floor(left / this.peakWindow);
      for (let i = 0; i < whole; i += 1) this.peaks.push(0);
      this.peakMax = 0;
      this.peakFill = left - whole * this.peakWindow;
    }
    this.writtenSamples += count;
  }

  private closeSilenceRun(): void {
    const run = this.silenceRun;
    this.silenceRun = null;
    if (!run || run.startSample >= this.writtenSamples) return;
    const startMs = samplesToMs(run.startSample, this.sampleRate);
    const endMs = this.writtenMs;
    if (this.isPaused(startMs, endMs)) return;
    if (!run.dropped && endMs - startMs < GAP_REPORT_MIN_MS) return;
    this.gaps.push({
      track: this.track,
      startMs,
      endMs,
      reason: run.dropped ? "dropout" : this.hadRealFrame ? "dropout" : "not-captured",
    });
  }
}

/** 0..127: the loudest sample of a 20 ms window. */
function peakByte(max: number): number {
  return Math.min(127, Math.round(max * 127));
}

/**
 * The `peaks.bin` rows every track can fill now, interleaved by track
 * (`byte i * trackCount + trackIndex`), taken off the timelines.
 */
export function interleavePeaks(timelines: readonly TrackTimeline[]): Int8Array {
  if (timelines.length === 0) return new Int8Array(0);
  const rows = Math.min(...timelines.map((t) => t.pendingPeakCount()));
  const out = new Int8Array(rows * timelines.length);
  timelines.forEach((timeline, trackIndex) => {
    timeline.takePeaks(rows).forEach((peak, row) => {
      out[row * timelines.length + trackIndex] = peak;
    });
  });
  return out;
}

/** The manifest's gaps: clipped to what was recorded, ordered by start. */
export function finalizeGaps(gaps: readonly CallAudioGap[], durationMs: number): CallAudioGap[] {
  return gaps
    .filter((gap) => gap.startMs < durationMs && gap.endMs > gap.startMs)
    .map((gap) => ({ ...gap, endMs: Math.min(gap.endMs, durationMs) }))
    .sort((a, b) => a.startMs - b.startMs);
}

/**
 * Integer-factor upsampling with linear interpolation, carrying the last
 * sample across calls. Used only when the encoder refuses 16 kHz input.
 */
export function createUpsampler(factor: number): (input: Float32Array) => Float32Array {
  let previous = 0;
  return (input) => {
    const out = new Float32Array(input.length * factor);
    for (let i = 0; i < input.length; i += 1) {
      const current = input[i]!;
      for (let k = 0; k < factor; k += 1) {
        out[i * factor + k] = previous + ((current - previous) * (k + 1)) / factor;
      }
      previous = current;
    }
    return out;
  };
}

/**
 * The Opus identification header (RFC 7845 §5.1) Matroska carries as the
 * track's CodecPrivate. Built only when the encoder's decoder config has no
 * `description`, so the file stays decodable either way.
 */
export function buildOpusHead(options: {
  channels: number;
  inputSampleRate: number;
  preSkip: number;
}): Uint8Array {
  const head = new Uint8Array(19);
  head.set(new TextEncoder().encode("OpusHead"), 0);
  const view = new DataView(head.buffer);
  view.setUint8(8, 1);
  view.setUint8(9, options.channels);
  view.setUint16(10, options.preSkip, true);
  view.setUint32(12, options.inputSampleRate, true);
  view.setInt16(16, 0, true);
  view.setUint8(18, 0);
  return head;
}
