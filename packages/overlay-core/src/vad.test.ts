import { describe, expect, it } from "vitest";
import {
  DEFAULT_VAD_CONFIG,
  chunkIntoFrames,
  createInitialVadState,
  createVadChannel,
  vadFlush,
  vadStep,
  type VadConfig,
  type VadSegment,
  type VadState,
} from "./vad";

type LabeledSegment = (VadSegment & { channel: string }) | null;

/** A constant-value ("DC") frame has RMS exactly equal to its magnitude — makes threshold tests exact, not approximate. */
function frame(index: number, rms: number, size = 8): { index: number; samples: Float32Array } {
  return { index, samples: new Float32Array(size).fill(rms) };
}

function feed(
  state: VadState,
  indices: number[],
  rms: number | ((i: number) => number),
  config: VadConfig = DEFAULT_VAD_CONFIG,
) {
  let s = state;
  let lastCompleted: ReturnType<typeof vadStep>["completedSegment"] = null;
  for (const i of indices) {
    const value = typeof rms === "function" ? rms(i) : rms;
    const result = vadStep(s, frame(i, value), config);
    s = result.state;
    if (result.completedSegment) lastCompleted = result.completedSegment;
  }
  return { state: s, lastCompleted };
}

const range = (start: number, endInclusive: number) =>
  Array.from({ length: endInclusive - start + 1 }, (_, i) => start + i);

describe("VAD threshold configuration", () => {
  it("onset/offset thresholds are distinct from the prior implementation's forbidden values (0.02, 0.01)", () => {
    expect(DEFAULT_VAD_CONFIG.onsetRmsThreshold).not.toBe(0.02);
    expect(DEFAULT_VAD_CONFIG.onsetRmsThreshold).not.toBe(0.01);
    expect(DEFAULT_VAD_CONFIG.offsetRmsThreshold).not.toBe(0.02);
    expect(DEFAULT_VAD_CONFIG.offsetRmsThreshold).not.toBe(0.01);
  });

  it("silence-to-end frame count is distinct from the prior implementation's forbidden values (15, 30)", () => {
    expect(DEFAULT_VAD_CONFIG.silenceFramesToEndSegment).not.toBe(15);
    expect(DEFAULT_VAD_CONFIG.silenceFramesToEndSegment).not.toBe(30);
  });

  it("offset threshold sits below onset threshold (a real hysteresis gap, not an accidental tie)", () => {
    expect(DEFAULT_VAD_CONFIG.offsetRmsThreshold).toBeLessThan(
      DEFAULT_VAD_CONFIG.onsetRmsThreshold,
    );
  });

  it("D22's default maxSegmentSeconds (12) is carried as a permitted input, not re-derived", () => {
    expect(DEFAULT_VAD_CONFIG.maxSegmentSeconds).toBe(12);
  });
});

