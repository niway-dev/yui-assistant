import { describe, expect, it } from "vitest";
import { emptySessionReview, type SessionEvent } from "@shared/types";
import {
  activeSegmentAt,
  askMarkersFromEvents,
  formatBytes,
  formatClock,
  needsReview,
  segmentBefore,
  segmentsFromEvents,
  splitAtWord,
  suspectSegment,
  toSrt,
  toTxt,
  toVtt,
  turnsOf,
  type ReplaySegment,
} from "./replay-transcript";

const T0 = 1_700_000_000_000;
const LABELS = { me: "Me", them: "Them" } as const;

function speech(
  atMs: number,
  speaker: "me" | "them",
  text: string,
  extra: { durationMs?: number; echo?: true } = {},
): SessionEvent {
  return { t: T0 + atMs, kind: "speech", speaker, text, ...extra } as SessionEvent;
}

function seg(startMs: number, endMs: number, track: "me" | "them" = "me"): ReplaySegment {
  return {
    key: `${startMs}:${track}`,
    track,
    startMs,
    endMs,
    text: "hello there",
    flagged: false,
    suspect: false,
    echo: false,
  };
}

describe("segmentsFromEvents", () => {
  it("puts segments on the session clock (t − startedAt) so a click lands on the audio", () => {
    const [first] = segmentsFromEvents(
      [speech(5_000, "them", "hi", { durationMs: 1_500 })],
      T0,
      emptySessionReview(),
    );
    expect(first).toMatchObject({ startMs: 5_000, endMs: 6_500, track: "them", text: "hi" });
    expect(first!.key).toBe(`${T0 + 5_000}:them`);
  });

  it("gives an old event without durationMs a 2 s span instead of a zero-length one", () => {
    const [first] = segmentsFromEvents([speech(1_000, "me", "hi")], T0, emptySessionReview());
    expect(first!.endMs - first!.startMs).toBe(2_000);
  });

  it("sorts by start even when the log was appended out of order", () => {
    const segments = segmentsFromEvents(
      [speech(9_000, "me", "later"), speech(1_000, "them", "first")],
      T0,
      emptySessionReview(),
    );
    expect(segments.map((s) => s.text)).toEqual(["first", "later"]);
  });

  it("ignores everything that is not speech", () => {
    const events = [
      speech(1_000, "me", "said"),
      { t: T0 + 2_000, kind: "ask", question: "q", answer: "a" } as SessionEvent,
      { t: T0 + 3_000, kind: "gap", channel: "mic", durationMs: 100, reason: "paused" } as never,
    ];
    expect(segmentsFromEvents(events, T0, emptySessionReview())).toHaveLength(1);
  });

  it("folds in the review: flags and edits by key, the original text kept", () => {
    const key = `${T0 + 1_000}:me`;
    const [first] = segmentsFromEvents([speech(1_000, "me", "helo")], T0, {
      version: 1,
      flagged: { [key]: true },
      edits: { [key]: "hello" },
    });
    expect(first).toMatchObject({ text: "helo", editedText: "hello", flagged: true });
  });
});

describe("suspectSegment (Review heuristic)", () => {
  const base = { startMs: 0, endMs: 2_000, text: "a perfectly normal line", echo: false };

  it("passes an ordinary line", () => {
    expect(suspectSegment(base)).toBe(false);
  });

  it("flags more than three words in under 400 ms", () => {
    expect(suspectSegment({ ...base, endMs: 300, text: "one two three four" })).toBe(true);
    expect(suspectSegment({ ...base, endMs: 300, text: "one two three" })).toBe(false);
  });

  it("flags a word repeated three times in a row, ignoring case and punctuation", () => {
    expect(suspectSegment({ ...base, text: "and the The, the end" })).toBe(true);
    expect(suspectSegment({ ...base, text: "the cat the cat the" })).toBe(false);
  });

  it("flags an echo-flagged mic turn", () => {
    expect(suspectSegment({ ...base, echo: true })).toBe(true);
  });

  it("counts a person's flag and a suspect line under needsReview", () => {
    expect(needsReview({ ...seg(0, 1), flagged: true })).toBe(true);
    expect(needsReview({ ...seg(0, 1), suspect: true })).toBe(true);
    expect(needsReview(seg(0, 1))).toBe(false);
  });
});

