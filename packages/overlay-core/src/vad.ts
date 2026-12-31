/**
 * Voice-activity segmentation, one independent state machine per channel.
 *
 * Per docs/adr/0002-clean-room-policy.md rule 4, every threshold below is a
 * **freshly derived starting point**, chosen from first principles (typical
 * RMS energy ranges, frame duration, standard pre-roll durations) and
 * validated only against this phase's own synthetic fixtures/benchmark
 * (`bench/vad-bench.ts`) — never the prior implementation's `VAD_MODES`
 * values or their expression. See the Phase 5 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-headline-finding-first-the-freshly-derived-vad-thresholds) for the
 * full reasoning behind each number, and its explicit note that real-speech
 * validation (an actual human voice with pauses/accented speech) is a gap
 * this phase does not close — only later, once Phase 7+ produces real
 * captured audio to re-benchmark against.
 *
 * Design: `vadStep` is a pure reducer (state in, frame in, state + at most
 * one completed segment out) — the testable core. `createVadChannel` is the
 * thin, stateful wrapper a caller actually uses, one instance per audio
 * channel, exactly mirroring this codebase's established pure-function/thin-
 * wrapper split (`content-protection-gate.ts` / `overlay-window.ts`,
 * `computeOverlayMove` / `moveBy`).
 */

import { computeRms } from "./audio-math";

export interface VadConfig {
  /** Duration of one analysis frame, in milliseconds. */
  frameDurationMs: number;
  /**
   * RMS (linear, `[0,1]`) a frame must reach to count as "voice" while idle.
   * Deliberately higher than {@link VadConfig.offsetRmsThreshold} — the gap
   * is a hysteresis band that stops threshold-boundary noise from chattering
   * the state machine on and off.
   */
  onsetRmsThreshold: number;
  /** RMS a frame must fall below, while in a speech segment, to count toward ending it. */
  offsetRmsThreshold: number;
  /** Consecutive voice frames required before onset is confirmed (rejects single-frame clicks/pops). */
  onsetConfirmFrames: number;
  /** Consecutive frames below {@link VadConfig.offsetRmsThreshold} that end a segment ("silence correctly ends a segment"). */
  silenceFramesToEndSegment: number;
  /** How much audio before a confirmed onset to keep, recovering the attack of the phrase. */
  preRollMs: number;
  /**
   * D22: close a segment after this many seconds of continuous speech even
   * with no pause, cutting at the quietest frame of the last second. Default
   * and cut-point rule carried from D22's documented prose (a permitted
   * input, not upstream source) — configurable per D22's own "it is meant to
   * be tuned" reasoning.
   */
  maxSegmentSeconds: number;
}

/**
 * Frame duration: 20 ms. A standard choice in speech VAD (10/20/30 ms are the
 * conventional options): short enough that voice onset (attack transients on
 * the order of 5-20 ms) isn't averaged away, long enough that a per-frame RMS
 * estimate isn't dominated by a single pitch period's noise. 20 ms gives 50
 * evaluations/second, well above what a state-machine transition needs to
 * feel responsive.
 *
 * Onset/offset RMS thresholds: reasoned in dBFS, not picked as round decimal
 * numbers. A quiet room recorded through a typical laptop/headset mic and
 * preamp commonly sits with a noise floor around -50 to -45 dBFS RMS;
 * conversational speech — including the quiet, hesitant, or poorly-mic'd
 * speech D5's own reasoning is about — commonly runs -40 to -18 dBFS RMS.
 * Onset is set at -35.9 dBFS (0.016 linear): comfortably above a -45 dBFS
 * noise floor (>9 dB headroom) while still catching quiet speech, favouring
 * sensitivity over rejection — a false accept costs a little wasted
 * transcription compute; a false reject silently drops words, which is
 * exactly the failure D5 documents. Offset sits ~5 dB lower, at -40.9 dBFS
 * (0.009 linear): a deliberate hysteresis gap below onset so a signal
 * hovering near the boundary doesn't flicker the state machine every frame.
 * Neither value is the prior implementation's VERY_AGGRESSIVE (0.02) or
 * NORMAL (0.01) threshold — both are named explicitly in
 * docs/adr/0002-clean-room-policy.md as off-limits to copy, "before" or
 * "after".
 *
 * Onset confirmation: 2 consecutive frames (40 ms) — a debounce against a
 * single transient click/pop registering as speech, independent of anything
 * in the prior VAD design (that design had no documented onset debounce at
 * all; this is new).
 *
 * Silence-to-end: 560 ms (28 frames at 20 ms). Conversational "thinking
 * pause" durations are commonly documented in the 200-750 ms range, with
 * pauses signalling genuine turn completion running longer still; 560 ms
 * sits above typical hesitation pauses (so D5's "pauses to think" case
 * survives without being cut) while remaining well short of a full turn-
 * taking pause. This is explicitly the number needing the most real-speech
 * validation of anything in this file — see https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-headline-finding-first-the-freshly-derived-vad-thresholds. Not the prior
 * implementation's 15 or 30 frame values.
 *
 * Pre-roll: 250 ms. Independently reasoned rather than reused from the
 * prior design's own "~300 ms" figure (docs/adr/0002-clean-room-policy.md's
 * "do not copy either the before or after numbers" instruction covers the
 * RMS/frame-count pair specifically, but the same discipline was applied
 * here too): common pre-roll/lookback buffers in push-to-talk and VAD UIs
 * run roughly 200-500 ms, trading completeness of the captured attack
 * against added latency on every segment. 250 ms sits at the responsive end
 * of that range.
 */