describe("vadStep — idle / onset", () => {
  it("stays idle through sustained silence", () => {
    const { state } = feed(createInitialVadState(), range(0, 49), 0);
    expect(state.mode).toBe("idle");
    expect(state.segment).toBeNull();
  });

  it("does not confirm onset from a single-frame spike (onsetConfirmFrames=2)", () => {
    let state = createInitialVadState();
    state = feed(state, range(0, 4), 0).state; // warm-up silence
    state = vadStep(state, frame(5, 0.05), DEFAULT_VAD_CONFIG).state; // one loud frame
    expect(state.mode).toBe("idle"); // not yet confirmed
    state = feed(state, range(6, 10), 0).state; // back to silence
    expect(state.mode).toBe("idle");
    expect(state.segment).toBeNull();
  });

  it("confirms onset on 2 consecutive voice frames and captures pre-roll", () => {
    const capacity = Math.round(DEFAULT_VAD_CONFIG.preRollMs / DEFAULT_VAD_CONFIG.frameDurationMs);
    const preRollFrames = 6; // fewer than capacity — every pre-roll frame should be captured
    expect(preRollFrames).toBeLessThan(capacity);

    let state = feed(createInitialVadState(), range(0, preRollFrames - 1), 0).state;
    expect(state.mode).toBe("idle");
    state = vadStep(state, frame(preRollFrames, 0.05), DEFAULT_VAD_CONFIG).state;
    expect(state.mode).toBe("idle"); // first of the two confirm frames
    state = vadStep(state, frame(preRollFrames + 1, 0.05), DEFAULT_VAD_CONFIG).state;

    expect(state.mode).toBe("speech");
    expect(state.segment?.startIndex).toBe(0);
    expect(state.segment?.frames).toHaveLength(preRollFrames + 2);
  });

  it("caps pre-roll at the configured capacity even with much longer preceding silence", () => {
    const capacity = Math.round(DEFAULT_VAD_CONFIG.preRollMs / DEFAULT_VAD_CONFIG.frameDurationMs);
    const preRollFrames = 20; // deliberately more than capacity
    expect(preRollFrames).toBeGreaterThan(capacity);

    let state = feed(createInitialVadState(), range(0, preRollFrames - 1), 0).state;
    state = vadStep(state, frame(preRollFrames, 0.05), DEFAULT_VAD_CONFIG).state;
    state = vadStep(state, frame(preRollFrames + 1, 0.05), DEFAULT_VAD_CONFIG).state;

    expect(state.mode).toBe("speech");
    expect(state.segment?.frames).toHaveLength(capacity);
    // The captured pre-roll starts exactly `capacity` frames before the onset was confirmed.
    expect(state.segment?.startIndex).toBe(preRollFrames + 1 - capacity + 1);
  });
});

describe("vadStep — silence correctly ends a segment", () => {
  it("does not end the segment on a brief dip shorter than silenceFramesToEndSegment", () => {
    let state = feed(createInitialVadState(), range(0, 4), 0).state; // pre-roll
    state = vadStep(state, frame(5, 0.05), DEFAULT_VAD_CONFIG).state;
    state = vadStep(state, frame(6, 0.05), DEFAULT_VAD_CONFIG).state; // onset confirmed
    expect(state.mode).toBe("speech");

    const briefDip = DEFAULT_VAD_CONFIG.silenceFramesToEndSegment - 1;
    const dipResult = feed(state, range(7, 7 + briefDip - 1), 0);
    expect(dipResult.state.mode).toBe("speech"); // still open
    expect(dipResult.lastCompleted).toBeNull();

    // Voice resumes — the near-miss silence run resets rather than accumulating toward the cap.
    const resumed = vadStep(dipResult.state, frame(7 + briefDip, 0.05), DEFAULT_VAD_CONFIG).state;
    expect(resumed.consecutiveSilenceFrames).toBe(0);
    expect(resumed.mode).toBe("speech");
  });

  it("ends the segment on exactly silenceFramesToEndSegment consecutive silent frames, trimming the trailing silence out of the emitted content", () => {
    let state = feed(createInitialVadState(), range(0, 4), 0).state; // 5 pre-roll silence frames (idx 0-4)
    state = vadStep(state, frame(5, 0.05), DEFAULT_VAD_CONFIG).state;
    state = vadStep(state, frame(6, 0.05), DEFAULT_VAD_CONFIG).state; // onset confirmed at idx6
    state = feed(state, range(7, 15), 0.05).state; // continuous voice through idx15

    const silenceStart = 16;
    const silenceEnd = silenceStart + DEFAULT_VAD_CONFIG.silenceFramesToEndSegment - 1;
    const result = feed(state, range(silenceStart, silenceEnd), 0);

    expect(result.lastCompleted).not.toBeNull();
    const segment = result.lastCompleted!;
    expect(segment.endReason).toBe("silence");
    expect(segment.startFrameIndex).toBe(0);
    expect(segment.endFrameIndex).toBe(15); // last true voice frame, trailing silence trimmed
    expect(segment.frames).toHaveLength(16); // 5 pre-roll + 11 voice (idx 5-15)
    expect(segment.startTimeMs).toBe(0);
    expect(segment.endTimeMs).toBe(16 * DEFAULT_VAD_CONFIG.frameDurationMs);
    expect(result.state.mode).toBe("idle");
    expect(result.state.segment).toBeNull();

    // Segmentation latency: how long after real speech ends the app can know
    // the segment is closed — exactly the hangover window, since content
    // ends at t=320ms but the segment isn't emitted until frame `silenceEnd`.
    const detectionLatencyMs =
      (silenceEnd + 1) * DEFAULT_VAD_CONFIG.frameDurationMs - segment.endTimeMs;
    expect(detectionLatencyMs).toBe(
      DEFAULT_VAD_CONFIG.silenceFramesToEndSegment * DEFAULT_VAD_CONFIG.frameDurationMs,
    );
  });
});

