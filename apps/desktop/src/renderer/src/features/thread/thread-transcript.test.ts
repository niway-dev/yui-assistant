import { describe, expect, it } from "vitest";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { threadToText, type TranscriptLabels } from "./thread-transcript";

const LABELS: TranscriptLabels = {
  me: "Me",
  them: "Them",
  assistant: "Assistant",
  aboutTheCall: "Assist me",
  screenshot: "Screenshot",
  recap: "Recap",
};

// 10:00 UTC on 2023-11-14 — the clock reading follows the machine's zone, so
// the assertions match on the shape and the words, not on the digits.
const T0 = 1_700_000_000_000;

describe("threadToText", () => {
  it("writes every spoken and asked word in thread order, one block per row", () => {
    const events: SessionEvent[] = [
      { t: T0, kind: "speech", speaker: "them", text: "We need the report by Friday." },
      { t: T0 + 60_000, kind: "speech", speaker: "me", text: "I can do Thursday." },
      {
        t: T0 + 120_000,
        kind: "ask",
        askId: "a1",
        question: "What did they ask for?",
        answer: "A report, due Friday.",
      },
      { t: T0 + 180_000, kind: "ask", askId: "a2", question: null, answer: "Offer Thursday." },
    ];

    const text = threadToText(events, "en", LABELS);

    expect(text).toMatch(/^\[[^\]]+\] Them: We need the report by Friday\./);
    expect(text).toContain("Me: I can do Thursday.");
    expect(text).toContain("Me: What did they ask for?\nAssistant: A report, due Friday.");
    expect(text).toContain("Me: Assist me\nAssistant: Offer Thursday.");
    expect(text.split("\n\n")).toHaveLength(4);
  });

  it("marks rows without words briefly, and leaves gaps and checklist ticks out", () => {
    const events: SessionEvent[] = [
      { t: T0, kind: "screen", imageRef: "shot-1.png", caption: "the slide" },
      { t: T0 + 1000, kind: "checklist", itemId: "c1", status: "done" },
      {
        t: T0 + 2000,
        kind: "gap",
        channel: "mic",
        durationMs: 2000,
        reason: "engine-down",
      },
      {
        t: T0 + 3000,
        kind: "recap",
        recapId: "r1",
        coverageStartMs: 0,
        coverageEndMs: 3000,
        text: "They want a report.",
        modelId: "test-model",
        chunks: 1,
      },
    ];

    const text = threadToText(events, "en", LABELS);

    expect(text).toContain("Screenshot: the slide");
    expect(text).toContain("Recap: They want a report.");
    expect(text).not.toContain("c1");
    expect(text).not.toContain("engine-down");
  });

  it("is empty for a call with no rows", () => {
    expect(threadToText([], "en", LABELS)).toBe("");
  });
});