export const DEFAULT_VAD_CONFIG: VadConfig = {
  frameDurationMs: 20,
  onsetRmsThreshold: 0.016,
  offsetRmsThreshold: 0.009,
  onsetConfirmFrames: 2,
  silenceFramesToEndSegment: 28,
  preRollMs: 250,
  maxSegmentSeconds: 12,
};

export type VadSegmentEndReason = "silence" | "max-length" | "flush";

export interface VadSegment {
  /** Index (0-based, in frame units) of the segment's first frame, including pre-roll. */
  startFrameIndex: number;
  /** Index of the segment's last frame (inclusive). */
  endFrameIndex: number;
  startTimeMs: number;
  /** Exclusive end time — `(endFrameIndex + 1) * frameDurationMs`. */
  endTimeMs: number;
  endReason: VadSegmentEndReason;
  /** The captured frames, in order, including pre-roll — ready to hand to a (future) transcription engine. */
  frames: Float32Array[];
}

interface RingEntry {
  index: number;
  samples: Float32Array;
  rms: number;
}

export interface VadState {
  mode: "idle" | "speech";
  /** Most recent frames, oldest first, capped at the pre-roll capacity — used for pre-roll capture and onset confirmation. */
  ring: RingEntry[];
  consecutiveSilenceFrames: number;
  segment: { startIndex: number; frames: RingEntry[] } | null;
}

export function createInitialVadState(): VadState {
  return { mode: "idle", ring: [], consecutiveSilenceFrames: 0, segment: null };
}

export interface VadFrame {
  /** Monotonically increasing frame counter the caller maintains — frame 0, 1, 2, ... */
  index: number;
  samples: Float32Array;
}

export interface VadStepResult {
  state: VadState;
  completedSegment: VadSegment | null;
}

function preRollFrameCount(config: VadConfig): number {
  return Math.max(1, Math.round(config.preRollMs / config.frameDurationMs));
}

function buildSegment(
  entries: RingEntry[],
  endReason: VadSegmentEndReason,
  frameDurationMs: number,
): VadSegment {
  const first = entries[0];
  const last = entries[entries.length - 1];
  const startFrameIndex = first?.index ?? 0;
  const endFrameIndex = last?.index ?? startFrameIndex;
  return {
    startFrameIndex,
    endFrameIndex,
    startTimeMs: startFrameIndex * frameDurationMs,
    endTimeMs: (endFrameIndex + 1) * frameDurationMs,
    endReason,
    frames: entries.map((entry) => entry.samples),
  };
}

/** Pure reducer: one frame in, next state and at most one completed segment out. */
export function vadStep(
  state: VadState,
  frame: VadFrame,
  config: VadConfig = DEFAULT_VAD_CONFIG,
): VadStepResult {
  const rms = computeRms(frame.samples);
  const entry: RingEntry = { index: frame.index, samples: frame.samples, rms };
  const capacity = preRollFrameCount(config);
  const ring = [...state.ring, entry];
  while (ring.length > capacity) ring.shift();

  if (state.mode === "idle") {
    return handleIdleFrame(state, entry, ring, config);
  }
  return handleSpeechFrame(state, entry, ring, config);
}

