import { describe, expect, it } from "vitest";
import type {
  AskEvent,
  ChecklistEvent,
  ScreenEvent,
  SessionEvent,
  SpeechEvent,
  VoiceId,
} from "./session-context";
import { emptySessionSpeakers, type SessionSpeakers } from "./speakers";
import {
  DEFAULT_SPEECH_HARD_SPAN_MS,
  DEFAULT_SPEECH_MERGE_WINDOW_MS,
  DEFAULT_SPEECH_SOFT_SPAN_MS,
  endsSentence,
  projectThread,
  type AskThreadRow,
  type SpeechThreadRow,
} from "./thread-view";

const speech = (
  t: number,
  speaker: SpeechEvent["speaker"],
  text: string,
  echo?: true,
): SpeechEvent => ({
  t,
  kind: "speech",
  speaker,
  text,
  ...(echo ? { echo } : {}),
});
const voiced = (
  t: number,
  speaker: SpeechEvent["speaker"],
  text: string,
  voiceId?: VoiceId,
): SpeechEvent => ({
  t,
  kind: "speech",
  speaker,
  text,
  ...(voiceId ? { voiceId } : {}),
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
const screen = (t: number, imageRef: string, caption?: string): ScreenEvent => ({
  t,
  kind: "screen",
  imageRef,
  ...(caption ? { caption } : {}),
});
const ask = (t: number, question: string | null, answer: string, imageRef?: string): AskEvent => ({
  t,
  kind: "ask",
  question,
  answer,
  ...(imageRef ? { imageRef } : {}),
});
const checklist = (t: number, itemId: string, status: string): ChecklistEvent => ({
  t,
  kind: "checklist",
  itemId,
  status,
});

describe("projectThread — empty input", () => {
  it("returns no rows for an empty event array", () => {
    expect(projectThread([])).toEqual([]);
  });
});

describe("projectThread — speech merging", () => {
  it("merges two adjacent same-speaker fragments within the 8s window", () => {
    const rows = projectThread([speech(0, "them", "Hello"), speech(2000, "them", "there")]);
    expect(rows).toEqual([
      {
        kind: "speech",
        speaker: "them",
        voiceId: "them:1",
        resolvedSpeaker: fallbackVoice("them"),
        text: "Hello there",
        startedAt: 0,
        endedAt: 2000,
      },
    ]);
  });

  it("merges exactly at the 8s boundary (inclusive)", () => {
    const rows = projectThread([
      speech(0, "them", "Hello"),
      speech(DEFAULT_SPEECH_MERGE_WINDOW_MS, "them", "there"),
    ]);
    expect(rows).toHaveLength(1);
  });

  it("does not merge past the 8s window", () => {
    const rows = projectThread([
      speech(0, "them", "Hello"),
      speech(DEFAULT_SPEECH_MERGE_WINDOW_MS + 1, "them", "there"),
    ]);
    expect(rows).toHaveLength(2);
  });

  it("does not merge fragments from different speakers", () => {
    const rows = projectThread([speech(0, "them", "Hello"), speech(1000, "me", "hi")]);
    expect(rows).toHaveLength(2);
    expect((rows[0] as SpeechThreadRow).speaker).toBe("them");
    expect((rows[1] as SpeechThreadRow).speaker).toBe("me");
  });

  it("does not merge across an echo-status change, even for the same speaker within the window", () => {
    const rows = projectThread([
      speech(0, "me", "and how was your day"),
      speech(1000, "me", "and how was your day", true),
    ]);
    expect(rows).toHaveLength(2);
    expect((rows[0] as SpeechThreadRow).echo).toBeUndefined();
    expect((rows[1] as SpeechThreadRow).echo).toBe(true);
  });

  it("merges three consecutive fragments into one row", () => {
    const rows = projectThread([
      speech(0, "them", "one"),
      speech(1000, "them", "two"),
      speech(2000, "them", "three"),
    ]);
    expect(rows).toEqual([
      {
        kind: "speech",
        speaker: "them",
        voiceId: "them:1",
        resolvedSpeaker: fallbackVoice("them"),
        text: "one two three",
        startedAt: 0,
        endedAt: 2000,
      },
    ]);
  });

  it("merging tracks the last SPEECH row specifically, looking past an intervening screenshot", () => {
    const rows = projectThread([
      speech(0, "them", "Hello"),
      screen(1000, "shot1"),
      speech(2000, "them", "there"),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      kind: "speech",
      speaker: "them",
      voiceId: "them:1",
      resolvedSpeaker: fallbackVoice("them"),
      text: "Hello there",
      startedAt: 0,
      endedAt: 2000,
    });
    expect(rows[1]).toMatchObject({ kind: "screen", imageRef: "shot1", t: 1000 });
  });

  it("merging tracks the last SPEECH row specifically, looking past an intervening checklist update", () => {
    const rows = projectThread([
      speech(0, "them", "Hello"),
      checklist(1000, "c1", "done"),
      speech(2000, "them", "there"),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      kind: "speech",
      speaker: "them",
      voiceId: "them:1",
      resolvedSpeaker: fallbackVoice("them"),
      text: "Hello there",
      startedAt: 0,
      endedAt: 2000,
    });
  });

  it("sorts unsorted input by t before merging", () => {
    const rows = projectThread([speech(2000, "them", "World"), speech(0, "them", "Hello")]);
    expect(rows).toEqual([
      {
        kind: "speech",
        speaker: "them",
        voiceId: "them:1",
        resolvedSpeaker: fallbackVoice("them"),
        text: "Hello World",
        startedAt: 0,
        endedAt: 2000,
      },
    ]);
  });

  it("respects a custom speechMergeWindowMs override", () => {
    const rows = projectThread([speech(0, "them", "Hello"), speech(2000, "them", "there")], {
      speechMergeWindowMs: 100,
    });
    expect(rows).toHaveLength(2); // would have merged under the 8s default
  });
});

describe("projectThread — screen rows", () => {
  it("preserves an optional caption", () => {
    const rows = projectThread([screen(0, "shot1", "slide 3")]);
    expect(rows).toEqual([{ kind: "screen", imageRef: "shot1", caption: "slide 3", t: 0 }]);
  });

  it("has no caption field set when none was given", () => {
    const rows = projectThread([screen(0, "shot1")]);
    expect((rows[0] as { caption?: string }).caption).toBeUndefined();
  });
});

describe("projectThread — screenshot belongs to its explicit Ask", () => {
  it("attaches only an image reference carried by the Ask", () => {
    const rows = projectThread([
      screen(0, "unrelated"),
      ask(5000, "what is this?", "a diagram", "screenshots/ask.png"),
    ]);
    const askRow = rows.find((r) => r.kind === "ask") as AskThreadRow;
    expect(askRow.attachedScreenshot).toEqual({ imageRef: "screenshots/ask.png", t: 5000 });
  });

  it("passes the recorded source mode through, and leaves it absent when the event has none", () => {
    const [withMode] = projectThread([
      { t: 1000, kind: "ask", question: "q", answer: "a", mode: "general" },
    ]) as AskThreadRow[];
    expect(withMode?.mode).toBe("general");

    // An event logged before the mode existed. The projection must not invent
    // one: the source badges read this field, and a default would make them
    // assert something about a request nobody recorded.
    const [legacy] = projectThread([ask(1000, "q", "a")]) as AskThreadRow[];
    expect(legacy?.mode).toBeUndefined();
  });

  it("passes askId, action, sources and evidenceRef through to the ask row", () => {
    const rows = projectThread([
      {
        kind: "ask",
        t: 1,
        question: "q",
        answer: "a",
        askId: "id1",
        action: "analyze-screen",
        sources: { profile: true, transcript: "none", image: true },
        evidenceRef: "evidence/id1.json",
        imageRef: "screenshots/s.png",
      },
    ]);
    expect(rows[0]).toMatchObject({
      kind: "ask",
      askId: "id1",
      action: "analyze-screen",
      sources: { image: true },
      evidenceRef: "evidence/id1.json",
    });
  });

  it("passes the answering and requested model through to the ask row", () => {
    const [fellBack, direct] = projectThread([
      {
        kind: "ask",
        t: 1,
        question: "q",
        answer: "a",
        modelId: "gemini-3.5-flash-lite",
        requestedModelId: "gemini-3.8-flash",
      },
      { kind: "ask", t: 2, question: "q", answer: "a", modelId: "gemini-3.8-flash" },
    ]) as AskThreadRow[];
    expect(fellBack).toMatchObject({
      modelId: "gemini-3.5-flash-lite",
      requestedModelId: "gemini-3.8-flash",
    });
    expect(direct?.modelId).toBe("gemini-3.8-flash");
    expect(direct?.requestedModelId).toBeUndefined();
  });

  it("passes outcome through to the ask row, and leaves it absent for a completed answer", () => {
    const [failed] = projectThread([
      {
        kind: "ask",
        t: 1,
        question: "q",
        answer: "",
        askId: "id1",
        outcome: { kind: "refused", phase: "request", message: "no key" },
      },
    ]) as AskThreadRow[];
    expect(failed?.outcome).toEqual({ kind: "refused", phase: "request", message: "no key" });

    const [completed] = projectThread([ask(1000, "q", "a")]) as AskThreadRow[];
    expect(completed?.outcome).toBeUndefined();
  });

  it("passes a length-limited answer's finishReason through to the ask row", () => {
    const [row] = projectThread([
      { kind: "ask", t: 1, question: "q", answer: "cut", askId: "id1", finishReason: "length" },
    ]) as AskThreadRow[];

    expect(row?.finishReason).toBe("length");
  });

  it("projects an interrupted row with its text and its outcome", () => {
    const [row] = projectThread([
      {
        kind: "ask",
        t: 1,
        question: "q",
        answer: "partial",
        askId: "id1",
        outcome: { kind: "interrupted", phase: "answer", cause: "timeout" },
      },
    ]) as AskThreadRow[];

    expect(row).toMatchObject({
      answer: "partial",
      outcome: { kind: "interrupted", phase: "answer", cause: "timeout" },
    });
  });

  it("never claims a preceding standalone screenshot belongs to an Ask", () => {
    const rows = projectThread([screen(0, "shot1"), ask(5000, "q", "a")]);
    const askRow = rows.find((r) => r.kind === "ask") as AskThreadRow;
    expect(askRow.attachedScreenshot).toBeUndefined();
  });

  it("leaves attachedScreenshot undefined when no screenshot preceded the question", () => {
    const rows = projectThread([ask(1000, "q", "a")]);
    expect((rows[0] as AskThreadRow).attachedScreenshot).toBeUndefined();
  });

  it("never attaches a screenshot taken after the question", () => {
    const rows = projectThread([ask(0, "q", "a"), screen(500, "shot1")]);
    const askRow = rows.find((r) => r.kind === "ask") as AskThreadRow;
    expect(askRow.attachedScreenshot).toBeUndefined();
  });

  it("passes a null question (asked about the call) through unchanged, never substituting an empty string", () => {
    const rows = projectThread([ask(1000, null, "nothing yet")]);
    expect((rows[0] as AskThreadRow).question).toBeNull();
  });
});

describe("projectThread — checklist rows", () => {
  it("passes checklist events through unchanged", () => {
    const rows = projectThread([checklist(0, "c1", "pending")]);
    expect(rows).toEqual([{ kind: "checklist", itemId: "c1", status: "pending", t: 0 }]);
  });
});

describe("speech duration (spec §6)", () => {
  it("two consecutive max-length cuts merge into one turn when durationMs closes the gap", () => {
    const first: SpeechEvent = {
      t: 0,
      kind: "speech",
      speaker: "them",
      text: "one",
      durationMs: 12_000,
    };
    const second: SpeechEvent = {
      t: 12_000,
      kind: "speech",
      speaker: "them",
      text: "two",
      durationMs: 3_000,
    };
    const rows = projectThread([first, second]) as SpeechThreadRow[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.text).toBe("one two");
    expect(rows[0]!.startedAt).toBe(0);
    expect(rows[0]!.endedAt).toBe(15_000);
  });

  it("without durationMs, endedAt is t and 12 s apart does not merge (backward compatibility)", () => {
    const rows = projectThread([
      { t: 0, kind: "speech", speaker: "them", text: "one" },
      { t: 12_000, kind: "speech", speaker: "them", text: "two" },
    ]);
    expect(rows).toHaveLength(2);
  });
});

/**
 * 12 s `them` fragments tiling the timeline from 0 — the VAD's own maximum
 * segment length, so the arithmetic here is the arithmetic of the worked
 * example in `docs/specs/2026-09-09-thread-turn-boundaries-design.md`.
 */
const frag = (index: number, text: string): SpeechEvent => ({
  t: index * 12_000,
  kind: "speech",
  speaker: "them",
  text,
  durationMs: 12_000,
});
const monologue = (count: number, endsAt: (index: number) => boolean): SpeechEvent[] =>
  Array.from({ length: count }, (_, i) => frag(i, endsAt(i) ? `part ${i}.` : `part ${i}`));
const speechRows = (events: readonly SessionEvent[], options = {}): SpeechThreadRow[] =>
  projectThread(events, options).filter((r): r is SpeechThreadRow => r.kind === "speech");

describe("projectThread — span budget (thread turn boundaries)", () => {
  it("closes at or before the soft budget when the text already ends a sentence", () => {
    // The fragment ending at 60 s ends a sentence; the next one would span 72 s.
    const rows = speechRows(monologue(8, (i) => i === 4));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ startedAt: 0, endedAt: 60_000 });
    expect(rows[0]!.text.endsWith("part 4.")).toBe(true);
    expect(rows[1]!.startedAt).toBe(60_000);
  });

  it("crosses the soft budget when the text does not end a sentence, and closes at the next one", () => {
    // Sentence ends at 36 s and 72 s. At 60 s the row does not end one, so the
    // 60–72 fragment joins and the row closes when 72–84 would.
    const rows = speechRows(monologue(10, (i) => i === 2 || i === 5));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ startedAt: 0, endedAt: 72_000 });
    expect(rows[0]!.text.endsWith("part 5.")).toBe(true);
    expect(rows[1]!.startedAt).toBe(72_000);
  });

  it("the hard cap closes a row that never ends a sentence, mid-sentence", () => {
    const rows = speechRows(monologue(12, () => false));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ startedAt: 0, endedAt: DEFAULT_SPEECH_HARD_SPAN_MS });
    expect(rows[1]!.startedAt).toBe(DEFAULT_SPEECH_HARD_SPAN_MS);
  });

  it("a closing quote after the punctuation still counts as a sentence end", () => {
    const events = monologue(8, () => false);
    events[4] = frag(4, 'he said "done."');
    const rows = speechRows(events);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.endedAt).toBe(60_000);
  });

  it("changes nothing for a row that never passes the soft budget", () => {
    // Five fragments reach exactly 60 s, which is not *more than* 60 s.
    const rows = speechRows(monologue(5, () => true));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ startedAt: 0, endedAt: DEFAULT_SPEECH_SOFT_SPAN_MS });
  });

  it("is prefix-stable while events arrive in chronological order", () => {
    const events = monologue(14, (i) => i % 3 === 2);
    const full = projectThread(events);
    for (let n = 1; n <= events.length; n += 1) {
      const prefix = projectThread(events.slice(0, n));
      // Every row but the last is exactly what the whole sequence produces;
      // the last is the same row, possibly still growing.
      expect(full.slice(0, prefix.length - 1)).toEqual(prefix.slice(0, -1));
      expect((full[prefix.length - 1] as SpeechThreadRow).startedAt).toBe(
        (prefix.at(-1) as SpeechThreadRow).startedAt,
      );
    }
  });

  it("re-sorts a fragment that arrives late and re-derives the rows after it", () => {
    // A `them` fragment timed between two merged `me` fragments, appended
    // last: the projection sorts by `t`, so the `me` row is split around it.
    const late: SessionEvent[] = [
      speech(0, "me", "first"),
      speech(2000, "me", "second"),
      speech(1000, "them", "interjection"),
    ];
    const chronological: SessionEvent[] = [
      speech(0, "me", "first"),
      speech(1000, "them", "interjection"),
      speech(2000, "me", "second"),
    ];
    expect(projectThread(late)).toEqual(projectThread(chronological));
    expect(projectThread(late).map((r) => (r as SpeechThreadRow).speaker)).toEqual([
      "me",
      "them",
      "me",
    ]);
  });

  it("respects custom soft and hard span overrides", () => {
    const soft = speechRows(
      monologue(5, (i) => i === 1),
      { speechSoftSpanMs: 20_000 },
    );
    expect(soft[0]!.endedAt).toBe(24_000);

    const hard = speechRows(
      monologue(5, () => false),
      { speechHardSpanMs: 30_000 },
    );
    expect(hard[0]!.endedAt).toBe(24_000);
  });
});

