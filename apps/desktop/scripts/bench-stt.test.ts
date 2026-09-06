import { describe, expect, it } from "vitest";
import { createPacedSleep, paceFrames, parseBenchArgs, summarize } from "./bench-stt";

describe("bench-stt helpers", () => {
  it("parses a realtime invocation with VAD overrides", () => {
    expect(
      parseBenchArgs([
        "realtime",
        "--user-data",
        "/u",
        "--model",
        "small.en",
        "--mic",
        "a.wav",
        "--system",
        "b.wav",
        "--silence-ms",
        "350",
        "--max-seconds",
        "4",
      ]),
    ).toEqual({
      mode: "realtime",
      userData: "/u",
      modelId: "small.en",
      mic: "a.wav",
      system: "b.wav",
      wav: null,
      reference: null,
      silenceMs: 350,
      maxSeconds: 4,
    });
  });

  it("defaults the VAD overrides to the shipped config", () => {
    expect(parseBenchArgs(["throughput", "--user-data", "/u", "--wav", "t.wav"])).toEqual({
      mode: "throughput",
      userData: "/u",
      modelId: "large-v3-turbo",
      mic: null,
      system: null,
      wav: "t.wav",
      reference: null,
      silenceMs: 560,
      maxSeconds: 12,
    });
  });

  it("rejects an unknown mode", () => {
    expect(() => parseBenchArgs(["fly"])).toThrow(/mode/);
  });

  it("rejects a missing --user-data", () => {
    expect(() => parseBenchArgs(["throughput", "--wav", "t.wav"])).toThrow(/--user-data/);
  });

  it("summarize reports median, p95 and max", () => {
    expect(summarize([100, 200, 300, 400, 1000])).toEqual({ median: 300, p95: 1000, max: 1000 });
  });

  it("summarize reports zeroes for an empty sample", () => {
    expect(summarize([])).toEqual({ median: 0, p95: 0, max: 0 });
  });

  it("paceFrames delivers frames at wall-clock cadence using the injected sleep", async () => {
    const waits: number[] = [];
    const delivered: number[] = [];
    await paceFrames(
      [new Float32Array(1), new Float32Array(1), new Float32Array(1)],
      20,
      (_frame, index) => delivered.push(index),
      async (ms) => {
        waits.push(ms);
      },
    );
    expect(delivered).toEqual([0, 1, 2]);
    expect(waits).toEqual([20, 20, 20]);
  });

  it("createPacedSleep shortens the next wait by however much the last one overran", async () => {
    const requested: number[] = [];
    let clock = 1000;
    // Every wait overshoots its request by 5 ms — the drift a bare setTimeout
    // per frame accumulates over thousands of frames.
    const sleep = createPacedSleep(
      () => clock,
      async (ms) => {
        requested.push(ms);
        clock += ms + 5;
      },
    );
    await sleep(20);
    await sleep(20);
    await sleep(20);
    expect(requested).toEqual([20, 15, 15]);
    expect(clock).toBe(1065); // 3 frames of 20 ms from 1000, plus the final 5 ms overshoot
  });
});