function handleIdleFrame(
  _state: VadState,
  entry: RingEntry,
  ring: RingEntry[],
  config: VadConfig,
): VadStepResult {
  const isVoice = entry.rms >= config.onsetRmsThreshold;
  if (!isVoice) {
    return {
      state: { mode: "idle", ring, consecutiveSilenceFrames: 0, segment: null },
      completedSegment: null,
    };
  }

  const confirmWindow = ring.slice(-config.onsetConfirmFrames);
  const confirmed =
    confirmWindow.length === config.onsetConfirmFrames &&
    confirmWindow.every((e) => e.rms >= config.onsetRmsThreshold);

  if (!confirmed) {
    // Not yet sustained long enough — stay idle, waiting for more consecutive voice frames.
    return {
      state: { mode: "idle", ring, consecutiveSilenceFrames: 0, segment: null },
      completedSegment: null,
    };
  }

  // Onset confirmed. Segment content = everything in the pre-roll ring
  // (recovers the attack of the phrase) through this confirmed frame.
  const segmentFrames = [...ring];
  const startIndex = segmentFrames[0]!.index;
  return {
    state: {
      mode: "speech",
      ring,
      consecutiveSilenceFrames: 0,
      segment: { startIndex, frames: segmentFrames },
    },
    completedSegment: null,
  };
}

function framesInOneSecond(config: VadConfig): number {
  return Math.max(1, Math.round(1000 / config.frameDurationMs));
}

function handleSpeechFrame(
  state: VadState,
  entry: RingEntry,
  ring: RingEntry[],
  config: VadConfig,
): VadStepResult {
  const segment = state.segment!;
  const allFrames = [...segment.frames, entry];
  const isSilence = entry.rms < config.offsetRmsThreshold;
  const consecutiveSilenceFrames = isSilence ? state.consecutiveSilenceFrames + 1 : 0;

  if (consecutiveSilenceFrames >= config.silenceFramesToEndSegment) {
    // Silence correctly ends the segment. Trim the trailing silence run that
    // *detected* the end back out of the segment's content, so the emitted
    // segment reflects where speech actually stopped, not the hangover used
    // to confirm it.
    // Clamped: after a flush that emitted everything, the silence run carried
    // over can be longer than the (empty-at-the-time) open segment.
    const emitted = allFrames.slice(0, Math.max(0, allFrames.length - consecutiveSilenceFrames));
    const idle: VadState = { mode: "idle", ring, consecutiveSilenceFrames: 0, segment: null };
    // The trim can take *every* frame, and then there is no segment to emit —
    // only a state transition. It happens when a `max-length` cut has just left
    // an empty remainder (its quietest frame was the last one) and the frames
    // that follow are all silence: the open segment never accumulated any
    // content, so the whole of `allFrames` is the trailing silence run. Emitting
    // here would hand the caller a segment with no audio, stamped by
    // `buildSegment`'s `?? 0` fallbacks at frame 0 — the start of the session.
    // Downstream that is submitted, refused for empty PCM and counted as a
    // dropped segment, so the app reports "transcription is falling behind" for
    // audio that never existed. The silence still ends the segment; it just ends
    // it with nothing to say. (`vadFlush` already returns null on an empty emit.)
    if (emitted.length === 0) return { state: idle, completedSegment: null };
    return {
      state: idle,
      completedSegment: buildSegment(emitted, "silence", config.frameDurationMs),
    };
  }

  const durationMs = allFrames.length * config.frameDurationMs;
  if (durationMs >= config.maxSegmentSeconds * 1000) {
    // D22: force a cut at the quietest frame within the last second.
    //
    // The cut *can* land on a silent frame: reaching here only means the
    // consecutive-silence run is still short of `silenceFramesToEndSegment`,
    // not that this frame is voice. When the quietest frame is the last one,
    // the remainder below is empty and the next segment opens with no frames —
    // which is the case the silence branch above must not turn into an empty
    // emitted segment.
    const windowSize = framesInOneSecond(config);
    const windowStart = Math.max(0, allFrames.length - windowSize);
    let quietestIndex = windowStart;
    for (let i = windowStart; i < allFrames.length; i += 1) {
      if (allFrames[i]!.rms < allFrames[quietestIndex]!.rms) quietestIndex = i;
    }

    const emitted = allFrames.slice(0, quietestIndex + 1);
    const remainder = allFrames.slice(quietestIndex + 1);
    const completedSegment = buildSegment(emitted, "max-length", config.frameDurationMs);

    // The remainder continues as the next segment with no re-confirmation —
    // we are still confidently mid-speech, this is a length cut, not a real pause.
    const remainderTrailingSilence = countTrailingSilence(remainder, config.offsetRmsThreshold);
    const nextSegment =
      remainder.length > 0
        ? { startIndex: remainder[0]!.index, frames: remainder }
        : { startIndex: entry.index + 1, frames: [] };

    return {
      state: {
        mode: "speech",
        ring,
        consecutiveSilenceFrames: remainderTrailingSilence,
        segment: nextSegment,
      },
      completedSegment,
    };
  }

  return {
    state: {
      mode: "speech",
      ring,
      consecutiveSilenceFrames,
      segment: { ...segment, frames: allFrames },
    },
    completedSegment: null,
  };
}