describe("endsSentence", () => {
  it.each(["Done.", "Really?", "Now!", "Well…", 'he said "done."', "(as noted.)", "over.» "])(
    "is true for %j",
    (text) => expect(endsSentence(text)).toBe(true),
  );

  it.each(["and then", "done, and", "3 of 4", ""])("is false for %j", (text) =>
    expect(endsSentence(text)).toBe(false),
  );
});

describe("projectThread — mixed realistic sequence", () => {
  it("produces the expected row shape for a small realistic session slice", () => {
    const events: SessionEvent[] = [
      speech(0, "them", "So, can you walk me through"),
      speech(1200, "them", "your last project?"),
      speech(3000, "me", "Sure, so it was a"),
      speech(4100, "me", "migration project."),
      screen(10_000, "shot1", "architecture diagram"),
      ask(12_000, "what does this diagram show?", "the migration's target architecture", "shot1"),
      checklist(12_500, "mention-metrics", "done"),
    ];

    const rows = projectThread(events);

    expect(rows).toEqual([
      {
        kind: "speech",
        speaker: "them",
        voiceId: "them:1",
        resolvedSpeaker: fallbackVoice("them"),
        text: "So, can you walk me through your last project?",
        startedAt: 0,
        endedAt: 1200,
      },
      {
        kind: "speech",
        speaker: "me",
        voiceId: "me:1",
        resolvedSpeaker: fallbackVoice("me"),
        text: "Sure, so it was a migration project.",
        startedAt: 3000,
        endedAt: 4100,
      },
      { kind: "screen", imageRef: "shot1", caption: "architecture diagram", t: 10_000 },
      {
        kind: "ask",
        question: "what does this diagram show?",
        answer: "the migration's target architecture",
        t: 12_000,
        attachedScreenshot: { imageRef: "shot1", t: 12_000 },
      },
      { kind: "checklist", itemId: "mention-metrics", status: "done", t: 12_500 },
    ]);
  });
});

