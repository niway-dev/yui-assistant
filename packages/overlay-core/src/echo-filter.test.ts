import { describe, expect, it } from "vitest";
import type { SpeechEvent } from "./session-context";
import { ECHO_FIXTURES } from "./testing/text-fixtures";
import {
  DEFAULT_ECHO_FILTER_CONFIG,
  detectEcho,
  diceCoefficient,
  excludeFlaggedEcho,
  flagEcho,
  type EchoCandidateTurn,
} from "./echo-filter";

describe("diceCoefficient", () => {
  it("is 0 when either side is empty", () => {
    expect(diceCoefficient([], ["a", "b"])).toBe(0);
    expect(diceCoefficient(["a"], [])).toBe(0);
  });

  it("is 1 for identical word lists", () => {
    expect(diceCoefficient(["a", "b", "c"], ["a", "b", "c"])).toBe(1);
  });

  it("scores an exact subset below 1 — this is D23's whole reason to prefer Dice over intersection-over-smaller", () => {
    const longer = "so tell me about your day how was your day at work today".split(" ");
    const subset = "and how was your day".split(" "); // a genuine "repeat the question back"
    const score = diceCoefficient(subset, longer);
    expect(score).toBeCloseTo(0.4444, 4);
    expect(score).toBeLessThan(1);
  });

  it("respects word multiplicity, not just set membership", () => {
    expect(diceCoefficient(["a", "a"], ["a"])).toBeCloseTo((2 * 1) / (2 + 1), 10);
  });
});

describe("detectEcho", () => {
  const turn = (
    t: number,
    text: string,
    speaker: EchoCandidateTurn["speaker"] = "them",
  ): EchoCandidateTurn => ({
    t,
    speaker,
    text,
  });

  it("flags an exact duplicate turn from the other channel (similarity 1.0)", () => {
    const them = turn(1000, "let's talk about the budget for next quarter");
    const mic = turn(3000, "let's talk about the budget for next quarter", "me");
    const result = detectEcho(mic, [them]);
    expect(result.isEcho).toBe(true);
    expect(result.similarity).toBe(1);
    expect(result.matchedAgainst).toEqual(them);
  });

  it("flags a near-duplicate (one differing word) at 0.875, above the 0.85 threshold", () => {
    const them = turn(1000, "the meeting starts at nine thirty tomorrow morning");
    const mic = turn(2000, "the meeting starts at nine forty tomorrow morning", "me");
    const result = detectEcho(mic, [them]);
    expect(result.similarity).toBeCloseTo(0.875, 10);
    expect(result.isEcho).toBe(true);
  });

  it("does NOT flag a repeated question — a genuine subset match stays below 0.85 (the case D23 exists to protect)", () => {
    const them = turn(1000, "so tell me about your day how was your day at work today");
    const mic = turn(5000, "and how was your day", "me");
    const result = detectEcho(mic, [them]);
    expect(result.similarity).toBeCloseTo(0.4444, 4);
    expect(result.isEcho).toBe(false);
  });

  it("does not flag a moderately different turn (0.75, below threshold)", () => {
    const them = turn(1000, "we need to finalize the proposal before friday");
    const mic = turn(2000, "we need to review the proposal before monday", "me");
    const result = detectEcho(mic, [them]);
    expect(result.similarity).toBeCloseTo(0.75, 10);
    expect(result.isEcho).toBe(false);
  });

  it("never flags a candidate turn shorter than the minimum word floor (5 words), even if identical", () => {
    const them = turn(1000, "thank you very much");
    const mic = turn(2000, "thank you very much", "me");
    const result = detectEcho(mic, [them]);
    expect(result.isEcho).toBe(false);
    expect(result.similarity).toBe(0); // never even evaluated a candidate other-turn
  });

  it("ignores an other-channel turn shorter than the minimum word floor when matching", () => {
    const shortOther = turn(1000, "hi");
    const longOther = turn(1200, "let's talk about the budget for next quarter");
    const mic = turn(2000, "let's talk about the budget for next quarter", "me");
    const result = detectEcho(mic, [shortOther, longOther]);
    expect(result.matchedAgainst).toEqual(longOther);
    expect(result.isEcho).toBe(true);
  });

  it("includes an other-channel turn exactly at the 15s window boundary", () => {
    const them = turn(0, "let's talk about the budget for next quarter");
    const mic = turn(
      DEFAULT_ECHO_FILTER_CONFIG.windowMs,
      "let's talk about the budget for next quarter",
      "me",
    );
    const result = detectEcho(mic, [them]);
    expect(result.isEcho).toBe(true);
  });

  it("excludes an other-channel turn one millisecond past the window, even with identical text", () => {
    const them = turn(0, "let's talk about the budget for next quarter");
    const mic = turn(
      DEFAULT_ECHO_FILTER_CONFIG.windowMs + 1,
      "let's talk about the budget for next quarter",
      "me",
    );
    const result = detectEcho(mic, [them]);
    expect(result.isEcho).toBe(false);
    expect(result.similarity).toBe(0);
  });

  /**
   * The two channels are segmented independently: room noise in the mic's
   * pre-roll, or a max-length continuation, can open the mic's copy of a
   * sentence a little before the system segment it echoes. Those were never
   * compared (spec 2026-10-13, P11), so a small negative delta is tolerated.
   */
  it("flags a mic turn that starts up to 1.5 s before the system turn it echoes", () => {
    const mic = turn(1_000, "let's talk about the budget for next quarter", "me");
    const laterThem = turn(2_000, "let's talk about the budget for next quarter");
    expect(detectEcho(mic, [laterThem]).isEcho).toBe(true);
  });

  it("does not match an other-channel turn more than 1.5 s later", () => {
    const mic = turn(1_000, "let's talk about the budget for next quarter", "me");
    const laterThem = turn(3_000, "let's talk about the budget for next quarter");
    const result = detectEcho(mic, [laterThem]);
    expect(result.isEcho).toBe(false);
    expect(result.similarity).toBe(0);
  });

  it("picks the best match among several candidates in range", () => {
    const closeMatch = turn(1000, "let's talk about the budget for next quarter");
    const exactMatch = turn(1500, "let's discuss the numbers for next quarter");
    const mic = turn(2000, "let's discuss the numbers for next quarter", "me");
    const result = detectEcho(mic, [closeMatch, exactMatch]);
    expect(result.matchedAgainst).toEqual(exactMatch);
    expect(result.similarity).toBe(1);
  });

  it("returns isEcho: false with no candidates at all", () => {
    const mic = turn(1000, "let's talk about the budget for next quarter", "me");
    const result = detectEcho(mic, []);
    expect(result).toEqual({ isEcho: false, similarity: 0 });
  });
});