describe("vadStep — D22 length-based cut", () => {
  it("cuts at the quietest frame within the last second, ignoring a quieter dip outside that window, and loses no audio across the cut", () => {
    const config: VadConfig = { ...DEFAULT_VAD_CONFIG, maxSegmentSeconds: 2 }; // 100 frames @ 20ms
    const loud = 0.05;
    const dipOutsideWindow = 0.001; // at frame 20 — in the first half, must be ignored
    const dipInsideWindow = 0.02; // at frame 70 — within the trailing 50-frame ("last second") window, still above offset threshold

    let state = createInitialVadState();
    let completed: ReturnType<typeof vadStep>["completedSegment"] = null;
    for (let i = 0; i <= 99; i += 1) {
      const rms = i === 20 ? dipOutsideWindow : i === 70 ? dipInsideWindow : loud;
      const result = vadStep(state, frame(i, rms), config);
      state = result.state;
      if (result.completedSegment) completed = result.completedSegment;
    }

    expect(completed).not.toBeNull();
    const segment = completed!;
    expect(segment.endReason).toBe("max-length");
    expect(segment.startFrameIndex).toBe(0);
    expect(segment.endFrameIndex).toBe(70); // the quietest frame *within the last second*, not frame 20
    expect(segment.frames).toHaveLength(71);

    expect(state.mode).toBe("speech"); // continues immediately, no re-onset-confirmation needed
    expect(state.segment?.startIndex).toBe(71);
    expect(state.segment?.frames).toHaveLength(29);

    // Close the continuation segment and verify the two segments together
    // cover the entire continuous utterance with no gap and no duplication.
    const closeStart = 100;
    const closeEnd = closeStart + config.silenceFramesToEndSegment - 1;
    const closing = feed(state, range(closeStart, closeEnd), 0, config);
    expect(closing.lastCompleted).not.toBeNull();
    const secondSegment = closing.lastCompleted!;
    expect(secondSegment.endReason).toBe("silence");
    expect(secondSegment.startFrameIndex).toBe(71);
    expect(secondSegment.endFrameIndex).toBe(99);
    expect(secondSegment.frames).toHaveLength(29);

    expect(segment.frames.length + secondSegment.frames.length).toBe(100);
  });

  it("a max-length cut whose quietest frame is the last one, then silence, emits no second segment", () => {
    // Regression for the zero-frame segment the Phase 11 STT benchmark surfaced
    // (docs: task-18 report §10). The cut below lands on the last frame, so the
    // remainder is empty and the next segment opens with no content; the run of
    // silence that follows then trims away everything there is. Before the fix
    // that produced a segment with no frames, stamped at frame 0 by
    // `buildSegment`'s fallbacks, which the transcription service refused for
    // empty PCM and counted as a dropped segment.
    const config: VadConfig = {
      ...DEFAULT_VAD_CONFIG,
      onsetRmsThreshold: 0.1,
      offsetRmsThreshold: 0.05,
      silenceFramesToEndSegment: 3,
      preRollMs: 40, // 2 frames, so onset opens the segment with exactly the ring
      maxSegmentSeconds: 0.4, // 20 frames @ 20 ms
    };
    const channel = createVadChannel("mic", config);
    const loud = () => new Float32Array(8).fill(0.2);
    const silent = () => new Float32Array(8);

    // 19 loud frames: onset confirms on frame 1, so the open segment holds 19
    // frames — one short of the 20-frame cap.
    for (let i = 0; i < 19; i += 1) expect(channel.pushFrame(loud())).toBeNull();

    // The 20th frame is silent. It does not end the segment (1 < 3 silent
    // frames) but it does reach the cap, and it is the quietest frame in the
    // window — so the cut takes every frame and leaves an empty remainder.
    const cut = channel.pushFrame(silent());
    expect(cut).not.toBeNull();
    expect(cut!.endReason).toBe("max-length");
    expect(cut!.frames).toHaveLength(20);
    // The segment stays open, but empty: there is no open audio to report as
    // speech in progress until a voiced frame arrives (`isSpeaking`'s contract).
    expect(channel.isSpeaking()).toBe(false);

    // Two more silent frames reach the silence threshold on the third. There is
    // nothing to emit, and the channel must simply go idle.
    expect(channel.pushFrame(silent())).toBeNull();
    expect(channel.pushFrame(silent())).toBeNull();
    expect(channel.pushFrame(silent())).toBeNull();
    expect(channel.isSpeaking()).toBe(false);
  });

  it("only a voice frame can trip the cap — a segment that reaches silence-end first never force-cuts", () => {
    const config: VadConfig = { ...DEFAULT_VAD_CONFIG, maxSegmentSeconds: 1 }; // 50 frames
    let state = createInitialVadState();
    state = vadStep(state, frame(0, 0.05), config).state;
    state = vadStep(state, frame(1, 0.05), config).state; // onset confirmed, 2 frames so far

    // Silence immediately — ends the segment on silence long before 50 frames of *speech* ever accumulate.
    const result = feed(state, range(2, 2 + config.silenceFramesToEndSegment - 1), 0, config);
    expect(result.lastCompleted).not.toBeNull();
    expect(result.lastCompleted!.endReason).toBe("silence");
  });
});

