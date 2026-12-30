import { describe, expect, it } from "vitest";
import {
  BOUNDED_TRANSCRIPT_DEFAULTS,
  TURN_TRUNCATION_MARKER,
  buildBoundedTranscript,
  formatClock,
  mergeTurns,
} from "./bounded-transcript";
import type { SessionEvent, VoiceId } from "./session-context";
import { emptySessionSpeakers, formatSpeakerPromptLabel, type SessionSpeakers } from "./speakers";

const T0 = Date.UTC(2026, 8, 11, 10, 0, 0);
const speech = (t: number, speaker: "me" | "them", text: string, echo?: true): SessionEvent => ({
  kind: "speech",
  t,
  speaker,
  text,
  ...(echo ? { echo } : {}),
});
const voiced = (
  t: number,
  speaker: "me" | "them",
  text: string,
  voiceId: VoiceId,
): SessionEvent => ({
  kind: "speech",
  t,
  speaker,
  text,
  voiceId,
});
const fallbackVoice = (speaker: "me" | "them") => ({
  voiceId: `${speaker}:1`,
  channel: speaker,
  customName: null,
  speakerNumber: null,
  colorIndex: 0,
});
const speakersWith = (partial: Partial<SessionSpeakers> = {}): SessionSpeakers => ({
  ...emptySessionSpeakers(),
  ...partial,
});
const opts = { ...BOUNDED_TRANSCRIPT_DEFAULTS, cutoffMs: null };

describe("mergeTurns", () => {
  it("merges consecutive same-speaker speech into one turn and keeps chronological order", () => {
    const turns = mergeTurns(
      [
        speech(T0 + 2000, "them", "world"),
        speech(T0, "them", "hello"),
        speech(T0 + 4000, "me", "hi"),
      ],
      null,
    );
    expect(turns).toEqual([
      {
        speaker: "them",
        voiceId: "them:1",
        resolvedSpeaker: fallbackVoice("them"),
        text: "hello world",
        startMs: T0,
        endMs: T0 + 2000,
      },
      {
        speaker: "me",
        voiceId: "me:1",
        resolvedSpeaker: fallbackVoice("me"),
        text: "hi",
        startMs: T0 + 4000,
        endMs: T0 + 4000,
      },
    ]);
  });

  it("drops echo, non-speech, and speech after the cutoff", () => {
    const turns = mergeTurns(
      [
        speech(T0, "me", "kept"),
        speech(T0 + 1000, "me", "echoed", true),
        { kind: "screen", t: T0 + 1500, imageRef: "screenshots/x.png" },
        speech(T0 + 5000, "them", "too late"),
      ],
      T0 + 4000,
    );
    expect(turns).toEqual([
      {
        speaker: "me",
        voiceId: "me:1",
        resolvedSpeaker: fallbackVoice("me"),
        text: "kept",
        startMs: T0,
        endMs: T0,
      },
    ]);
  });
});