const speechEvent = (t: number, text: string, echo?: true): SpeechEvent => ({
  t,
  kind: "speech",
  speaker: "me",
  text,
  ...(echo ? { echo } : {}),
});

describe("flagEcho", () => {
  it("sets echo: true when the result is an echo", () => {
    const event = speechEvent(0, "hi there");
    const flagged = flagEcho(event, { isEcho: true, similarity: 1 });
    expect(flagged).toEqual(speechEvent(0, "hi there", true));
  });

  it("leaves the event unchanged (no echo field, same reference) when the result is not an echo", () => {
    const event = speechEvent(0, "hi there");
    const result = flagEcho(event, { isEcho: false, similarity: 0.2 });
    expect(result).toBe(event);
  });

  it("never mutates the input event", () => {
    const event = speechEvent(0, "hi there");
    flagEcho(event, { isEcho: true, similarity: 1 });
    expect(event).toEqual(speechEvent(0, "hi there"));
  });
});

describe("excludeFlaggedEcho", () => {
  it("filters out only events with echo: true", () => {
    const events = [speechEvent(0, "a"), speechEvent(1, "b", true), speechEvent(2, "c")];
    expect(excludeFlaggedEcho(events)).toEqual([speechEvent(0, "a"), speechEvent(2, "c")]);
  });

  it("returns everything unchanged when nothing is flagged", () => {
    const events = [speechEvent(0, "a"), speechEvent(1, "b")];
    expect(excludeFlaggedEcho(events)).toEqual(events);
  });

  it("does not mutate the input array", () => {
    const events = [speechEvent(0, "a", true), speechEvent(1, "b")];
    const filtered = excludeFlaggedEcho(events);
    expect(filtered).not.toBe(events);
    expect(events).toHaveLength(2);
  });
});

describe("detectEcho — shared fixtures (also consumed by bench/echo-bench.ts)", () => {
  it.each(ECHO_FIXTURES)("$label", ({ otherChannelText, micText, expectedEcho }) => {
    const other: EchoCandidateTurn = { t: 0, speaker: "them", text: otherChannelText };
    const mic: EchoCandidateTurn = { t: 3000, speaker: "me", text: micText };
    const result = detectEcho(mic, [other]);
    expect(result.isEcho).toBe(expectedEcho);
  });
});