describe("explanation projection", () => {
  it("folds an explanation under its parent ask row and drops an orphan", () => {
    const rows = projectThread([
      { kind: "ask", t: 1, question: "q", answer: "a", askId: "a1" },
      {
        kind: "explanation",
        t: 2,
        explanationId: "e1",
        parentAskId: "a1",
        text: "because",
        modelId: "m",
      },
      {
        kind: "explanation",
        t: 3,
        explanationId: "e2",
        parentAskId: "missing",
        text: "orphan",
        modelId: "m",
      },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "ask",
      askId: "a1",
      explanation: { text: "because", t: 2 },
    });
  });
});

describe("recap projection", () => {
  it("projects a recap event to a recap row", () => {
    const rows = projectThread([
      {
        kind: "recap",
        t: 5,
        recapId: "r1",
        coverageStartMs: 0,
        coverageEndMs: 4,
        text: "## Summary\nx",
        modelId: "m",
        chunks: 1,
      },
    ]);
    expect(rows).toEqual([
      {
        kind: "recap",
        recapId: "r1",
        coverageStartMs: 0,
        coverageEndMs: 4,
        text: "## Summary\nx",
        t: 5,
        modelId: "m",
      },
    ]);
  });
});

describe("projectThread — gap events (ADR-0037)", () => {
  it("shows a gap as its own row in order, and does not merge speech across it", () => {
    const rows = projectThread([
      speech(0, "them", "Before"),
      { t: 1_000, kind: "gap", channel: "system", durationMs: 5_000, reason: "input-lost" },
      speech(6_500, "them", "after"),
    ]);
    expect(rows.map((row) => row.kind)).toEqual(["speech", "gap", "speech"]);
    expect(rows[1]).toEqual({
      kind: "gap",
      channel: "system",
      durationMs: 5_000,
      reason: "input-lost",
      t: 1_000,
    });
  });
});