describe("createVadChannel", () => {
  it("labels completed segments with the channel name", () => {
    const channel = createVadChannel("mic");
    for (let i = 0; i < 5; i += 1) channel.pushFrame(new Float32Array(8).fill(0));
    channel.pushFrame(new Float32Array(8).fill(0.05));
    const segment = channel.pushFrame(new Float32Array(8).fill(0.05));
    expect(segment).toBeNull(); // still open — just confirmed onset

    let completed: LabeledSegment = null;
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment; i += 1) {
      const s = channel.pushFrame(new Float32Array(8).fill(0));
      if (s) completed = s;
    }
    expect(completed).not.toBeNull();
    expect(completed!.channel).toBe("mic");
  });

  it("keeps two channels' state fully independent", () => {
    const mic = createVadChannel("mic");
    const sys = createVadChannel("system");

    // Drive `mic` into an active speech segment.
    for (let i = 0; i < 5; i += 1) mic.pushFrame(new Float32Array(8).fill(0));
    mic.pushFrame(new Float32Array(8).fill(0.05));
    mic.pushFrame(new Float32Array(8).fill(0.05));

    // `system` has seen nothing at all yet — a single spike must not confirm onset there.
    const sysResult = sys.pushFrame(new Float32Array(8).fill(0.05));
    expect(sysResult).toBeNull();
    const sysSilenceResult = sys.pushFrame(new Float32Array(8).fill(0));
    expect(sysSilenceResult).toBeNull();
  });

  it("reset() clears both the state machine mode AND the pre-roll ring, not just the mode", () => {
    const channel = createVadChannel("mic");
    // Pre-reset: get into an open speech segment with 3 loud frames.
    channel.pushFrame(new Float32Array(8).fill(0.05));
    channel.pushFrame(new Float32Array(8).fill(0.05));
    channel.pushFrame(new Float32Array(8).fill(0.05));

    channel.reset();

    // Post-reset: 2 fresh silence frames, then confirm onset with 2 fresh loud frames.
    channel.pushFrame(new Float32Array(8).fill(0));
    channel.pushFrame(new Float32Array(8).fill(0));
    channel.pushFrame(new Float32Array(8).fill(0.05));
    channel.pushFrame(new Float32Array(8).fill(0.05));

    // Close immediately with silence and inspect exactly what was captured.
    let completed: LabeledSegment = null;
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment; i += 1) {
      const s = channel.pushFrame(new Float32Array(8).fill(0));
      if (s) completed = s;
    }

    expect(completed).not.toBeNull();
    // If reset() had not cleared the ring, the 3 stale pre-reset loud frames
    // would still be sitting in it and would leak into this "fresh" segment's
    // pre-roll, inflating this to 7 frames instead of 4.
    expect(completed!.frames).toHaveLength(4);
    expect(completed!.startFrameIndex).toBe(0);
  });

  it("isSpeaking() reports the state machine's own mode, through every way a segment can open and close", () => {
    const loud = () => new Float32Array(8).fill(DEFAULT_VAD_CONFIG.onsetRmsThreshold * 2);
    const silent = () => new Float32Array(8).fill(0);
    const channel = createVadChannel("mic");

    expect(channel.isSpeaking()).toBe(false);

    // One loud frame is not speech yet: onset needs `onsetConfirmFrames` in a
    // row, so anything latching on a single frame would already disagree.
    channel.pushFrame(loud());
    expect(channel.isSpeaking()).toBe(false);

    channel.pushFrame(loud());
    expect(channel.isSpeaking()).toBe(true);

    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment; i += 1) {
      channel.pushFrame(silent());
    }
    expect(channel.isSpeaking()).toBe(false);

    // A max-length cut is a length cut, not a pause: the remainder continues
    // as an open segment, so the channel is still speaking straight through it.
    const capped = createVadChannel("mic", { ...DEFAULT_VAD_CONFIG, maxSegmentSeconds: 0.2 });
    let cut: LabeledSegment = null;
    for (let i = 0; i < 20; i += 1) {
      const segment = capped.pushFrame(loud());
      if (segment) cut = segment;
    }
    expect(cut?.endReason).toBe("max-length");
    expect(capped.isSpeaking()).toBe(true);

    // A flush that consumes the whole open segment leaves nothing open.
    const flushed = createVadChannel("mic");
    flushed.pushFrame(loud());
    flushed.pushFrame(loud());
    expect(flushed.isSpeaking()).toBe(true);
    expect(flushed.flush(flushed.lastFrameIndex())?.endReason).toBe("flush");
    expect(flushed.isSpeaking()).toBe(false);
  });
});

