import { describe, expect, it } from "vitest";
import {
  alignOfflineSpansToEvents,
  matchOfflineClustersToLive,
  parseSherpaDiarizationOutput,
  type OfflineClusterOverlap,
} from "./diarization-align";
import type { SessionEvent, SpeechEvent, VoiceId } from "./session-context";

function speech(partial: Partial<SpeechEvent> & Pick<SpeechEvent, "t" | "speaker">): SpeechEvent {
  return { kind: "speech", text: `turn ${partial.t}`, ...partial };
}

describe("parseSherpaDiarizationOutput", () => {
  it("parses speaker spans into rounded milliseconds", () => {
    const stdout = [
      "0.000 -- 1.250 speaker_00",
      " 1.250 -- 2.500 speaker_01",
      "3.1234 -- 4.5678 speaker_02",
    ].join("\n");
    expect(parseSherpaDiarizationOutput(stdout)).toEqual([
      { startMs: 0, endMs: 1250, clusterId: 0 },
      { startMs: 1250, endMs: 2500, clusterId: 1 },
      { startMs: 3123, endMs: 4568, clusterId: 2 },
    ]);
  });

  it("ignores unrelated log lines and parses speaker IDs above 9", () => {
    const stdout = [
      "Reading model from /path/to/model.onnx",
      "12.5 -- 14.25 speaker_12 extra",
      "not a span",
      "",
    ].join("\n");
    expect(parseSherpaDiarizationOutput(stdout)).toEqual([
      { startMs: 12500, endMs: 14250, clusterId: 12 },
    ]);
  });

  it("drops zero-length and inverted spans", () => {
    const stdout = [
      "1.000 -- 1.000 speaker_00",
      "2.000 -- 1.500 speaker_01",
      "1.000 -- 1.001 speaker_02",
    ].join("\n");
    expect(parseSherpaDiarizationOutput(stdout)).toEqual([
      { startMs: 1000, endMs: 1001, clusterId: 2 },
    ]);
  });

  it("returns an empty list for empty or noise-only output", () => {
    expect(parseSherpaDiarizationOutput("")).toEqual([]);
    expect(parseSherpaDiarizationOutput("done\n")).toEqual([]);
  });
});

describe("matchOfflineClustersToLive", () => {
  it("greedily matches pairs in descending overlap order", () => {
    const matrix: OfflineClusterOverlap[] = [
      { clusterId: 0, voiceId: "them:1", overlapMs: 5000 },
      { clusterId: 0, voiceId: "them:2", overlapMs: 1000 },
      { clusterId: 1, voiceId: "them:1", overlapMs: 4000 },
      { clusterId: 1, voiceId: "them:2", overlapMs: 3000 },
    ];
    expect(Object.fromEntries(matchOfflineClustersToLive(matrix, "them"))).toEqual({
      0: "them:1",
      1: "them:2",
    });
  });

  it("is greedy, not globally optimal: a contested top pair wins and the loser gets a fresh ID", () => {
    const matrix: OfflineClusterOverlap[] = [
      { clusterId: 0, voiceId: "them:1", overlapMs: 10 },
      { clusterId: 0, voiceId: "them:2", overlapMs: 9 },
      { clusterId: 1, voiceId: "them:1", overlapMs: 8 },
    ];
    expect(Object.fromEntries(matchOfflineClustersToLive(matrix, "them"))).toEqual({
      0: "them:1",
      1: "them:3",
    });
  });

  it("breaks overlap ties by lower clusterId, then lower voiceNumber", () => {
    const clusterTie: OfflineClusterOverlap[] = [
      { clusterId: 1, voiceId: "them:1", overlapMs: 100 },
      { clusterId: 0, voiceId: "them:2", overlapMs: 100 },
    ];
    expect(Object.fromEntries(matchOfflineClustersToLive(clusterTie, "them"))).toEqual({
      0: "them:2",
      1: "them:1",
    });

    const voiceTie: OfflineClusterOverlap[] = [
      { clusterId: 0, voiceId: "them:2", overlapMs: 100 },
      { clusterId: 0, voiceId: "them:1", overlapMs: 100 },
    ];
    expect(Object.fromEntries(matchOfflineClustersToLive(voiceTie, "them"))).toEqual({
      0: "them:1",
    });
  });

  it("assigns unmatched clusters ascending above the highest used or reserved number on the channel", () => {
    const matrix: OfflineClusterOverlap[] = [
      { clusterId: 2, voiceId: "them:1", overlapMs: 300 },
      { clusterId: 5, voiceId: "them:1", overlapMs: 0 },
      { clusterId: 0, voiceId: "them:1", overlapMs: 0 },
      { clusterId: 7, voiceId: "me:4", overlapMs: 900 },
    ];
    const matched = matchOfflineClustersToLive(matrix, "them", ["them:4", "me:9"]);
    expect(Object.fromEntries(matched)).toEqual({
      2: "them:1",
      0: "them:5",
      5: "them:6",
      7: "them:7",
    });
  });

  it("respects zero-overlap live columns when choosing the next free number", () => {
    const matrix: OfflineClusterOverlap[] = [
      { clusterId: 0, voiceId: "them:1", overlapMs: 0 },
      { clusterId: 0, voiceId: "them:3", overlapMs: 0 },
      { clusterId: 1, voiceId: "them:1", overlapMs: 200 },
    ];
    expect(Object.fromEntries(matchOfflineClustersToLive(matrix, "them"))).toEqual({
      1: "them:1",
      0: "them:4",
    });
  });

  it("ignores entries from the other channel and returns an empty map for an empty matrix", () => {
    const matrix: OfflineClusterOverlap[] = [{ clusterId: 0, voiceId: "me:5", overlapMs: 500 }];
    expect(Object.fromEntries(matchOfflineClustersToLive(matrix, "them"))).toEqual({ 0: "them:1" });
    expect(matchOfflineClustersToLive([], "them").size).toBe(0);
  });
});