describe("turns and the active segment", () => {
  it("groups consecutive same-speaker segments into one turn", () => {
    const turns = turnsOf([seg(0, 1, "me"), seg(2, 3, "me"), seg(4, 5, "them"), seg(6, 7, "me")]);
    expect(turns.map((turn) => [turn.track, turn.segments.length])).toEqual([
      ["me", 2],
      ["them", 1],
      ["me", 1],
    ]);
  });

  it("finds the playing segment, and none in a silence", () => {
    const segments = [seg(0, 1_000), seg(2_000, 3_000), seg(5_000, 6_000)];
    expect(activeSegmentAt(segments, 2_500)?.startMs).toBe(2_000);
    expect(activeSegmentAt(segments, 4_000)).toBeNull();
    expect(activeSegmentAt(segments, -5)).toBeNull();
    expect(activeSegmentAt(segments, 6_000)).toBeNull();
  });

  it("keeps a long segment active while a short one inside it has ended (overlapping voices)", () => {
    const segments = [seg(0, 10_000, "them"), seg(1_000, 2_000, "me")];
    expect(activeSegmentAt(segments, 1_500)?.track).toBe("me");
    expect(activeSegmentAt(segments, 5_000)?.track).toBe("them");
  });

  it("names the segment an answer followed", () => {
    const segments = [seg(0, 1_000), seg(2_000, 3_000)];
    expect(segmentBefore(segments, 2_500)?.startMs).toBe(2_000);
    expect(segmentBefore(segments, -1)).toBeNull();
  });
});

describe("askMarkersFromEvents", () => {
  it("places each ask on the session clock", () => {
    const markers = askMarkersFromEvents(
      [{ t: T0 + 780_000, kind: "ask", question: null, answer: "Say yes." } as SessionEvent],
      T0,
    );
    expect(markers).toEqual([
      { key: `ask-${T0 + 780_000}`, atMs: 780_000, question: null, answer: "Say yes." },
    ]);
  });
});

describe("word highlight", () => {
  it("advances by the elapsed fraction of the segment", () => {
    expect(splitAtWord("one two three four", 0)).toEqual({
      before: "",
      word: "one",
      after: " two three four",
    });
    expect(splitAtWord("one two three four", 0.6)).toEqual({
      before: "one two ",
      word: "three",
      after: " four",
    });
    expect(splitAtWord("one two", 1).word).toBe("two");
  });
});

describe("transcript export", () => {
  const segments: ReplaySegment[] = [
    { ...seg(65_000, 67_500, "them"), text: "Shall we start?" },
    { ...seg(3_725_250, 3_727_000, "me"), text: "helo <all>", editedText: "Hello <all> & co" },
  ];

  it("writes .txt as [m:ss] Speaker: text, with the correction instead of the original", () => {
    expect(toTxt(segments, LABELS)).toBe(
      "[1:05] Them: Shall we start?\n[1:02:05] Me: Hello <all> & co\n",
    );
  });

  it("writes valid SubRip cues (comma milliseconds, numbered, blank-line separated)", () => {
    expect(toSrt(segments, LABELS)).toBe(
      "1\n00:01:05,000 --> 00:01:07,500\nThem: Shall we start?\n\n" +
        "2\n01:02:05,250 --> 01:02:07,000\nMe: Hello <all> & co\n",
    );
  });

  it("writes WebVTT with a header, dot milliseconds, voice spans and escaped markup", () => {
    expect(toVtt(segments, LABELS)).toBe(
      "WEBVTT\n\n00:01:05.000 --> 00:01:07.500\n<v Them>Shall we start?\n\n" +
        "01:02:05.250 --> 01:02:07.000\n<v Me>Hello &lt;all&gt; &amp; co\n",
    );
  });

  it("keeps a multi-line edit on one cue line", () => {
    const edited = [{ ...seg(0, 1_000), editedText: "two\nlines" }];
    expect(toTxt(edited, LABELS)).toBe("[0:00] Me: two lines\n");
  });
});

describe("formatting", () => {
  it("formats the clock as m:ss under an hour and h:mm:ss from one", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(754_900)).toBe("12:34");
    expect(formatClock(3_600_000)).toBe("1:00:00");
  });

  it("names the audio size the way a person reads it", () => {
    expect(formatBytes(29_400_000, "en")).toBe("29 MB");
    expect(formatBytes(1_240_000_000, "en")).toBe("1.2 GB");
    expect(formatBytes(850_000, "en")).toBe("850 KB");
  });
});