describe("chunkIntoFrames", () => {
  it("splits an exact multiple into frames of the right sample count", () => {
    const sampleRate = 16000;
    const frameDurationMs = 20;
    const frameSize = (sampleRate * frameDurationMs) / 1000; // 320
    const samples = new Float32Array(frameSize * 3).map((_, i) => i);

    const frames = chunkIntoFrames(samples, sampleRate, frameDurationMs);
    expect(frames).toHaveLength(3);
    for (const f of frames) expect(f).toHaveLength(frameSize);
    expect(frames[0]![0]).toBe(0);
    expect(frames[1]![0]).toBe(frameSize);
  });

  it("zero-pads a trailing partial frame instead of dropping the tail", () => {
    const sampleRate = 16000;
    const frameDurationMs = 20;
    const frameSize = (sampleRate * frameDurationMs) / 1000; // 320
    const samples = new Float32Array(frameSize + 10).fill(0.5);

    const frames = chunkIntoFrames(samples, sampleRate, frameDurationMs);
    expect(frames).toHaveLength(2);
    expect(frames[1]).toHaveLength(frameSize);
    expect(frames[1]!.slice(0, 10).every((v) => v === 0.5)).toBe(true);
    expect(frames[1]!.slice(10).every((v) => v === 0)).toBe(true);
  });
});

