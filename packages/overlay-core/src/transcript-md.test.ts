import { describe, expect, it } from "vitest";
import { renderTranscriptMarkdown, type TranscriptSessionInfo } from "./transcript-md";
import type { SessionEvent, VoiceId } from "./session-context";
import { emptySessionSpeakers, type SessionSpeakers } from "./speakers";

const voiced = (
  t: number,
  speaker: "me" | "them",
  text: string,
  voiceId: VoiceId,
): SessionEvent => ({
  t,
  kind: "speech",
  speaker,
  text,
  voiceId,
});
const speakersWith = (partial: Partial<SessionSpeakers> = {}): SessionSpeakers => ({
  ...emptySessionSpeakers(),
  ...partial,
});

const SESSION: TranscriptSessionInfo = {
  sessionId: "2026-09-04T12-00-00-000Z-abcd1234",
  profileSlug: "interview",
  startedAt: 1_000,
  endedAt: 5_000,
};

describe("renderTranscriptMarkdown", () => {
  it("is a pure function: the same inputs always render the same markdown", () => {
    const events: SessionEvent[] = [{ t: 1000, kind: "speech", speaker: "them", text: "hi" }];
    expect(renderTranscriptMarkdown(SESSION, events)).toBe(
      renderTranscriptMarkdown(SESSION, events),
    );
  });

  it("includes the session id, profile, and start/end timestamps", () => {
    const md = renderTranscriptMarkdown(SESSION, []);
    expect(md).toContain(SESSION.sessionId);
    expect(md).toContain("interview");
    expect(md).toContain(new Date(1000).toISOString());
    expect(md).toContain(new Date(5000).toISOString());
  });

  it("renders '(in progress)' for a session with no endedAt yet", () => {
    const md = renderTranscriptMarkdown({ ...SESSION, endedAt: null }, []);
    expect(md).toContain("(in progress)");
  });

  it("notes an empty session rather than rendering a bare, confusing shell", () => {
    const md = renderTranscriptMarkdown(SESSION, []);
    expect(md).toMatch(/nothing was captured/i);
  });

  it("renders every event kind, sorted chronologically regardless of input order", () => {
    const events: SessionEvent[] = [
      { t: 3000, kind: "ask", question: "What was said?", answer: "Not much." },
      { t: 1000, kind: "speech", speaker: "them", text: "opening remark" },
      { t: 4000, kind: "checklist", itemId: "c1", status: "done" },
      { t: 2000, kind: "screen", imageRef: "screenshots/x.png", caption: "slide 3" },
    ];

    const md = renderTranscriptMarkdown(SESSION, events);
    const openingIdx = md.indexOf("opening remark");
    const screenIdx = md.indexOf("screenshots/x.png");
    const askIdx = md.indexOf("What was said?");
    const checklistIdx = md.indexOf("c1");

    expect(openingIdx).toBeGreaterThan(-1);
    expect(openingIdx).toBeLessThan(screenIdx);
    expect(screenIdx).toBeLessThan(askIdx);
    expect(askIdx).toBeLessThan(checklistIdx);
    expect(md).toContain("Not much.");
    expect(md).toContain("slide 3");
  });

  it("renders a null question (asked about the call) as 'About the call', never the literal word null", () => {
    const events: SessionEvent[] = [
      { t: 1000, kind: "ask", question: null, answer: "Nobody has asked you anything yet." },
    ];
    const md = renderTranscriptMarkdown(SESSION, events);
    expect(md).toContain("About the call");
    expect(md).toContain("Nobody has asked you anything yet.");
    expect(md).not.toMatch(/:\s*null/i);
  });

  it("flags an echoed speech turn inline, but still includes it (never silently dropped — D23's own 'flag, never delete')", () => {
    const events: SessionEvent[] = [
      { t: 1000, kind: "speech", speaker: "me", text: "and how was your day", echo: true },
    ];
    const md = renderTranscriptMarkdown(SESSION, events);
    expect(md).toContain("and how was your day");
    expect(md).toMatch(/echo/i);
  });

  it("renders a failed attempt as a single note line, never a Q/A pair", () => {
    const events: SessionEvent[] = [
      {
        t: 1000,
        kind: "ask",
        question: "what is D22?",
        answer: "",
        outcome: { kind: "refused", phase: "request", message: "This profile is confidential." },
      },
    ];
    const md = renderTranscriptMarkdown(SESSION, events);
    expect(md).toContain("**Ask (refused)**");
    expect(md).toContain("what is D22?");
    expect(md).toContain("request");
    expect(md).toContain("This profile is confidential.");
    expect(md).not.toContain("**Q**");
    expect(md).not.toContain("**A**:");
  });

  it("exports an interrupted answer with its text and an interrupted label (ADR-0032)", () => {
    const events: SessionEvent[] = [
      {
        t: 1000,
        kind: "ask",
        question: "what is D22?",
        answer: "The length-based",
        outcome: { kind: "interrupted", phase: "answer", cause: "user" },
      },
    ];
    const md = renderTranscriptMarkdown(SESSION, events);
    expect(md).toContain("**Q**");
    expect(md).toContain("what is D22?");
    expect(md).toContain("**A (interrupted)**: The length-based");
    expect(md).not.toContain("**Ask (interrupted)**");
  });

  it("labels speakers Me/Them, never the raw 'me'/'them' token", () => {
    const events: SessionEvent[] = [
      { t: 1000, kind: "speech", speaker: "me", text: "a" },
      { t: 2000, kind: "speech", speaker: "them", text: "b" },
    ];
    const md = renderTranscriptMarkdown(SESSION, events);
    expect(md).toContain("**Me**");
    expect(md).toContain("**Them**");
  });
});