describe("alignOfflineSpansToEvents", () => {
  it("aligns fallback event intervals and preserves live voice IDs", () => {
    const events: SessionEvent[] = [
      speech({ t: 11_000, speaker: "them", durationMs: 2000, voiceId: "them:1", text: "hi" }),
    ];
    const spans = [
      { startMs: 500, endMs: 1800, clusterId: 0 },
      { startMs: 1800, endMs: 4000, clusterId: 1 },
    ];
    const result = alignOfflineSpansToEvents({
      channel: "them",
      partStartedAt: 10_000,
      events,
      spans,
    });
    expect(Object.fromEntries(result.clusterToVoiceId)).toEqual({ 1: "them:1", 0: "them:2" });
    expect(result.refined).toEqual({ "11000:them": "them:1" });
    expect(result.alignments).toEqual([
      { key: "11000:them", clusterId: 1, voiceId: "them:1", overlapMs: 1200 },
    ]);
  });

  it("uses valid word intervals instead of the whole event duration", () => {
    const events: SessionEvent[] = [
      speech({
        t: 10_000,
        speaker: "them",
        durationMs: 3000,
        voiceId: "them:1",
        words: [
          { w: "a", s: 0, e: 400 },
          { w: "b", s: 2600, e: 3000 },
          { w: "invalid", s: 300, e: 300 },
        ],
      }),
    ];
    const spans = [
      { startMs: 0, endMs: 400, clusterId: 0 },
      { startMs: 400, endMs: 2600, clusterId: 1 },
      { startMs: 2600, endMs: 3000, clusterId: 0 },
    ];
    const result = alignOfflineSpansToEvents({
      channel: "them",
      partStartedAt: 10_000,
      events,
      spans,
    });
    // Speaker_0 owns both spoken word intervals (800 ms total); the long middle span is silence.
    expect(result.alignments).toEqual([
      { key: "10000:them", clusterId: 0, voiceId: "them:1", overlapMs: 800 },
    ]);
    expect(Object.fromEntries(result.clusterToVoiceId)).toEqual({ 0: "them:1", 1: "them:2" });
  });

  it("defaults the event duration to 2000 ms when durationMs is absent", () => {
    const event = speech({ t: 10_500, speaker: "them", voiceId: "them:1" });
    const spans = [
      { startMs: 0, endMs: 1000, clusterId: 0 },
      { startMs: 1000, endMs: 2500, clusterId: 1 },
    ];
    const result = alignOfflineSpansToEvents({
      channel: "them",
      partStartedAt: 10_000,
      events: [event],
      spans,
    });
    // Interval is [500, 2500): 500 ms with cluster 0, 1500 ms with cluster 1.
    expect(result.alignments[0]).toMatchObject({ clusterId: 1, overlapMs: 1500 });
  });

  it("excludes echo, other-channel, non-speech and zero-overlap events", () => {
    const events: SessionEvent[] = [
      speech({ t: 10_000, speaker: "them", durationMs: 1000, voiceId: "them:1" }),
      speech({ t: 10_000, speaker: "them", durationMs: 1000, echo: true, voiceId: "them:1" }),
      speech({ t: 10_000, speaker: "me", durationMs: 1000, voiceId: "me:1" }),
      { t: 10_000, kind: "screen", imageRef: "shot.png" },
      speech({ t: 50_000, speaker: "them", durationMs: 1000, voiceId: "them:2" }),
    ];
    const spans = [{ startMs: 0, endMs: 1000, clusterId: 0 }];
    const result = alignOfflineSpansToEvents({
      channel: "them",
      partStartedAt: 10_000,
      events,
      spans,
    });
    expect(result.alignments.map((a) => a.key)).toEqual(["10000:them"]);
    expect(result.refined).toEqual({ "10000:them": "them:1" });
    // The out-of-range them:2 has zero overlap and never steals the match.
    expect(Object.fromEntries(result.clusterToVoiceId)).toEqual({ 0: "them:1" });
  });

  it("breaks dominant-cluster ties by lower clusterId", () => {
    const events: SessionEvent[] = [
      speech({ t: 10_000, speaker: "them", durationMs: 1000, voiceId: "them:1" }),
    ];
    const spans = [
      { startMs: 0, endMs: 500, clusterId: 3 },
      { startMs: 500, endMs: 1000, clusterId: 1 },
    ];
    const result = alignOfflineSpansToEvents({
      channel: "them",
      partStartedAt: 10_000,
      events,
      spans,
    });
    expect(result.alignments[0]).toMatchObject({ clusterId: 1, overlapMs: 500, voiceId: "them:1" });
    expect(result.clusterToVoiceId.get(3)).toBe("them:2");
  });

  it("allocates fresh IDs above existing and reserved voice IDs", () => {
    const events: SessionEvent[] = [
      speech({ t: 10_000, speaker: "them", durationMs: 1000, voiceId: "them:1" }),
      speech({ t: 12_000, speaker: "them", durationMs: 1000 }),
    ];
    const spans = [
      { startMs: 0, endMs: 1000, clusterId: 0 },
      { startMs: 2000, endMs: 3000, clusterId: 1 },
    ];
    const result = alignOfflineSpansToEvents({
      channel: "them",
      partStartedAt: 10_000,
      events,
      spans,
      existingLiveVoiceIds: ["them:2", "me:5"] as VoiceId[],
      reservedVoiceIds: ["them:3", "me:8"] as VoiceId[],
    });
    // cluster 0 matches them:1; cluster 1 is unmatched and takes them:4 (max used/reserved on them = 3).
    expect(Object.fromEntries(result.clusterToVoiceId)).toEqual({ 0: "them:1", 1: "them:4" });
    expect(result.refined).toEqual({ "10000:them": "them:1", "12000:them": "them:4" });
  });

  it("attributes events with no live voice ID but ignores cross-channel IDs for matching", () => {
    const events: SessionEvent[] = [
      speech({ t: 10_000, speaker: "them", durationMs: 1000 }),
      speech({ t: 12_000, speaker: "them", durationMs: 1000, voiceId: "me:3" }),
    ];
    const spans = [
      { startMs: 0, endMs: 1000, clusterId: 0 },
      { startMs: 2000, endMs: 3000, clusterId: 1 },
    ];
    const result = alignOfflineSpansToEvents({
      channel: "them",
      partStartedAt: 10_000,
      events,
      spans,
    });
    // No usable them-channel live voices: clusters get them:1 and them:2; me:3 is ignored.
    expect(Object.fromEntries(result.clusterToVoiceId)).toEqual({ 0: "them:1", 1: "them:2" });
    expect(result.refined).toEqual({ "10000:them": "them:1", "12000:them": "them:2" });
  });

  it("returns empty results when there are no spans or no overlap", () => {
    const events: SessionEvent[] = [
      speech({ t: 10_000, speaker: "them", durationMs: 1000, voiceId: "them:1" }),
    ];
    const noSpans = alignOfflineSpansToEvents({
      channel: "them",
      partStartedAt: 10_000,
      events,
      spans: [],
    });
    expect(noSpans.alignments).toEqual([]);
    expect(noSpans.refined).toEqual({});
    expect(noSpans.clusterToVoiceId.size).toBe(0);

    const noOverlap = alignOfflineSpansToEvents({
      channel: "them",
      partStartedAt: 10_000,
      events,
      spans: [{ startMs: 5000, endMs: 6000, clusterId: 0 }],
    });
    expect(noOverlap.alignments).toEqual([]);
    expect(noOverlap.refined).toEqual({});
    // live them:1 is taken, so the unmatched offline cluster gets them:2.
    expect(Object.fromEntries(noOverlap.clusterToVoiceId)).toEqual({ 0: "them:2" });
  });

  it("sums overlaps across events when matching an offline cluster to a live voice", () => {
    const events: SessionEvent[] = [
      speech({ t: 10_000, speaker: "them", durationMs: 1000, voiceId: "them:1" }),
      speech({ t: 11_000, speaker: "them", durationMs: 1000, voiceId: "them:2" }),
      speech({ t: 12_000, speaker: "them", durationMs: 1000, voiceId: "them:2" }),
    ];
    const spans = [
      { startMs: 0, endMs: 1000, clusterId: 0 },
      { startMs: 1000, endMs: 3000, clusterId: 1 },
    ];
    const result = alignOfflineSpansToEvents({
      channel: "them",
      partStartedAt: 10_000,
      events,
      spans,
    });
    // cluster 0 overlaps them:1 1000 ms and them:2 0 ms; cluster 1 overlaps them:2 2000 ms.
    expect(Object.fromEntries(result.clusterToVoiceId)).toEqual({ 1: "them:2", 0: "them:1" });
    expect(result.refined).toEqual({
      "10000:them": "them:1",
      "11000:them": "them:2",
      "12000:them": "them:2",
    });
  });
});
