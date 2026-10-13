import { describe, expect, it } from "vitest";
import { HALLUCINATION_FIXTURES } from "./testing/text-fixtures";
import {
  DEFAULT_TRANSCRIPT_FILTER_CONFIG,
  filterHallucination,
  isBracketedNonSpeechTag,
  isKnownJunkPhrase,
} from "./transcript-filter";

describe("isBracketedNonSpeechTag", () => {
  // The four examples 09-reimplementation-reference.md §3 itself quotes.
  it.each([["[BLANK_AUDIO]"], ["(music)"], ["*sniff*"]])(
    "recognises the documented example %s",
    (text) => {
      expect(isBracketedNonSpeechTag(text)).toBe(true);
    },
  );

  it("recognises a multi-word bracketed tag", () => {
    expect(isBracketedNonSpeechTag("[background noise]")).toBe(true);
  });

  it("recognises a multi-word parenthesised tag", () => {
    expect(isBracketedNonSpeechTag("(background music playing)")).toBe(true);
  });

  it("recognises a multi-word asterisk tag", () => {
    expect(isBracketedNonSpeechTag("*laughs quietly*")).toBe(true);
  });

  it("tolerates surrounding whitespace", () => {
    expect(isBracketedNonSpeechTag("  [BLANK_AUDIO]  ")).toBe(true);
  });

  it("does NOT flag a real sentence that merely contains a parenthetical aside", () => {
    expect(isBracketedNonSpeechTag("He said (I think) that's fine")).toBe(false);
  });

  it("does not flag a sentence that starts with a bracket but has trailing text", () => {
    expect(isBracketedNonSpeechTag("[Speaker 1] actually I disagree")).toBe(false);
  });

  it("does not flag ordinary speech with no brackets at all", () => {
    expect(isBracketedNonSpeechTag("Let's move on to the next agenda item")).toBe(false);
  });

  it("does not cross-match mismatched bracket types", () => {
    expect(isBracketedNonSpeechTag("[music)")).toBe(false);
  });
});

describe("isKnownJunkPhrase", () => {
  it("recognises the documented example 'Thank you for watching'", () => {
    expect(isKnownJunkPhrase("Thank you for watching")).toBe(true);
  });

  it("is case-insensitive", () => {
    expect(isKnownJunkPhrase("THANK YOU FOR WATCHING")).toBe(true);
  });

  it("ignores trailing punctuation", () => {
    expect(isKnownJunkPhrase("Thank you for watching.")).toBe(true);
    expect(isKnownJunkPhrase("Thank you for watching!!!")).toBe(true);
    expect(isKnownJunkPhrase("Please subscribe?")).toBe(true);
  });

  it("does not match a phrase that merely contains a junk phrase as a substring", () => {
    expect(isKnownJunkPhrase("Anyway, thank you for watching this presentation with me")).toBe(
      false,
    );
  });

  it("does not match ordinary speech", () => {
    expect(isKnownJunkPhrase("Let's move on to the next agenda item")).toBe(false);
  });

  it("respects a custom junk-phrase list over the default", () => {
    expect(isKnownJunkPhrase("beep boop", ["beep boop"])).toBe(true);
    expect(isKnownJunkPhrase("Thank you for watching", ["beep boop"])).toBe(false);
  });
});

describe("filterHallucination", () => {
  it.each([["[BLANK_AUDIO]"], ["(music)"], ["*sniff*"]])(
    "drops the documented bracketed example %s",
    (text) => {
      expect(filterHallucination({ text })).toEqual({ keep: false, reason: "bracketed-tag" });
    },
  );

  it("drops the documented junk phrase 'Thank you for watching'", () => {
    expect(filterHallucination({ text: "Thank you for watching" })).toEqual({
      keep: false,
      reason: "junk-phrase",
    });
  });

  it("keeps ordinary speech with no engine signal given", () => {
    const result = filterHallucination({ text: "Let's move on to the next agenda item" });
    expect(result).toEqual({ keep: true });
  });

  it("respects a fully custom config", () => {
    const result = filterHallucination(
      { text: "beep boop" },
      { meanTokenLogProbThreshold: -0.3, junkPhrases: ["beep boop"] },
    );
    expect(result).toEqual({ keep: false, reason: "junk-phrase" });
  });

  describe("the per-token confidence branch", () => {
    // The numbers are the spike's measurements, not invented examples:
    // docs/learning/2026-09-22-streaming-stt-spike.md, "Per-token confidence".
    it.each([
      ["quiet noise", "Okay.", -0.474],
      ["0.5 s typing", "Okay.", -0.547],
      ["a single knock", "Uh", -1.015],
      ["breath noise", "Uh", -1.04],
    ])("drops what %s invented (%s at %d)", (_input, text, meanTokenLogProb) => {
      expect(filterHallucination({ text, meanTokenLogProb })).toEqual({
        keep: false,
        reason: "low-token-confidence",
      });
    });

    it.each([
      ["a quiet real Yeah.", "Yeah.", -0.091],
      ["a real Not yet.", "Not yet.", -0.014],
      ["a real 10 s sentence", "Some real sentence.", -0.047],
    ])("keeps %s (%s at %d)", (_input, text, meanTokenLogProb) => {
      expect(filterHallucination({ text, meanTokenLogProb })).toEqual({ keep: true });
    });

    it("treats an absent value as no opinion, not as zero", () => {
      // An engine without the signal reports nothing. Defaulting it to 0
      // would read as perfect confidence; defaulting it low would delete
      // every one of that engine's segments. Absent must simply not decide.
      expect(filterHallucination({ text: "Real speech." })).toEqual({ keep: true });
    });

    it("names the engine signal even when a text pattern would also match", () => {
      // Reason attribution is the calibration record: "junk-phrase" would hide
      // that the confidence threshold is what fired.
      expect(filterHallucination({ text: "Thanks for watching", meanTokenLogProb: -0.9 })).toEqual({
        keep: false,
        reason: "low-token-confidence",
      });
    });

    it("keeps a segment exactly at the threshold", () => {
      // The rule is "below", so the boundary value survives — stated as a test
      // because an off-by-one here silently eats real speech.
      expect(filterHallucination({ text: "Yes.", meanTokenLogProb: -0.3 })).toEqual({
        keep: true,
      });
    });
  });

  it("the default confidence threshold sits in the measured gap", () => {
    // Invented text was measured at -0.474 and below, real speech at -0.091
    // and above. A default outside that gap is a bug, not a tuning choice.
    expect(DEFAULT_TRANSCRIPT_FILTER_CONFIG.meanTokenLogProbThreshold).toBeGreaterThan(-0.474);
    expect(DEFAULT_TRANSCRIPT_FILTER_CONFIG.meanTokenLogProbThreshold).toBeLessThan(-0.091);
  });

  it("has no Whisper-only no_speech_prob threshold any more", () => {
    // Measured inert (baseline §4) and produced by no engine since ADR-0025;
    // removed 2026-10-07. Its return would need a signal that actually fires.
    expect(DEFAULT_TRANSCRIPT_FILTER_CONFIG).not.toHaveProperty("noSpeechProbThreshold");
  });
});

describe("filterHallucination — shared fixtures (also consumed by bench/hallucination-bench.ts)", () => {
  it.each(HALLUCINATION_FIXTURES)("$label", ({ text, meanTokenLogProb, expectedKeep }) => {
    const result = filterHallucination({ text, meanTokenLogProb });
    expect(result.keep).toBe(expectedKeep);
  });
});