describe("explanation rendering", () => {
  it("renders an explanation right after its ask, even with events interleaved chronologically between them", () => {
    // A real log interleaves speech and screen events between an ask and a
    // later explanation. `> Explanation: …` must still land immediately
    // after its parent's `**A**:` line, not at its own chronological
    // position between the ask and the interleaved speech below — that is
    // exactly what a `toContain` check on two isolated events could never
    // catch (the bug this test replaces would still pass it).
    const events: SessionEvent[] = [
      { kind: "ask", t: 1, question: "q", answer: "a", askId: "a1" },
      { kind: "speech", t: 2, speaker: "them", text: "meanwhile, in the conversation" },
      {
        kind: "explanation",
        t: 3,
        explanationId: "e1",
        parentAskId: "a1",
        text: "because",
        modelId: "m",
      },
    ];
    const md = renderTranscriptMarkdown(SESSION, events);
    const answerIdx = md.indexOf("**A**: a");
    const speechIdx = md.indexOf("meanwhile, in the conversation");
    const explanationIdx = md.indexOf("> Explanation: because");

    expect(answerIdx).toBeGreaterThan(-1);
    expect(speechIdx).toBeGreaterThan(-1);
    expect(explanationIdx).toBeGreaterThan(-1);
    // Under its parent ask, before the chronologically-earlier speech line.
    expect(explanationIdx).toBeGreaterThan(answerIdx);
    expect(explanationIdx).toBeLessThan(speechIdx);
  });

  it("renders an orphan explanation (no matching parent ask in the log) at its own chronological position instead of dropping it", () => {
    const events: SessionEvent[] = [
      { kind: "speech", t: 1, speaker: "them", text: "opening remark" },
      {
        kind: "explanation",
        t: 2,
        explanationId: "e1",
        parentAskId: "gone",
        text: "orphaned reasoning",
        modelId: "m",
      },
      { kind: "speech", t: 3, speaker: "me", text: "closing remark" },
    ];
    const md = renderTranscriptMarkdown(SESSION, events);
    const openingIdx = md.indexOf("opening remark");
    const explanationIdx = md.indexOf("orphaned reasoning");
    const closingIdx = md.indexOf("closing remark");

    expect(explanationIdx).toBeGreaterThan(openingIdx);
    expect(explanationIdx).toBeLessThan(closingIdx);
    expect(md).toContain("gone");
  });
});

describe("recap rendering", () => {
  it("renders a heading with the coverage clock range followed by the recap text", () => {
    const events: SessionEvent[] = [
      {
        kind: "recap",
        t: 5,
        recapId: "r1",
        coverageStartMs: 1_000,
        coverageEndMs: 61_000,
        text: "## Summary\nThey agreed on X.",
        modelId: "m",
        chunks: 1,
      },
    ];
    const md = renderTranscriptMarkdown(SESSION, events);
    expect(md).toContain("## Recap (");
    expect(md).toContain("They agreed on X.");
  });
});

describe("renderTranscriptMarkdown — gaps (ADR-0037)", () => {
  it("writes a gap as one line with its length, channel and reason", () => {
    const md = renderTranscriptMarkdown(SESSION, [
      { t: 0, kind: "gap", channel: "system", durationMs: 12_000, reason: "engine-down" },
    ]);
    expect(md).toContain("_[gap: 12 s of them not transcribed — engine-down]");
  });
});

describe("renderTranscriptMarkdown — speaker labels", () => {
  it("renders a custom speaker name and a call-wide speaker number", () => {
    const speakers = speakersWith({ labels: { "them:1": { name: "Ana" } } });
    const md = renderTranscriptMarkdown(
      SESSION,
      [voiced(1_000, "them", "hello", "them:1"), voiced(2_000, "them", "hi", "them:2")],
      speakers,
    );
    expect(md).toContain("**Ana** _(1970-01-01T00:00:01.000Z)_: hello");
    expect(md).toContain("**Speaker 2** _(1970-01-01T00:00:02.000Z)_: hi");
  });

  it("renders an unattributed segment on a multi-voice channel as plain Them, never a known name", () => {
    const speakers = speakersWith({ labels: { "them:1": { name: "Ana" } } });
    const md = renderTranscriptMarkdown(
      SESSION,
      [
        voiced(1_000, "them", "known", "them:1"),
        { t: 2_000, kind: "speech", speaker: "them", text: "unattributed" },
        voiced(3_000, "them", "second voice", "them:2"),
      ],
      speakers,
    );
    const line = md.split("\n").find((candidate) => candidate.includes("unattributed"));
    expect(line).toMatch(/^\*\*Them\*\* /);
    expect(line).not.toContain("Ana");
    expect(md).toContain("**Ana**");
  });

  it("keeps Me/Them output identical when speakers are omitted", () => {
    const md = renderTranscriptMarkdown(SESSION, [
      { t: 1_000, kind: "speech", speaker: "me", text: "a" },
      { t: 2_000, kind: "speech", speaker: "them", text: "b" },
    ]);
    expect(md).toContain("**Me** _(1970-01-01T00:00:01.000Z)_: a");
    expect(md).toContain("**Them** _(1970-01-01T00:00:02.000Z)_: b");
  });
});