describe("buildBoundedTranscript", () => {
  it("renders an empty log as the placeholder", () => {
    expect(buildBoundedTranscript([], opts)).toEqual({
      text: "(nothing captured yet in this session)",
      includedTurns: 0,
      omittedTurns: 0,
      coverageStartMs: null,
    });
  });

  it("renders one line per turn and marks the last focusTurns turns", () => {
    const events = [
      speech(T0, "them", "one"),
      speech(T0 + 1000, "me", "two"),
      speech(T0 + 2000, "them", "three"),
      speech(T0 + 3000, "me", "four"),
    ];
    const result = buildBoundedTranscript(events, { ...opts, focusTurns: 2 });
    expect(result.text).toBe("them: one\nme: two\n--- most recent ---\nthem: three\nme: four");
    expect(result.includedTurns).toBe(4);
    expect(result.coverageStartMs).toBe(T0);
  });

  it("keeps only turns inside the time window and reports the omitted count", () => {
    const events = [
      speech(T0, "them", "old"),
      speech(T0 + 20 * 60_000, "me", "recent"),
      speech(T0 + 21 * 60_000, "them", "latest"),
    ];
    const result = buildBoundedTranscript(events, { ...opts, windowMs: 5 * 60_000, focusTurns: 1 });
    expect(result.omittedTurns).toBe(1);
    expect(result.text).toBe(
      `(earlier conversation omitted: 1 turns before ${formatClock(T0 + 20 * 60_000)})\nme: recent\n--- most recent ---\nthem: latest`,
    );
  });

  it("caps by maxTurns and then by maxChars, trimming from the front", () => {
    const events = Array.from({ length: 10 }, (_, i) =>
      speech(T0 + i * 1000, i % 2 === 0 ? "them" : "me", `turn-${i} ${"x".repeat(30)}`),
    );
    const byTurns = buildBoundedTranscript(events, { ...opts, maxTurns: 3, focusTurns: 0 });
    expect(byTurns.includedTurns).toBe(3);
    expect(byTurns.text).toContain("turn-9");
    expect(byTurns.text).not.toContain("turn-6 ");

    const byChars = buildBoundedTranscript(events, { ...opts, maxChars: 120, focusTurns: 0 });
    expect(byChars.includedTurns).toBeLessThan(10);
    expect(byChars.text.length).toBeLessThanOrEqual(120 + 80); // the omitted line is added after trimming
    expect(byChars.text).toContain("turn-9");
  });

  /**
   * A single uninterrupted speaker merges into one turn (`mergeTurns`), and
   * the char-trim loop above only drops whole turns — guarded by
   * `turns.length > 1` — so it never fires when exactly one turn remains.
   * Without a front-truncation fallback that one turn's unbounded length
   * silently exceeds `maxChars`, exactly the unbounded-payload problem this
   * module exists to prevent.
   */
  it("truncates a single turn that alone exceeds maxChars, keeping the tail and marking the cut", () => {
    const longText = Array.from({ length: 500 }, (_, i) => `word${i}`).join(" ");
    const events: SessionEvent[] = [speech(T0, "them", longText)];

    const result = buildBoundedTranscript(events, { ...opts, maxChars: 200, focusTurns: 0 });

    expect(result.text.length).toBeLessThanOrEqual(200);
    expect(result.text).toContain(TURN_TRUNCATION_MARKER);
    expect(result.text.endsWith(longText.slice(-20))).toBe(true);
    // No whole turn was dropped — only this one turn's text was cut down.
    expect(result.omittedTurns).toBe(0);
    expect(result.includedTurns).toBe(1);
  });

  it("prepends a recap checkpoint and drops turns it already covers", () => {
    const events = [speech(T0, "them", "covered"), speech(T0 + 60_000, "me", "new")];
    const result = buildBoundedTranscript(events, {
      ...opts,
      focusTurns: 0,
      checkpoint: { text: "## Summary\nWe agreed on X.", coverageEndMs: T0 + 1000 },
    });
    expect(result.text).toBe(
      `## Earlier conversation (recap up to ${formatClock(T0 + 1000)})\n## Summary\nWe agreed on X.\n\nme: new`,
    );
    expect(result.includedTurns).toBe(1);
    expect(result.omittedTurns).toBe(0);
  });
});

describe("gap events in the model's transcript (ADR-0037)", () => {
  it("renders a gap as one line in turn order, and never merges speech across it", () => {
    const events: SessionEvent[] = [
      { t: 1_000, kind: "speech", speaker: "them", text: "First part.", durationMs: 1_000 },
      { t: 3_000, kind: "gap", channel: "system", durationMs: 12_000, reason: "engine-down" },
      { t: 16_000, kind: "speech", speaker: "them", text: "After the hole.", durationMs: 1_000 },
    ];
    const result = buildBoundedTranscript(events, {
      ...BOUNDED_TRANSCRIPT_DEFAULTS,
      cutoffMs: null,
      focusTurns: 0,
    });
    expect(result.text).toBe(
      ["them: First part.", "[gap: 12 s of them not transcribed]", "them: After the hole."].join(
        "\n",
      ),
    );
  });
});

