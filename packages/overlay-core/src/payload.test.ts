import { describe, expect, it } from "vitest";
import {
  assemblePayload,
  assembleStablePrefix,
  assembleVolatileSuffix,
  type PayloadStableInput,
  type PayloadVolatileInput,
} from "./payload";

const STABLE_INPUT: PayloadStableInput = {
  instructions: "You are a memory assistant, not a teleprompter.",
  notes: [
    { title: "cv.md", content: "Ten years of backend engineering." },
    { title: "History", content: "Last meeting: discussed Q3 roadmap." },
  ],
  checklist: [
    { id: "abc123", text: "Ask about budget" },
    { id: "def456", text: "Confirm timeline" },
  ],
};

describe("assembleStablePrefix", () => {
  it("orders instructions -> notes -> checklist", () => {
    const prefix = assembleStablePrefix(STABLE_INPUT);
    const instructionsIndex = prefix.indexOf("memory assistant");
    const notesIndex = prefix.indexOf("## Notes");
    const checklistIndex = prefix.indexOf("## Checklist");
    expect(instructionsIndex).toBeGreaterThanOrEqual(0);
    expect(notesIndex).toBeGreaterThan(instructionsIndex);
    expect(checklistIndex).toBeGreaterThan(notesIndex);
  });

  it("omits the Notes section entirely when there are no notes", () => {
    const prefix = assembleStablePrefix({ ...STABLE_INPUT, notes: [] });
    expect(prefix).not.toContain("## Notes");
  });

  it("omits the Checklist section entirely when the checklist is empty", () => {
    const prefix = assembleStablePrefix({ ...STABLE_INPUT, checklist: [] });
    expect(prefix).not.toContain("## Checklist");
  });

  it("is a pure function of its input: the exact same input always produces the exact same output", () => {
    const first = assembleStablePrefix(STABLE_INPUT);
    const second = assembleStablePrefix(STABLE_INPUT);
    expect(first).toBe(second);
  });
});

describe("assembleVolatileSuffix", () => {
  it("orders transcript -> image -> question", () => {
    const suffix = assembleVolatileSuffix({
      transcript: "them: hello\nme: hi",
      image: { ref: "shots/1.png" },
      question: "What did they say?",
    });
    const transcriptIndex = suffix.indexOf("## Transcript");
    const imageIndex = suffix.indexOf("## Screenshot");
    const questionIndex = suffix.indexOf("## Question");
    expect(transcriptIndex).toBe(0);
    expect(imageIndex).toBeGreaterThan(transcriptIndex);
    expect(questionIndex).toBeGreaterThan(imageIndex);
  });

  it("omits the Screenshot section when no image is given", () => {
    const suffix = assembleVolatileSuffix({ transcript: "t", question: "q" });
    expect(suffix).not.toContain("## Screenshot");
  });
});

describe("N8 pinning test — the stable prefix never depends on the clock or the conversation", () => {
  const volatileA: PayloadVolatileInput = {
    transcript: "them: let's talk about the budget\nme: sure, go ahead",
    image: { ref: "shots/2026-09-03T10-00-00.png" },
    question: "What was the budget figure they mentioned?",
  };

  const volatileB: PayloadVolatileInput = {
    // A completely different transcript, a different (much later) timestamp
    // baked into the image ref, and a different question.
    transcript:
      "them: actually let's discuss the Q4 hiring plan instead\nme: got it, let's dive in",
    image: { ref: "shots/2026-12-25T23-59-59.png" },
    question: "How many new hires did they say they wanted?",
  };

  it("assembling the same profile's payload twice, with different volatile input each time, yields a byte-identical stable prefix", () => {
    const first = assemblePayload(STABLE_INPUT, volatileA);
    const second = assemblePayload(STABLE_INPUT, volatileB);

    expect(first.stablePrefix).toBe(second.stablePrefix);
    // The volatile suffixes, by contrast, must genuinely differ — otherwise
    // this fixture pair would prove nothing about the prefix either.
    expect(first.volatileSuffix).not.toBe(second.volatileSuffix);
  });

  it("the stable prefix contains none of the volatile call's own content", () => {
    const assembled = assemblePayload(STABLE_INPUT, volatileA);
    expect(assembled.stablePrefix).not.toContain("let's talk about the budget");
    expect(assembled.stablePrefix).not.toContain("2026-09-03T10-00-00");
    expect(assembled.stablePrefix).not.toContain("What was the budget figure");
  });

  it("even calling with Date.now()-derived volatile content at two genuinely different real instants leaves the prefix unchanged", async () => {
    const callWithCurrentTime = (): ReturnType<typeof assemblePayload> =>
      assemblePayload(STABLE_INPUT, {
        transcript: `transcript captured at ${Date.now()}`,
        question: `question asked at ${Date.now()}`,
      });

    const first = callWithCurrentTime();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = callWithCurrentTime();

    expect(first.stablePrefix).toBe(second.stablePrefix);
  });

  it("a deliberately broken prefix assembler that leaks volatile content would be caught by this same methodology", () => {
    // Proves the pin above is a real test, not one that could never fail:
    // this local, deliberately-broken stand-in mirrors assembleStablePrefix
    // but (bug) folds the volatile transcript into what it returns. The same
    // "assemble twice with different volatile input, compare" check that
    // passed above must fail against this broken version.
    function brokenAssembleStablePrefix(
      stable: PayloadStableInput,
      leakedVolatile: PayloadVolatileInput,
    ): string {
      return `${stable.instructions}\n\nLEAKED TRANSCRIPT: ${leakedVolatile.transcript}`;
    }

    const brokenFirst = brokenAssembleStablePrefix(STABLE_INPUT, volatileA);
    const brokenSecond = brokenAssembleStablePrefix(STABLE_INPUT, volatileB);

    expect(brokenFirst).not.toBe(brokenSecond);
  });
});

describe("assemblePayload", () => {
  it("joins stablePrefix and volatileSuffix with a blank line in `full`", () => {
    const assembled = assemblePayload(STABLE_INPUT, { transcript: "t", question: "q" });
    expect(assembled.full).toBe(`${assembled.stablePrefix}\n\n${assembled.volatileSuffix}`);
  });
});
