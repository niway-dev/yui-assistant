import { DEFAULT_VAD_CONFIG } from "@invisible-assistant/overlay-core/vad";
import { SEGMENT_SAMPLE_RATE } from "@shared/types";
import { describe, expect, it } from "vitest";
import { FRAME_SAMPLES } from "./frame-size";
import { createFrameAccumulator } from "./pcm-tap.worklet";

describe("createFrameAccumulator", () => {
  it("accumulates 128-sample quanta into 320-sample frames and downmixes stereo", () => {
    const frames: Float32Array[] = [];
    const acc = createFrameAccumulator(320, (f) => frames.push(f));
    const left = new Float32Array(128).fill(1);
    const right = new Float32Array(128).fill(0);
    for (let i = 0; i < 5; i += 1) acc.push([left, right], 0); // 640 samples
    expect(frames).toHaveLength(2);
    expect(frames[0]!.length).toBe(320);
    expect(frames[0]![0]).toBe(0.5);
  });

  it("ignores an empty input (no channels) without posting", () => {
    const frames: Float32Array[] = [];
    createFrameAccumulator(320, (f) => frames.push(f)).push([], 0);
    expect(frames).toHaveLength(0);
  });

  /**
   * The context time is what anchors a channel's audio clock in the engine, so
   * it has to reach the other side of the port with the frame it belongs to —
   * a clock read after the message arrived would be late by the trip.
   */
  it("hands each frame the context time of the quantum that completed it", () => {
    const posted: Array<{ first: number; contextTime: number }> = [];
    const acc = createFrameAccumulator(320, (frame, contextTime) =>
      posted.push({ first: frame[0]!, contextTime }),
    );
    const quantum = (value: number) => [new Float32Array(128).fill(value)];

    // 320 samples is 2.5 quanta, so the first frame completes inside the third
    // push (leaving 64 samples of it buffered) and the second inside the fifth.
    acc.push(quantum(1), 10);
    acc.push(quantum(1), 10.008);
    acc.push(quantum(2), 10.016);
    expect(posted).toEqual([{ first: 1, contextTime: 10.016 }]);

    acc.push(quantum(2), 10.024);
    acc.push(quantum(2), 10.032);
    expect(posted[1]).toEqual({ first: 2, contextTime: 10.032 });
  });

  it("shares one frame size with the engine, derived from the VAD frame duration", () => {
    expect(FRAME_SAMPLES).toBe(320);
    expect(FRAME_SAMPLES).toBe((SEGMENT_SAMPLE_RATE * DEFAULT_VAD_CONFIG.frameDurationMs) / 1000);
  });
});