/**
 * Pure flush: closes the open segment through `cutoffFrameIndexInclusive`
 * (spec §7's "explicit sample-position boundary", expressed in frames — a
 * frame is the VAD's unit; 20 ms at the shipped config). Frames after the
 * cutoff stay open as a new segment so audio after an Ask is never lost or
 * attributed to the wrong side of the boundary. Idle state, or a cutoff
 * before the segment started, flushes nothing.
 */
export function vadFlush(
  state: VadState,
  cutoffFrameIndexInclusive: number,
  config: VadConfig = DEFAULT_VAD_CONFIG,
): VadStepResult {
  if (state.mode !== "speech" || !state.segment) {
    return { state, completedSegment: null };
  }
  const frames = state.segment.frames;
  const emitted = frames.filter((entry) => entry.index <= cutoffFrameIndexInclusive);
  if (emitted.length === 0) {
    return { state, completedSegment: null };
  }
  const remainder = frames.filter((entry) => entry.index > cutoffFrameIndexInclusive);
  const completedSegment = buildSegment(emitted, "flush", config.frameDurationMs);
  if (remainder.length === 0) {
    // Not idle: an idle state keeps its pre-roll ring, so speech that carried
    // on re-confirmed onset two frames later and took frames this flush had
    // just emitted as its pre-roll — 240 ms transcribed twice (spec
    // 2026-10-13, P4). Instead the emitted frames leave the ring and the
    // channel stays in `speech` with an empty segment from `cutoff + 1`,
    // exactly the state a max-length cut leaves when its remainder is empty:
    // speech that continues is appended without re-confirmation, and silence
    // ends the segment with nothing to emit.
    return {
      state: {
        mode: "speech",
        ring: state.ring.filter((entry) => entry.index > cutoffFrameIndexInclusive),
        consecutiveSilenceFrames: state.consecutiveSilenceFrames,
        segment: { startIndex: cutoffFrameIndexInclusive + 1, frames: [] },
      },
      completedSegment,
    };
  }
  return {
    state: {
      mode: "speech",
      ring: state.ring,
      consecutiveSilenceFrames: countTrailingSilence(remainder, config.offsetRmsThreshold),
      segment: { startIndex: remainder[0]!.index, frames: remainder },
    },
    completedSegment,
  };
}

function countTrailingSilence(entries: RingEntry[], offsetRmsThreshold: number): number {
  let count = 0;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i]!.rms < offsetRmsThreshold) count += 1;
    else break;
  }
  return count;
}

/** The open segment as it stands: the audio a provisional caption is decoded from. */
export interface VadSnapshot {
  startFrameIndex: number;
  endFrameIndex: number;
  /** A copy of the frames' samples, trailing silence trimmed. */
  samples: Float32Array;
}

