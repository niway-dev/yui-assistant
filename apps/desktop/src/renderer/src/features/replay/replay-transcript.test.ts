import { describe, expect, it } from "vitest";
import {
  emptySessionReview,
  emptySessionSpeakers,
  type SessionEvent,
  type SessionSpeakers,
} from "@shared/types";
import {
  activeSegmentAt,
  askMarkersFromEvents,
  karaokeParts,
  formatBytes,
  formatClock,
  needsReview,
  segmentBefore,
  segmentsFromEvents,
  splitAtWord,
  suspectReason,
  suspectSegment,
  toSrt,
  toTxt,
  toVtt,
  turnsOf,
  wordIndexAt,
  type ReplaySegment,
} from "./replay-transcript";

const T0 = 1_700_000_000_000;
const LABELS = { me: "Me", them: "Them" } as const;

function speech(
  atMs: number,
  speaker: "me" | "them",
  text: string,
  extra: {
    durationMs?: number;
    echo?: true;
    confidence?: number;
    words?: unknown;
    voiceId?: string;
  } = {},
): SessionEvent {
  return { t: T0 + atMs, kind: "speech", speaker, text, ...extra } as SessionEvent;
}

function seg(
  startMs: number,
  endMs: number,
  track: "me" | "them" = "me",
  over: Partial<ReplaySegment> = {},
): ReplaySegment {
  return {
    key: `${startMs}:${track}`,
    track,
    startMs,
    endMs,
    text: "hello there",
    flagged: false,
    suspect: false,
    suspectReason: null,
    echo: false,
    voiceId: `${track}:1`,
    speakerLabel: track === "me" ? "Me" : "Them",
    speakerColorIndex: 0,
    isSpeakerOverridden: false,
    ...over,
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

  it("resolves speaker labels, voice ids, color slots and manual overrides from speakers.json", () => {
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "Ana", colorIndex: 3 } },
      overrides: { [`${T0 + 5_000}:them`]: "them:2" },
    };
    const segments = segmentsFromEvents(
      [
        speech(1_000, "them", "first", { voiceId: "them:1" }),
        speech(5_000, "them", "second", { voiceId: "them:1" }),
        speech(9_000, "them", "unattributed", { voiceId: "them:2" }),
        speech(13_000, "them", "unknown"),
      ],
      T0,
      emptySessionReview(),
      speakers,
    );
    expect(segments.map((segment) => segment.speakerLabel)).toEqual([
      "Ana",
      "Speaker 2",
      "Speaker 2",
      "Them",
    ]);
    expect(segments.map((segment) => segment.voiceId)).toEqual([
      "them:1",
      "them:2",
      "them:2",
      null,
    ]);
    expect(segments[0]).toMatchObject({ speakerColorIndex: 3, isSpeakerOverridden: false });
    expect(segments[1]).toMatchObject({ isSpeakerOverridden: true });
    expect(segments[2]!.isSpeakerOverridden).toBe(false);
  });

  it("keeps unknown voices as null once a channel has two voices, never folding them into :1", () => {
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "Ana" } },
    };
    const segments = segmentsFromEvents(
      [
        speech(1_000, "them", "ana", { voiceId: "them:1" }),
        speech(5_000, "them", "other", { voiceId: "them:2" }),
        speech(9_000, "them", "unattributed"),
      ],
      T0,
      emptySessionReview(),
      speakers,
    );
    expect(segments[2]).toMatchObject({
      voiceId: null,
      speakerLabel: "Them",
      isSpeakerOverridden: false,
    });
    expect(segments[2]!.isSpeakerOverridden).toBe(false);
  });

  it("still uses the channel default on a one-voice channel and localizes labels with copy", () => {
    const [first] = segmentsFromEvents(
      [speech(1_000, "them", "hola", { voiceId: "them:1" })],
      T0,
      emptySessionReview(),
      emptySessionSpeakers(),
      { them: "Ellos", numbered: (n) => `Persona ${n}` },
    );
    expect(first).toMatchObject({ voiceId: "them:1", speakerLabel: "Ellos" });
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

  it("splits turns by voice inside one channel, and merges voices after a merge", () => {
    const segments = [
      seg(0, 1, "them", { voiceId: "them:1", speakerLabel: "Ana" }),
      seg(2, 3, "them", { voiceId: "them:2", speakerLabel: "Speaker 2" }),
      seg(4, 5, "them", { voiceId: "them:1", speakerLabel: "Ana" }),
    ];
    expect(turnsOf(segments).map((turn) => [turn.track, turn.voiceId, turn.speakerLabel])).toEqual([
      ["them", "them:1", "Ana"],
      ["them", "them:2", "Speaker 2"],
      ["them", "them:1", "Ana"],
    ]);
    const merged = [
      seg(0, 1, "them", { voiceId: "them:1", speakerLabel: "Ana" }),
      seg(2, 3, "them", { voiceId: "them:1", speakerLabel: "Ana" }),
    ];
    expect(turnsOf(merged)).toHaveLength(1);
    expect(turnsOf(merged)[0]!.segments).toHaveLength(2);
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

  it("uses the resolved speaker label in every export format", () => {
    const named = [
      { ...seg(65_000, 67_500, "them"), speakerLabel: "Ana", text: "Ready" },
      { ...seg(70_000, 72_000, "them"), speakerLabel: "Speaker 2", text: "On it" },
    ];
    expect(toTxt(named)).toBe("[1:05] Ana: Ready\n[1:10] Speaker 2: On it\n");
    expect(toSrt(named)).toContain("Ana: Ready");
    expect(toVtt(named)).toContain("<v Speaker 2>On it");
  });

  it("escapes <, > and & in WebVTT speaker names so voice tags stay valid", () => {
    const named = [{ ...seg(0, 1_000, "them"), speakerLabel: "A > B & <C>", text: "hello" }];
    expect(toVtt(named)).toContain("<v A &gt; B &amp; &lt;C&gt;>hello");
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

describe("Review by stored confidence", () => {
  const base = { startMs: 0, endMs: 2_000, text: "the the the rate holds", echo: false };

  it("flags a segment whose stored confidence is under 0.6, and says it was low confidence", () => {
    expect(suspectReason({ ...base, text: "fine words here", confidence: 0.59 })).toBe(
      "low-confidence",
    );
    expect(suspectSegment({ ...base, text: "fine words here", confidence: 0.6 })).toBe(false);
  });

  it("trusts a confident segment over the text heuristic, so a real 'the the the' is not flagged", () => {
    expect(suspectSegment({ ...base, confidence: 0.95 })).toBe(false);
  });

  it("falls back to the text heuristic when the event stored no confidence", () => {
    expect(suspectReason(base)).toBe("garbled");
    expect(suspectReason({ ...base, text: "fine words here" })).toBeNull();
  });

  it("still flags an echo-flagged mic turn, however confident", () => {
    expect(suspectReason({ ...base, echo: true, confidence: 0.99 })).toBe("echo");
  });

  it("reads confidence off the stored event and feeds the Flagged count", () => {
    const segments = segmentsFromEvents(
      [
        speech(0, "them", "clear", { confidence: 0.9 }),
        speech(3_000, "me", "mumbled", { confidence: 0.3 }),
        speech(6_000, "me", "the the the old call"),
      ],
      T0,
      emptySessionReview(),
    );
    expect(segments.map((s) => s.suspectReason)).toEqual([null, "low-confidence", "garbled"]);
    expect(segments.filter(needsReview)).toHaveLength(2);
    expect(segments[1]!.confidence).toBe(0.3);
  });

  it("ignores a malformed stored confidence instead of flagging on it", () => {
    const [segment] = segmentsFromEvents(
      [speech(0, "them", "fine words", { confidence: 7 })],
      T0,
      emptySessionReview(),
    );
    expect(segment!.confidence).toBeUndefined();
    expect(segment!.suspect).toBe(false);
  });
});

describe("word times on the replay timeline", () => {
  const words = [
    { text: "one", startMs: 1_000, endMs: 1_200 },
    { text: "two", startMs: 1_200, endMs: 1_500 },
    { text: "three", startMs: 1_700, endMs: 2_000 },
  ];

  it("finds the word whose [start, end) holds the playhead", () => {
    expect(wordIndexAt(words, 1_000)).toBe(0);
    expect(wordIndexAt(words, 1_199)).toBe(0);
    expect(wordIndexAt(words, 1_200)).toBe(1);
    expect(wordIndexAt(words, 1_999)).toBe(2);
  });

  it("finds no word before the first, in a pause, or at the end", () => {
    expect(wordIndexAt(words, 999)).toBe(-1);
    expect(wordIndexAt(words, 1_600)).toBe(-1);
    expect(wordIndexAt(words, 2_000)).toBe(-1);
    expect(wordIndexAt([], 0)).toBe(-1);
  });

  it("finds the right word in a long turn (binary search, not a scan from the start)", () => {
    const many = Array.from({ length: 1_000 }, (_, i) => ({
      text: `w${i}`,
      startMs: i * 100,
      endMs: i * 100 + 100,
    }));
    expect(wordIndexAt(many, 73_450)).toBe(734);
  });

  it("puts stored {w, s, e} offsets on the session clock, relative to the event's t", () => {
    const [segment] = segmentsFromEvents(
      [
        speech(5_000, "them", "hi there", {
          durationMs: 1_000,
          words: [
            { w: "hi", s: 100, e: 400 },
            { w: "there", s: 400, e: 1_000 },
          ],
        }),
      ],
      T0,
      emptySessionReview(),
    );
    expect(segment!.words).toEqual([
      { text: "hi", startMs: 5_100, endMs: 5_400 },
      { text: "there", startMs: 5_400, endMs: 6_000 },
    ]);
  });

  it("drops a malformed word list rather than highlighting the wrong word", () => {
    const [segment] = segmentsFromEvents(
      [
        speech(0, "them", "a b", {
          words: [
            { w: "a", s: 0, e: 100 },
            { w: "b", s: "x" },
          ],
        }),
      ],
      T0,
      emptySessionReview(),
    );
    expect(segment!.words).toBeUndefined();
  });
});

describe("karaokeParts", () => {
  const timed: ReplaySegment = {
    ...seg(1_000, 3_000),
    text: "one two three",
    words: [
      { text: "one", startMs: 1_000, endMs: 1_200 },
      { text: "two", startMs: 1_200, endMs: 2_600 },
      { text: "three", startMs: 2_600, endMs: 3_000 },
    ],
  };

  it("highlights the word being spoken by its own time, not by the elapsed fraction", () => {
    // At 1.3 s the fraction split would say "one" (15% of the line); the
    // stored times say "two", which runs from 1.2 s to 2.6 s.
    expect(karaokeParts(timed, 1_300)).toEqual({ before: "one ", word: "two", after: " three" });
    expect(splitAtWord("one two three", 0.15).word).toBe("one");
  });

  it("highlights nothing in a pause between words", () => {
    const paused = {
      ...timed,
      words: [
        { text: "one", startMs: 1_000, endMs: 1_200 },
        { text: "two", startMs: 1_500, endMs: 2_600 },
        { text: "three", startMs: 2_600, endMs: 3_000 },
      ],
    };
    expect(karaokeParts(paused, 1_300)).toEqual({ before: "one two three", word: "", after: "" });
  });

  it("falls back to the elapsed fraction without stored words, or after an edit", () => {
    const { words: _words, ...untimed } = timed;
    expect(karaokeParts(untimed, 2_900).word).toBe("three");
    const edited = { ...timed, editedText: "uno dos tres cuatro" };
    expect(karaokeParts(edited, 1_300)).toEqual(splitAtWord("uno dos tres cuatro", 0.15));
  });
});
