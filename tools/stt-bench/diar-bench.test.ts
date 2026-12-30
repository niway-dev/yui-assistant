import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  falseSplitRate,
  optimalPermutationAccuracy,
  scoreCallDiarization,
  scoreChannelDiarization,
  scoreManifest,
} from "./diar-bench";

describe("optimalPermutationAccuracy", () => {
  test("empty input is perfect", () => {
    expect(optimalPermutationAccuracy([])).toBe(1);
  });

  test("cluster numbers do not matter", () => {
    expect(
      optimalPermutationAccuracy([
        { trueSpeaker: "A", predictedSpeaker: "cluster-2" },
        { trueSpeaker: "B", predictedSpeaker: "cluster-1" },
        { trueSpeaker: "A", predictedSpeaker: "cluster-2" },
        { trueSpeaker: "B", predictedSpeaker: "cluster-1" },
      ]),
    ).toBe(1);
  });

  test("one predicted cluster cannot match two true speakers", () => {
    expect(
      optimalPermutationAccuracy([
        { trueSpeaker: "A", predictedSpeaker: "cluster-1" },
        { trueSpeaker: "B", predictedSpeaker: "cluster-1" },
      ]),
    ).toBe(0.5);
  });

  test("unassigned segments score zero", () => {
    expect(
      optimalPermutationAccuracy([
        { trueSpeaker: "A", predictedSpeaker: "cluster-1" },
        { trueSpeaker: "B", predictedSpeaker: undefined },
        { trueSpeaker: "B", predictedSpeaker: "cluster-2" },
      ]),
    ).toBeCloseTo(2 / 3);
  });

  test("scores 10 sparse off-diagonal speakers quickly", () => {
    const pairs = Array.from({ length: 10 }, (_, i) => {
      const predictedSpeaker = `voice-${(i + 3) % 10}`;
      return [
        { trueSpeaker: `speaker-${i}`, predictedSpeaker },
        { trueSpeaker: `speaker-${i}`, predictedSpeaker },
      ];
    }).flat();
    const started = performance.now();
    expect(optimalPermutationAccuracy(pairs)).toBe(1);
    expect(performance.now() - started).toBeLessThan(250);
  });

  test("falls back to greedy above 12 speakers", () => {
    const pairs = Array.from({ length: 13 }, (_, i) => ({
      trueSpeaker: `speaker-${i}`,
      predictedSpeaker: `voice-${i}`,
    }));
    expect(optimalPermutationAccuracy(pairs)).toBe(1);
  });

  test("falls back to greedy above 12 predicted clusters", () => {
    const pairs = Array.from({ length: 13 }, (_, i) => ({
      trueSpeaker: "single-speaker",
      predictedSpeaker: `over-segmented-${i}`,
    }));
    expect(optimalPermutationAccuracy(pairs)).toBeCloseTo(1 / 13);
  });
});

describe("falseSplitRate", () => {
  test("zero when no single-speaker fixture exists", () => {
    expect(falseSplitRate([{ trueSpeakerCount: 2, predictedSpeakerCount: 3 }])).toBe(0);
    expect(falseSplitRate([])).toBe(0);
  });

  test("counts only single-speaker fixtures that split", () => {
    expect(
      falseSplitRate([
        { trueSpeakerCount: 1, predictedSpeakerCount: 2 },
        { trueSpeakerCount: 1, predictedSpeakerCount: 1 },
        { trueSpeakerCount: 2, predictedSpeakerCount: 4 },
      ]),
    ).toBe(0.5);
  });
});

