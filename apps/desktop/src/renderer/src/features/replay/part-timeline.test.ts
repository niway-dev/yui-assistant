import { describe, expect, it } from "vitest";
import type { CallAudioPart } from "@shared/types";
import {
  combinedPart,
  concatPeaks,
  partSeparators,
  remapMarkers,
  remapSegments,
  timelineFromAudio,
  timelineFromCall,
  timelinePartAt,
  toTimelineMs,
} from "./part-timeline";
import type { ReplaySegment } from "./replay-transcript";

const BOTH = [
  { track: "me" as const, source: "mic" as const, device: null },
  { track: "them" as const, source: "system" as const, device: null },
];

function part(index: number, startedAt: number, durationMs: number, tracks = BOTH): CallAudioPart {
  return {
    index,
    startedAt,
    durationMs,
    tracks,
    gaps: [],
    bytes: 100,
    audioBytes: 80,
    peaksBytes: 20,
  };
}

// Part 1 from 1 000 000 for 60 s; part 2 resumed an hour later for 40 s.
const P1 = part(0, 1_000_000, 60_000);
const P2 = part(1, 4_600_000, 40_000);
const timeline = timelineFromAudio([P1, P2]);

function segment(startMs: number, key = String(startMs)): ReplaySegment {
  return {
    key,
    track: "them",
    startMs,
    endMs: startMs + 2_000,
    text: "x",
    flagged: false,
    suspect: false,
    suspectReason: null,
    echo: false,
    voiceId: "them:1",
    speakerLabel: "Them",
    speakerColorIndex: 0,
    isSpeakerOverridden: false,
  };
}

describe("the concatenated timeline", () => {
  it("lays parts end to end, so the hour between them is not on it", () => {
    expect(timeline.durationMs).toBe(100_000);
    expect(timeline.parts.map((p) => p.offsetMs)).toEqual([0, 60_000]);
    expect(partSeparators(timeline)).toEqual([{ index: 1, atMs: 60_000, startedAt: 4_600_000 }]);
  });

  it("maps an instant in part 2 to its offset plus its time into part 2", () => {
    expect(toTimelineMs(timeline, 1_030_000)).toBe(30_000);
    expect(toTimelineMs(timeline, 4_610_000)).toBe(70_000);
  });

  it("holds a line landing after part 1's audio stopped at part 1's end, never inside part 2", () => {
    expect(toTimelineMs(timeline, 1_000_000 + 65_000)).toBe(60_000);
  });

  it("finds the part and local time under a global position", () => {
    expect(timelinePartAt(timeline, 59_999)).toMatchObject({ position: 0, localMs: 59_999 });
    expect(timelinePartAt(timeline, 60_000)).toMatchObject({ position: 1, localMs: 0 });
  });

  it("moves segments and markers of a two-part call onto the global timeline, keeping their length", () => {
    const callStartedAt = 1_000_000;
    const segments = remapSegments(
      [segment(10_000, "a"), segment(3_610_000, "b")],
      callStartedAt,
      timeline,
    );
    expect(segments.map((s) => [s.key, s.startMs, s.endMs])).toEqual([
      ["a", 10_000, 12_000],
      ["b", 70_000, 72_000],
    ]);
    const markers = remapMarkers(
      [{ key: "ask", atMs: 3_605_000, question: null, answer: "" }],
      callStartedAt,
      timeline,
    );
    expect(markers[0]?.atMs).toBe(65_000);
  });

  it("moves a segment's words with it and keeps its confidence and suspect reason", () => {
    const callStartedAt = 1_000_000;
    const later: ReplaySegment = {
      ...segment(3_610_000, "b"),
      confidence: 0.42,
      suspect: true,
      suspectReason: "low-confidence",
      words: [
        { text: "back", startMs: 3_610_000, endMs: 3_610_400 },
        { text: "again", startMs: 3_610_500, endMs: 3_611_200 },
      ],
    };
    const [moved] = remapSegments([later], callStartedAt, timeline);
    expect(moved).toMatchObject({
      startMs: 70_000,
      endMs: 72_000,
      confidence: 0.42,
      suspect: true,
      suspectReason: "low-confidence",
      words: [
        { text: "back", startMs: 70_000, endMs: 70_400 },
        { text: "again", startMs: 70_500, endMs: 71_200 },
      ],
    });
  });

  it("leaves a one-part call exactly as phase 1 placed it", () => {
    const one = timelineFromAudio([P1]);
    const segments = [segment(90_000)];
    expect(remapSegments(segments, 1_000_000, one)).toBe(segments);
    expect(partSeparators(one)).toEqual([]);
  });

  it("builds a call without audio from its parts by the wall clock", () => {
    const fromCall = timelineFromCall({
      startedAt: 0,
      endedAt: 50_000,
      parts: [
        { index: 0, startedAt: 0, endedAt: 10_000 },
        { index: 1, startedAt: 40_000, endedAt: 50_000 },
      ],
    });
    expect(fromCall.durationMs).toBe(20_000);
    expect(partSeparators(fromCall)[0]?.atMs).toBe(10_000);
  });
});

describe("combinedPart / concatPeaks", () => {
  it("sums durations and sizes and moves part 2's gaps by its offset", () => {
    const withGap = {
      ...P2,
      gaps: [{ track: null, startMs: 1_000, endMs: 2_000, reason: "paused" as const }],
    };
    const combined = combinedPart([P1, withGap]);
    expect(combined).toMatchObject({ durationMs: 100_000, bytes: 200, peaksBytes: 40 });
    expect(combined?.gaps).toEqual([
      { track: null, startMs: 61_000, endMs: 62_000, reason: "paused" },
    ]);
  });

  it("marks a track one part did not record as not captured over that part", () => {
    const micOnly = part(1, 4_600_000, 40_000, [BOTH[0]!]);
    const combined = combinedPart([P1, micOnly]);
    expect(combined?.tracks.map((t) => t.track)).toEqual(["me", "them"]);
    expect(combined?.gaps).toEqual([
      { track: "them", startMs: 60_000, endMs: 100_000, reason: "not-captured" },
    ]);
  });

  it("returns the one part itself for a one-part call", () => {
    expect(combinedPart([P1])).toBe(P1);
  });

  it("lays peaks end to end in the combined layout, padding a short part with silence", () => {
    const a = part(0, 0, 40); // 2 windows, 2 tracks
    const b = part(1, 100, 60, [BOTH[1]!]); // 3 windows, them only
    const peaks = concatPeaks([a, b], [Int8Array.from([1, 2, 3, 4]), Int8Array.from([9, 8])]);
    // rows: a0(me 1, them 2) a1(3, 4) b0(me 0, them 9) b1(0, 8) b2(0, 0 padded)
    expect([...(peaks ?? [])]).toEqual([1, 2, 3, 4, 0, 9, 0, 8, 0, 0]);
  });
});
