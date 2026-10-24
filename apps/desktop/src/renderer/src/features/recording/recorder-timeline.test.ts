import { CALL_AUDIO_MAX_QUEUE_MS } from "@shared/types";
import { describe, expect, it } from "vitest";
import {
  GAP_REPORT_MIN_MS,
  TrackTimeline,
  buildOpusHead,
  createUpsampler,
  finalizeGaps,
  interleavePeaks,
} from "./recorder-timeline";

const RATE = 16_000;
const FRAME = 320;
const frame = (value = 0.5): Float32Array => new Float32Array(FRAME).fill(value);
const timeline = (isPaused: (a: number, b: number) => boolean = () => false) =>
  new TrackTimeline({ track: "me", sampleRate: RATE, isPaused });

describe("TrackTimeline", () => {
  it("pads a track that starts late with silence from zero, so both tracks share one origin", () => {
    const t = timeline();
    const placed = t.place(frame(), 500);
    expect(placed).toMatchObject({ kind: "write", silenceBefore: 500 * 16 });
    expect(t.writtenSamples).toBe(500 * 16 + FRAME);
  });

  it("absorbs jitter at or under the 40 ms threshold instead of inserting silence", () => {
    const t = timeline();
    t.place(frame(), 0);
    const placed = t.place(frame(), 20 + 40);
    expect(placed).toMatchObject({ kind: "write", silenceBefore: 0 });
    expect(t.writtenSamples).toBe(2 * FRAME);
  });

  it("fills a hole over the threshold with silence, so later words keep their time", () => {
    const t = timeline();
    t.place(frame(), 0);
    const placed = t.place(frame(), 20 + 100);
    expect(placed).toMatchObject({ kind: "write", silenceBefore: 100 * 16 });
    expect(t.writtenSamples).toBe(120 * 16 + FRAME);
  });

  it("drops a frame entirely behind what is written, so audio never plays twice", () => {
    const t = timeline();
    t.place(frame(), 0);
    t.place(frame(), 20);
    expect(t.place(frame(), 10 - 20)).toEqual({ kind: "drop", reason: "overlap" });
    expect(t.place(frame(), 20)).toEqual({ kind: "drop", reason: "overlap" });
    expect(t.writtenSamples).toBe(2 * FRAME);
  });

  it("trims the overlapping head of a frame that straddles the written end", () => {
    const t = timeline();
    t.place(frame(), 0);
    const placed = t.place(frame(), 10);
    expect(placed.kind).toBe("write");
    if (placed.kind === "write") expect(placed.samples.length).toBe(FRAME - 10 * 16);
    expect(t.writtenSamples).toBe(30 * 16);
  });

  it("drops frames and reports a dropout once the encoder queue runs too far behind", () => {
    const t = timeline();
    t.place(frame(), 0);
    t.queuedSamples = ((CALL_AUDIO_MAX_QUEUE_MS + 20) * RATE) / 1000;
    expect(t.place(frame(), 20)).toEqual({ kind: "drop", reason: "backpressure" });
    expect(t.place(frame(), 40)).toEqual({ kind: "drop", reason: "backpressure" });
    t.queuedSamples = 0;
    const placed = t.place(frame(), 200);
    expect(placed).toMatchObject({ kind: "write", silenceBefore: 180 * 16 });
    t.finish();
    expect(t.gaps).toEqual([{ track: "me", startMs: 20, endMs: 200, reason: "dropout" }]);
  });

  it("reports a long hole as a dropout, but not a short one", () => {
    const t = timeline();
    t.place(frame(), 0);
    t.place(frame(), 20 + 500);
    t.place(frame(), 540 + GAP_REPORT_MIN_MS);
    t.finish();
    expect(t.gaps).toEqual([
      { track: "me", startMs: 540, endMs: 540 + GAP_REPORT_MIN_MS, reason: "dropout" },
    ]);
  });

  it("reports a track that arrived late, or never, as not captured", () => {
    const late = timeline();
    late.place(frame(), 3_000);
    late.finish();
    expect(late.gaps).toEqual([{ track: "me", startMs: 0, endMs: 3_000, reason: "not-captured" }]);

    const never = timeline();
    never.padTo(10_000);
    never.finish();
    expect(never.gaps).toEqual([
      { track: "me", startMs: 0, endMs: 10_000, reason: "not-captured" },
    ]);
  });

  it("leaves a paused stretch to the paused gap instead of calling it a dropout", () => {
    const t = timeline((start, end) => start < 9_000 && end > 2_000);
    t.place(frame(), 0);
    t.padTo(5_000);
    t.place(frame(), 9_000);
    t.finish();
    expect(t.gaps).toEqual([]);
    expect(t.writtenSamples).toBe(9_000 * 16 + FRAME);
  });

  it("keeps padding idempotent: a target behind what is written adds nothing", () => {
    const t = timeline();
    t.place(frame(), 1_000);
    expect(t.padTo(500)).toBe(0);
    expect(t.padTo(1_100)).toBe(1_100 * 16 - (1_000 * 16 + FRAME));
  });

  it("emits one peak per 20 ms window, scaled to 0..127, on the shared sample grid", () => {
    const t = timeline();
    t.place(frame(1), 0);
    t.place(frame(0.5), 20);
    t.place(frame(-0.25), 40 + 100); // 100 ms hole: five silent windows
    expect(t.takePeaks(100)).toEqual([127, 64, 0, 0, 0, 0, 0, 32]);
  });

  it("flushes a partial last window when the recording ends", () => {
    const t = timeline();
    const half = new Float32Array(FRAME / 2).fill(1);
    t.place(half, 0);
    expect(t.takePeaks(10)).toEqual([]);
    t.finish();
    expect(t.takePeaks(10)).toEqual([127]);
  });
});