describe("scoreChannelDiarization", () => {
  test("throws on length mismatch", () => {
    expect(() => scoreChannelDiarization([{ trueSpeaker: "A" }], [])).toThrow(
      /truth has 1 segments but predicted has 0/,
    );
  });

  test("scores accuracy, counts and nearest-rank latency percentiles", () => {
    const score = scoreChannelDiarization(
      [
        { trueSpeaker: "A" },
        { trueSpeaker: "B" },
        { trueSpeaker: "A" },
        { trueSpeaker: "B" },
        { trueSpeaker: "B" },
      ],
      [
        { predictedSpeaker: "v2", latencyMs: 100 },
        { predictedSpeaker: "v1", latencyMs: 10 },
        { predictedSpeaker: "v2", latencyMs: 50 },
        { predictedSpeaker: "v1", latencyMs: 20 },
        { predictedSpeaker: "v1", latencyMs: 30 },
      ],
    );
    expect(score).toEqual({
      segments: 5,
      accuracy: 1,
      trueSpeakerCount: 2,
      predictedSpeakerCount: 2,
      p50LatencyMs: 30,
      p95LatencyMs: 100,
    });
  });

  test("ignores non-finite and negative latencies", () => {
    const score = scoreChannelDiarization(
      [{ trueSpeaker: "A" }, { trueSpeaker: "A" }, { trueSpeaker: "A" }, { trueSpeaker: "A" }],
      [
        { predictedSpeaker: "v1", latencyMs: 10 },
        { predictedSpeaker: "v1", latencyMs: -5 },
        { predictedSpeaker: "v1", latencyMs: Number.NaN },
        { predictedSpeaker: "v1", latencyMs: 30 },
      ],
    );
    expect(score.p50LatencyMs).toBe(10);
    expect(score.p95LatencyMs).toBe(30);

    const none = scoreChannelDiarization(
      [{ trueSpeaker: "A" }],
      [{ predictedSpeaker: "v1", latencyMs: Number.POSITIVE_INFINITY }],
    );
    expect(none.p50LatencyMs).toBeNull();
    expect(none.p95LatencyMs).toBeNull();
  });
});

describe("scoreCallDiarization", () => {
  test("throws when channel labels disagree at an index", () => {
    expect(() =>
      scoreCallDiarization(
        [{ channel: "mic", trueSpeaker: "A" }],
        [{ channel: "system", predictedSpeaker: "them:1" }],
      ),
    ).toThrow(/channel mismatch at index 0/);
  });

  test("scores mic and system independently", () => {
    const score = scoreCallDiarization(
      [
        { channel: "mic", trueSpeaker: "A" },
        { channel: "mic", trueSpeaker: "A" },
        { channel: "system", trueSpeaker: "X" },
        { channel: "system", trueSpeaker: "X" },
        { channel: "system", trueSpeaker: "Y" },
        { channel: "system", trueSpeaker: "Y" },
      ],
      [
        { channel: "mic", predictedSpeaker: "me:1" },
        { channel: "mic", predictedSpeaker: "me:2" },
        { channel: "system", predictedSpeaker: "them:1" },
        { channel: "system", predictedSpeaker: "them:1" },
        { channel: "system", predictedSpeaker: "them:2" },
        { channel: "system", predictedSpeaker: "them:2" },
      ],
    );
    expect(score.mic.accuracy).toBe(0.5);
    expect(score.mic.trueSpeakerCount).toBe(1);
    expect(score.mic.predictedSpeakerCount).toBe(2);
    expect(score.system.accuracy).toBe(1);
    expect(score.system.trueSpeakerCount).toBe(2);
    expect(score.falseSplitRate).toBe(1);
  });
});

