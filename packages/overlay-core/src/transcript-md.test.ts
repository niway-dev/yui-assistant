import { describe, expect, it } from "vitest";
import { renderTranscriptMarkdown, type TranscriptSessionInfo } from "./transcript-md";
import type { SessionEvent } from "./session-context";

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
  it("renders an explanation under its ask", () => {
    const events: SessionEvent[] = [
      { kind: "ask", t: 1, question: "q", answer: "a", askId: "a1" },
      {
        kind: "explanation",
        t: 2,
        explanationId: "e1",
        parentAskId: "a1",
        text: "because",
        modelId: "m",
      },
    ];
    const md = renderTranscriptMarkdown(SESSION, events);
    expect(md).toContain("**A**: a");
    expect(md).toContain("> Explanation: because");
  });
});