export interface VadChannel {
  readonly channel: string;
  /** Feeds one frame of audio; returns a completed, channel-labelled segment when one just closed. */
  pushFrame(samples: Float32Array): (VadSegment & { channel: string }) | null;
  /** Closes the open segment through this frame index (inclusive) — spec §7's Ask cutoff. `null` when nothing is open at or before it. */
  flush(cutoffFrameIndexInclusive: number): (VadSegment & { channel: string }) | null;
  /** Index of the most recently pushed frame, −1 before the first push — the renderer records this at Ask activation as the cutoff. */
  lastFrameIndex(): number;
  /**
   * Whether a segment is open right now — spec §7's "open audio", the single
   * honest source for the capture owner's `speakingChannels`.
   *
   * This is the state machine's own mode, not a re-derivation from the last
   * frame's RMS: a lone loud frame that has not yet met
   * {@link VadConfig.onsetConfirmFrames} is not speech, a `max-length` cut
   * that leaves a remainder is still speech, and a flush or cut that consumes
   * the whole segment is not — the segment stays open, but holds no audio
   * until a voiced frame arrives. Any caller tracking this itself would
   * disagree with the VAD in exactly those cases.
   */
  isSpeaking(): boolean;
  /**
   * A read-only copy of the open segment, `null` unless {@link isSpeaking}.
   * The segment itself is not touched: it still closes when and how it would
   * have.
   */
  snapshot(): VadSnapshot | null;
  reset(): void;
}

/** Thin stateful wrapper: one call per audio channel gives that channel fully independent VAD state. */
export function createVadChannel(
  channel: string,
  config: VadConfig = DEFAULT_VAD_CONFIG,
): VadChannel {
  let state = createInitialVadState();
  let nextIndex = 0;

  // An open segment holding only silence — what a flush or a max-length cut
  // leaves behind until speech resumes — is not speech in progress.
  const isSpeaking = (): boolean =>
    state.mode === "speech" &&
    state.segment !== null &&
    state.segment.frames.length > state.consecutiveSilenceFrames;

  return {
    channel,
    pushFrame(samples: Float32Array) {
      const { state: nextState, completedSegment } = vadStep(
        state,
        { index: nextIndex, samples },
        config,
      );
      state = nextState;
      nextIndex += 1;
      return completedSegment ? { ...completedSegment, channel } : null;
    },
    flush(cutoffFrameIndexInclusive: number) {
      const { state: nextState, completedSegment } = vadFlush(
        state,
        cutoffFrameIndexInclusive,
        config,
      );
      state = nextState;
      return completedSegment ? { ...completedSegment, channel } : null;
    },
    lastFrameIndex() {
      return nextIndex - 1;
    },
    isSpeaking,
    snapshot() {
      if (!isSpeaking()) return null;
      const open = state.segment!.frames;
      const frames = open.slice(0, open.length - state.consecutiveSilenceFrames);
      const samples = new Float32Array(
        frames.reduce((total, entry) => total + entry.samples.length, 0),
      );
      let offset = 0;
      for (const entry of frames) {
        samples.set(entry.samples, offset);
        offset += entry.samples.length;
      }
      return {
        startFrameIndex: frames[0]!.index,
        endFrameIndex: frames[frames.length - 1]!.index,
        samples,
      };
    },
    reset() {
      state = createInitialVadState();
      nextIndex = 0;
    },
  };
}

/**
 * Splits a continuous PCM waveform into fixed-duration frames for feeding
 * into {@link vadStep} / {@link VadChannel.pushFrame}. The final partial
 * frame (if the input length isn't an exact multiple of the frame size) is
 * zero-padded rather than dropped, so no audio at the tail is silently lost.
 */
export function chunkIntoFrames(
  samples: Float32Array,
  sampleRate: number,
  frameDurationMs: number,
): Float32Array[] {
  const frameSize = Math.max(1, Math.round((sampleRate * frameDurationMs) / 1000));
  const frames: Float32Array[] = [];
  for (let start = 0; start < samples.length; start += frameSize) {
    const end = Math.min(start + frameSize, samples.length);
    if (end - start === frameSize) {
      frames.push(samples.subarray(start, end));
    } else {
      const padded = new Float32Array(frameSize);
      padded.set(samples.subarray(start, end));
      frames.push(padded);
    }
  }
  return frames;
}
