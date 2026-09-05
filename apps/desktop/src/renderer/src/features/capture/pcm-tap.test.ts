import { describe, expect, it } from "vitest";
import { createFrameAccumulator } from "./pcm-tap.worklet";

describe("createFrameAccumulator", () => {
  it("accumulates 128-sample quanta into 320-sample frames and downmixes stereo", () => {
    const frames: Float32Array[] = [];
    const acc = createFrameAccumulator(320, (f) => frames.push(f));
    const left = new Float32Array(128).fill(1);
    const right = new Float32Array(128).fill(0);
    for (let i = 0; i < 5; i += 1) acc.push([left, right]); // 640 samples
    expect(frames).toHaveLength(2);
    expect(frames[0]!.length).toBe(320);
    expect(frames[0]![0]).toBe(0.5);
  });
  it("ignores an empty input (no channels) without posting", () => {
    const frames: Float32Array[] = [];
    createFrameAccumulator(320, (f) => frames.push(f)).push([]);
    expect(frames).toHaveLength(0);
  });
});
