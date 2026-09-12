import { describe, expect, it } from "vitest";
import {
  ANALYZE_SCREEN_INSTRUCTION,
  ASSIST_ME_INSTRUCTION,
  EXPLAIN_INSTRUCTION,
  GENERAL_ASK_NOTE,
  actionQuestion,
  composeInstructions,
  coreInstructions,
} from "./core-instructions";

describe("coreInstructions", () => {
  it("substitutes the explanation language from the locale", () => {
    expect(coreInstructions("es")).toContain("Write explanations in Spanish");
    expect(coreInstructions("en")).toContain("Write explanations in English");
  });

  it("falls back to English for an unknown locale and leaves no placeholder behind", () => {
    const text = coreInstructions("fr");
    expect(text).toContain("Write explanations in English");
    expect(text).not.toContain("{{");
  });

  it("states the precedence rule and the answer-first shape", () => {
    const text = coreInstructions("en");
    expect(text).toContain("what the person just typed wins");
    expect(text).toContain("1. Answer:");
    expect(text).toContain("2. Solution:");
    expect(text).toContain("Do not add a third part.");
  });
});

describe("composeInstructions", () => {
  it("places the profile instructions under a heading after the core", () => {
    const text = composeInstructions({ locale: "en", profileInstructions: "Be brief." });
    const coreEnd = text.indexOf("## Profile instructions");
    expect(coreEnd).toBeGreaterThan(0);
    expect(text.slice(0, coreEnd)).toContain("Write explanations in English");
    expect(text.slice(coreEnd)).toContain("Be brief.");
    expect(text).not.toContain(GENERAL_ASK_NOTE);
  });

  it("appends the general note instead of a profile section when there is no profile", () => {
    const text = composeInstructions({ locale: "en", profileInstructions: null });
    expect(text).not.toContain("## Profile instructions");
    expect(text.trimEnd().endsWith(GENERAL_ASK_NOTE.trim())).toBe(true);
  });

  it("is deterministic for the same input", () => {
    const a = composeInstructions({ locale: "es", profileInstructions: "x" });
    const b = composeInstructions({ locale: "es", profileInstructions: "x" });
    expect(a).toBe(b);
  });
});

describe("actionQuestion", () => {
  it("returns the instruction alone when nothing was typed", () => {
    expect(actionQuestion(ASSIST_ME_INSTRUCTION, null)).toBe(ASSIST_ME_INSTRUCTION);
    expect(actionQuestion(ANALYZE_SCREEN_INSTRUCTION, "   ")).toBe(ANALYZE_SCREEN_INSTRUCTION);
  });

  it("appends the typed text after a blank line", () => {
    expect(actionQuestion(EXPLAIN_INSTRUCTION, "in Spanish")).toBe(
      `${EXPLAIN_INSTRUCTION}\n\nThe person adds: in Spanish`,
    );
  });
});