describe("mergeTurns — turn boundaries in audio time (spec 2026-10-13, P13)", () => {
  it("ends a turn where its last event's audio ends, not where it starts", () => {
    const turns = mergeTurns(
      [
        { t: 1_000, kind: "speech", speaker: "them", text: "one", durationMs: 4_000 },
        { t: 6_000, kind: "speech", speaker: "them", text: "two", durationMs: 2_500 },
      ],
      null,
    );
    expect(turns).toEqual([
      {
        speaker: "them",
        voiceId: "them:1",
        resolvedSpeaker: fallbackVoice("them"),
        text: "one two",
        startMs: 1_000,
        endMs: 8_500,
      },
    ]);
  });

  it("starts a new turn when the same speaker resumes more than 30 s later", () => {
    const turns = mergeTurns(
      [
        { t: 0, kind: "speech", speaker: "me", text: "before", durationMs: 1_000 },
        { t: 32_000, kind: "speech", speaker: "me", text: "after", durationMs: 1_000 },
      ],
      null,
    );
    expect(turns.map((turn) => turn.text)).toEqual(["before", "after"]);
  });

  it("still merges the same speaker within 30 s", () => {
    const turns = mergeTurns(
      [
        { t: 0, kind: "speech", speaker: "me", text: "a", durationMs: 1_000 },
        { t: 30_000, kind: "speech", speaker: "me", text: "b" },
      ],
      null,
    );
    expect(turns).toHaveLength(1);
    expect(turns[0]!.endMs).toBe(30_000);
  });
});

describe("mergeTurns — speaker voices and labels", () => {
  it("splits turns on resolved voiceId and renders formatSpeakerPromptLabel labels", () => {
    const speakers = speakersWith({ labels: { "them:1": { name: "Ana" } } });
    const events = [
      voiced(T0, "them", "hello", "them:1"),
      voiced(T0 + 1_000, "them", "hi", "them:2"),
    ];
    const turns = mergeTurns(events, null, speakers);
    expect(turns).toHaveLength(2);
    expect(formatSpeakerPromptLabel(turns[0]!.resolvedSpeaker!)).toBe("them (Ana)");
    expect(formatSpeakerPromptLabel(turns[1]!.resolvedSpeaker!)).toBe("them (Speaker 2)");
    expect(buildBoundedTranscript(events, { ...opts, focusTurns: 0, speakers }).text).toBe(
      "them (Ana): hello\nthem (Speaker 2): hi",
    );
  });

  it("merges fragments of voices folded together by a merge map", () => {
    const speakers = speakersWith({ merges: { "them:3": "them:1" } });
    const turns = mergeTurns(
      [voiced(T0, "them", "one", "them:1"), voiced(T0 + 1_000, "them", "two", "them:3")],
      null,
      speakers,
    );
    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({ voiceId: "them:1", text: "one two" });
  });

  it("renders an unattributed segment on a multi-voice channel as plain Them and never merges it into a named voice", () => {
    const speakers = speakersWith({ labels: { "them:1": { name: "Ana" } } });
    const events = [
      voiced(T0, "them", "first", "them:1"),
      speech(T0 + 1_000, "them", "unknown"),
      voiced(T0 + 2_000, "them", "third", "them:1"),
      voiced(T0 + 3_000, "them", "other voice", "them:2"),
    ];
    const turns = mergeTurns(events, null, speakers);
    expect(turns).toHaveLength(4);
    expect(turns[1]!.voiceId).toBeNull();
    expect(turns[1]!.resolvedSpeaker).toMatchObject({
      voiceId: null,
      customName: null,
      speakerNumber: null,
    });
    expect(buildBoundedTranscript(events, { ...opts, focusTurns: 0, speakers }).text).toBe(
      [
        "them (Ana): first",
        "them: unknown",
        "them (Ana): third",
        "them (Speaker 2): other voice",
      ].join("\n"),
    );
  });

  it("stabilizes speaker numbers across cutoffMs by resolving voices on the full event list", () => {
    const events = [
      voiced(T0, "them", "before", "them:1"),
      voiced(T0 + 10_000, "them", "after", "them:2"),
    ];
    const turns = mergeTurns(events, T0 + 5_000, emptySessionSpeakers());
    expect(turns).toHaveLength(1);
    expect(formatSpeakerPromptLabel(turns[0]!.resolvedSpeaker!)).toBe("them (Speaker 1)");
  });
});