describe("scoreManifest", () => {
  test("aggregates calls while keeping per-call false splits", () => {
    const result = scoreManifest({
      calls: [
        {
          name: "one-speaker-call",
          truth: [
            { channel: "mic", trueSpeaker: "A" },
            { channel: "mic", trueSpeaker: "A" },
          ],
          predicted: [
            { channel: "mic", predictedSpeaker: "me:1", latencyMs: 40 },
            { channel: "mic", predictedSpeaker: "me:2", latencyMs: 60 },
          ],
        },
        {
          name: "group-call",
          truth: [{ channel: "system", trueSpeaker: "X" }],
          predicted: [{ channel: "system", predictedSpeaker: "them:1", latencyMs: 20 }],
        },
      ],
    });
    expect(result.calls).toBe(2);
    expect(result.falseSplitRate).toBe(0.5);
    expect(result.channels.mic.accuracy).toBe(0.5);
    expect(result.channels.system.accuracy).toBe(1);
    expect(result.perCall.map((call) => call.name)).toEqual(["one-speaker-call", "group-call"]);
  });

  test("does not pool per-call speaker labels across calls", () => {
    const result = scoreManifest({
      calls: [
        {
          name: "call-a",
          truth: [
            { channel: "system", trueSpeaker: "A" },
            { channel: "system", trueSpeaker: "A" },
            { channel: "system", trueSpeaker: "B" },
            { channel: "system", trueSpeaker: "B" },
          ],
          predicted: [
            { channel: "system", predictedSpeaker: "them:1", latencyMs: 10 },
            { channel: "system", predictedSpeaker: "them:1", latencyMs: 20 },
            { channel: "system", predictedSpeaker: "them:2", latencyMs: 30 },
            { channel: "system", predictedSpeaker: "them:2", latencyMs: 40 },
          ],
        },
        {
          name: "call-b",
          truth: [
            { channel: "system", trueSpeaker: "A" },
            { channel: "system", trueSpeaker: "A" },
            { channel: "system", trueSpeaker: "B" },
            { channel: "system", trueSpeaker: "B" },
          ],
          predicted: [
            { channel: "system", predictedSpeaker: "them:2", latencyMs: 50 },
            { channel: "system", predictedSpeaker: "them:2", latencyMs: 60 },
            { channel: "system", predictedSpeaker: "them:1", latencyMs: 70 },
            { channel: "system", predictedSpeaker: "them:1", latencyMs: 80 },
          ],
        },
      ],
    });
    expect(result.perCall.map((call) => call.score.system.accuracy)).toEqual([1, 1]);
    expect(result.channels.system.accuracy).toBe(1);
    expect(result.channels.system.segments).toBe(8);
    expect(result.channels.system.p50LatencyMs).toBe(40);
    expect(result.channels.system.p95LatencyMs).toBe(80);
  });

  test("rejects missing calls", () => {
    expect(() => scoreManifest({})).toThrow(/calls/);
  });
});

describe("CLI", () => {
  const script = join(import.meta.dir, "diar-bench.ts");

  test("exits 2 without a manifest argument", () => {
    const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
    expect(result.status).toBe(2);
  });

  test("exits 1 on unreadable or invalid JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "diar-bench-"));
    try {
      const missing = spawnSync(process.execPath, [script, join(dir, "missing.json")], {
        encoding: "utf8",
      });
      expect(missing.status).toBe(1);

      const invalidPath = join(dir, "invalid.json");
      writeFileSync(invalidPath, "{");
      const invalid = spawnSync(process.execPath, [script, invalidPath], { encoding: "utf8" });
      expect(invalid.status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("prints scored JSON to stdout", () => {
    const dir = mkdtempSync(join(tmpdir(), "diar-bench-"));
    try {
      const manifestPath = join(dir, "manifest.json");
      writeFileSync(
        manifestPath,
        JSON.stringify({
          calls: [
            {
              truth: [{ channel: "mic", trueSpeaker: "A" }],
              predicted: [{ channel: "mic", predictedSpeaker: "me:1", latencyMs: 25 }],
            },
          ],
        }),
      );
      const result = spawnSync(process.execPath, [script, manifestPath], { encoding: "utf8" });
      expect(result.status).toBe(0);
      const parsed = JSON.parse(result.stdout) as {
        calls: number;
        channels: { mic: { accuracy: number; p50LatencyMs: number } };
      };
      expect(parsed.calls).toBe(1);
      expect(parsed.channels.mic.accuracy).toBe(1);
      expect(parsed.channels.mic.p50LatencyMs).toBe(25);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