describe("projectThread — speaker voice projection", () => {
  it("splits adjacent same-channel speech on resolved voiceId and exposes resolvedSpeaker", () => {
    const speakers = speakersWith({ labels: { "them:1": { name: "Ana" } } });
    const rows = projectThread(
      [voiced(0, "them", "Hello", "them:1"), voiced(1_000, "them", "Hi", "them:2")],
      { speakers },
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      kind: "speech",
      speaker: "them",
      voiceId: "them:1",
      resolvedSpeaker: {
        voiceId: "them:1",
        channel: "them",
        customName: "Ana",
        speakerNumber: null,
        colorIndex: 0,
      },
    });
    expect(rows[1]).toMatchObject({
      voiceId: "them:2",
      resolvedSpeaker: {
        voiceId: "them:2",
        customName: null,
        speakerNumber: 2,
        colorIndex: 1,
      },
    });
  });

  it("merges adjacent fragments of the same resolved voice through a merge map", () => {
    const speakers = speakersWith({ merges: { "them:3": "them:1" } });
    const rows = projectThread(
      [voiced(0, "them", "Hello", "them:1"), voiced(1_000, "them", "there", "them:3")],
      { speakers },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "speech",
      speaker: "them",
      voiceId: "them:1",
      text: "Hello there",
    });
  });

  it("keeps an unattributed segment on a multi-voice channel unknown and never merges it into a known voice", () => {
    const speakers = speakersWith({ labels: { "them:1": { name: "Ana" } } });
    const rows = projectThread(
      [
        voiced(0, "them", "first", "them:1"),
        speech(1_000, "them", "unknown"),
        voiced(2_000, "them", "third", "them:1"),
        voiced(3_000, "them", "other voice", "them:2"),
      ],
      { speakers },
    );
    expect(rows).toHaveLength(4);
    const unknown = rows[1] as SpeechThreadRow;
    expect(unknown.speaker).toBe("them");
    expect(unknown.voiceId).toBeNull();
    expect(unknown.resolvedSpeaker).toEqual({
      voiceId: null,
      channel: "them",
      customName: null,
      speakerNumber: null,
      colorIndex: 0,
    });
  });

  it("still merges two consecutive unknown fragments on the same channel", () => {
    const speakers = speakersWith({ labels: { "them:1": { name: "Ana" } } });
    const rows = projectThread(
      [
        voiced(0, "them", "known", "them:1"),
        voiced(1_000, "them", "other", "them:2"),
        speech(2_000, "them", "unknown one"),
        speech(3_000, "them", "unknown two"),
      ],
      { speakers },
    );
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({
      kind: "speech",
      speaker: "them",
      voiceId: null,
      text: "unknown one unknown two",
    });
  });

  it("keeps legacy projection output when speakers are omitted and events carry no voiceId", () => {
    const rows = projectThread([speech(0, "them", "Hello"), speech(1_000, "them", "there")]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "speech",
      speaker: "them",
      text: "Hello there",
      voiceId: "them:1",
      resolvedSpeaker: fallbackVoice("them"),
    });
  });
});