describe("flush through a frame boundary (spec §1/§7)", () => {
  const loud = DEFAULT_VAD_CONFIG.onsetRmsThreshold * 2;

  it("emits the open segment up to and including the cutoff frame, keeps the rest open", () => {
    // Frames 0..9 are voice; onset confirms at frame 1 (2-frame confirm).
    const { state } = feed(createInitialVadState(), range(0, 9), loud);
    const result = vadFlush(state, 5);
    expect(result.completedSegment?.endReason).toBe("flush");
    expect(result.completedSegment?.endFrameIndex).toBe(5);
    expect(result.state.mode).toBe("speech");
    expect(result.state.segment?.startIndex).toBe(6);
    expect(result.state.segment?.frames.map((f) => f.index)).toEqual([6, 7, 8, 9]);
  });

  /**
   * The reproduced bug (spec 2026-10-13 P4): a flush that consumed the whole
   * segment went idle but kept the pre-roll ring, so speech that continued
   * re-confirmed onset and took already-emitted frames as its pre-roll. At
   * `337c062` this exact feed emitted frames 9–69 and then opened the next
   * segment at frame 58: 12 frames (240 ms) transcribed twice.
   */
  it("a flush at the last frame followed by more speech shares no frame with the next segment", () => {
    const channel = createVadChannel("mic");
    const push = (count: number, value: number) => {
      const closed: NonNullable<LabeledSegment>[] = [];
      for (let i = 0; i < count; i += 1) {
        const segment = channel.pushFrame(new Float32Array(8).fill(value));
        if (segment) closed.push(segment);
      }
      return closed;
    };
    push(20, 0);
    push(50, loud);
    const flushed = channel.flush(channel.lastFrameIndex());
    expect(flushed?.endFrameIndex).toBe(69);

    push(30, loud);
    const [next] = push(DEFAULT_VAD_CONFIG.silenceFramesToEndSegment, 0);

    expect(next?.startFrameIndex).toBe(70);
    expect(next!.startFrameIndex).toBeGreaterThan(flushed!.endFrameIndex);
  });

  it("emits everything and keeps an empty segment open at cutoff + 1 when the cutoff is the last frame", () => {
    const { state } = feed(createInitialVadState(), range(0, 9), loud);
    const result = vadFlush(state, 9);
    expect(result.completedSegment?.endFrameIndex).toBe(9);
    expect(result.state.mode).toBe("speech");
    expect(result.state.segment).toEqual({ startIndex: 10, frames: [] });
    expect(result.state.ring.every((entry) => entry.index > 9)).toBe(true);
  });

  it("a flush that consumed everything, then silence, emits no empty segment", () => {
    const channel = createVadChannel("mic");
    for (let i = 0; i < 10; i += 1) channel.pushFrame(new Float32Array(8).fill(loud));
    channel.flush(9);
    const closed: unknown[] = [];
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment * 2; i += 1) {
      const segment = channel.pushFrame(new Float32Array(8).fill(0));
      if (segment) closed.push(segment);
    }
    expect(closed).toEqual([]);
    expect(channel.isSpeaking()).toBe(false);
  });

  it("a flush that consumed everything leaves the channel not speaking until speech resumes", () => {
    const channel = createVadChannel("mic");
    for (let i = 0; i < 10; i += 1) channel.pushFrame(new Float32Array(8).fill(loud));
    channel.flush(9);
    expect(channel.isSpeaking()).toBe(false);
    channel.pushFrame(new Float32Array(8).fill(loud));
    expect(channel.isSpeaking()).toBe(true);
  });

  it("returns null and leaves state untouched when idle", () => {
    const state = createInitialVadState();
    const result = vadFlush(state, 100);
    expect(result.completedSegment).toBeNull();
    expect(result.state).toBe(state);
  });

  it("returns null when the cutoff precedes the open segment entirely, keeping it open", () => {
    const { state } = feed(createInitialVadState(), range(0, 9), loud);
    const result = vadFlush(state, -1);
    expect(result.completedSegment).toBeNull();
    expect(result.state.mode).toBe("speech");
  });

  it("VadChannel.flush labels the segment and lastFrameIndex tracks pushes", () => {
    const channel = createVadChannel("mic");
    expect(channel.lastFrameIndex()).toBe(-1);
    for (let i = 0; i < 10; i += 1) channel.pushFrame(new Float32Array(8).fill(loud));
    expect(channel.lastFrameIndex()).toBe(9);
    const flushed = channel.flush(9);
    expect(flushed?.channel).toBe("mic");
    expect(flushed?.endReason).toBe("flush");
    expect(channel.flush(9)).toBeNull();
  });
});