describe("interleavePeaks", () => {
  it("writes rows only as far as every track has peaks, interleaved by track", () => {
    const me = timeline();
    const them = new TrackTimeline({ track: "them", sampleRate: RATE, isPaused: () => false });
    me.place(frame(1), 0);
    me.place(frame(1), 20);
    them.place(frame(0.5), 0);

    expect([...interleavePeaks([me, them])]).toEqual([127, 64]);
    expect(me.pendingPeakCount()).toBe(1);
    them.place(frame(0), 20);
    expect([...interleavePeaks([me, them])]).toEqual([127, 0]);
  });
});

describe("finalizeGaps", () => {
  it("clips gaps to the recorded length and orders them by start", () => {
    const gaps = finalizeGaps(
      [
        { track: null, startMs: 5_000, endMs: 9_000, reason: "paused" },
        { track: "me", startMs: 0, endMs: 1_000, reason: "not-captured" },
        { track: null, startMs: 8_000, endMs: 8_500, reason: "paused" },
      ],
      7_000,
    );
    expect(gaps).toEqual([
      { track: "me", startMs: 0, endMs: 1_000, reason: "not-captured" },
      { track: null, startMs: 5_000, endMs: 7_000, reason: "paused" },
    ]);
  });
});

describe("createUpsampler", () => {
  it("triples the samples and interpolates across chunk boundaries", () => {
    const up = createUpsampler(3);
    expect([...up(new Float32Array([0.3]))].map((v) => +v.toFixed(3))).toEqual([0.1, 0.2, 0.3]);
    expect([...up(new Float32Array([0.6]))].map((v) => +v.toFixed(3))).toEqual([0.4, 0.5, 0.6]);
  });
});

describe("buildOpusHead", () => {
  it("builds the identification header Matroska needs when the encoder gives none", () => {
    const head = buildOpusHead({ channels: 1, inputSampleRate: 16_000, preSkip: 312 });
    expect(new TextDecoder().decode(head.subarray(0, 8))).toBe("OpusHead");
    const view = new DataView(head.buffer);
    expect(head[8]).toBe(1);
    expect(head[9]).toBe(1);
    expect(view.getUint16(10, true)).toBe(312);
    expect(view.getUint32(12, true)).toBe(16_000);
    expect(head.byteLength).toBe(19);
  });
});