describe("VadChannel.snapshot — a read-only copy of the open segment", () => {
  const loud = DEFAULT_VAD_CONFIG.onsetRmsThreshold * 2;
  const push = (channel: ReturnType<typeof createVadChannel>, count: number, value: number) => {
    for (let i = 0; i < count; i += 1) channel.pushFrame(new Float32Array(8).fill(value));
  };

  it("is null while idle, including a lone loud frame that has not confirmed onset", () => {
    const channel = createVadChannel("mic");
    expect(channel.snapshot()).toBeNull();
    push(channel, 1, loud);
    expect(channel.snapshot()).toBeNull();
  });

  it("returns the open speech, pre-roll included, as one run of samples", () => {
    const channel = createVadChannel("mic");
    push(channel, 3, 0);
    push(channel, 5, loud);

    const snapshot = channel.snapshot()!;

    expect(snapshot.startFrameIndex).toBe(0);
    expect(snapshot.endFrameIndex).toBe(7);
    expect(snapshot.samples).toHaveLength(8 * 8);
    expect(snapshot.samples[0]).toBe(0);
    expect(snapshot.samples[8 * 7]).toBeCloseTo(loud, 6);
  });

  it("trims the trailing silence", () => {
    const channel = createVadChannel("mic");
    push(channel, 5, loud);
    push(channel, DEFAULT_VAD_CONFIG.silenceFramesToEndSegment - 1, 0);

    const snapshot = channel.snapshot()!;

    expect(snapshot.endFrameIndex).toBe(4);
    expect(snapshot.samples).toHaveLength(5 * 8);
  });

  it("is a copy: writing into it changes nothing the segment emits", () => {
    const channel = createVadChannel("mic");
    push(channel, 5, loud);

    channel.snapshot()!.samples.fill(0);

    expect(channel.snapshot()!.samples[0]).toBeCloseTo(loud, 6);
    expect(channel.flush(channel.lastFrameIndex())!.frames[0]![0]).toBeCloseTo(loud, 6);
  });

  it("is null after a flush that emitted everything", () => {
    const channel = createVadChannel("mic");
    push(channel, 5, loud);
    channel.flush(channel.lastFrameIndex());
    expect(channel.snapshot()).toBeNull();
  });

  it("is null after a max-length cut that leaves an empty remainder", () => {
    const channel = createVadChannel("mic", { ...DEFAULT_VAD_CONFIG, maxSegmentSeconds: 0.2 });
    // Nine voice frames, then a quiet tenth that is the cut point.
    push(channel, 9, loud);
    const cut = channel.pushFrame(new Float32Array(8));
    expect(cut?.endReason).toBe("max-length");
    expect(channel.snapshot()).toBeNull();
  });

  it("leaves pushFrame's output identical with and without snapshots between frames", () => {
    const config: VadConfig = { ...DEFAULT_VAD_CONFIG, maxSegmentSeconds: 1 };
    const script = [
      ...range(0, 4).map(() => 0),
      ...range(0, 69).map(() => loud),
      ...range(0, config.silenceFramesToEndSegment + 4).map(() => 0),
      ...range(0, 9).map(() => loud),
      ...range(0, config.silenceFramesToEndSegment).map(() => 0),
    ];
    const run = (snapshots: boolean) => {
      const channel = createVadChannel("mic", config);
      return script.map((value) => {
        const completed = channel.pushFrame(new Float32Array(8).fill(value));
        if (snapshots) channel.snapshot();
        return completed;
      });
    };

    const plain = run(false);

    expect(run(true)).toEqual(plain);
    expect(plain.filter(Boolean).length).toBeGreaterThanOrEqual(2);
  });
});
