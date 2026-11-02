import { describe, expect, it } from "vitest";
import {
  ANALYZE_SCREEN_INSTRUCTION,
  ASSIST_ME_INSTRUCTION,
  EXPLAIN_INSTRUCTION,
  GENERAL_ASK_NOTE,
  SOLO_ASSIST_INSTRUCTION,
  SOLO_SESSION_NOTE,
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
  it("is unchanged for kind call and for no kind", () => {
    const plain = composeInstructions({ locale: "en", profileInstructions: "x" });
    expect(
      composeInstructions({ locale: "en", profileInstructions: "x", sessionKind: "call" }),
    ).toBe(plain);
    expect(plain).not.toContain(SOLO_SESSION_NOTE);
  });

  it("inserts the solo note between the core and the profile instructions for kind solo", () => {
    const text = composeInstructions({
      locale: "en",
      profileInstructions: "x",
      sessionKind: "solo",
    });
    const core = text.indexOf("Write explanations in English");
    const note = text.indexOf("## Session");
    const profile = text.indexOf("## Profile instructions");
    expect(core).toBeGreaterThanOrEqual(0);
    expect(core).toBeLessThan(note);
    expect(note).toBeLessThan(profile);
    expect(text).toContain("nobody else is on this call");
  });

  it("appends the solo note before the general note when there is no profile", () => {
    const text = composeInstructions({
      locale: "en",
      profileInstructions: null,
      sessionKind: "solo",
    });
    expect(text.indexOf("## Session")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("## Session")).toBeLessThan(text.indexOf(GENERAL_ASK_NOTE));
  });

  it("the solo instruction never asks about another person", () => {
    expect(SOLO_ASSIST_INSTRUCTION).not.toContain("other person");
    expect(SOLO_ASSIST_INSTRUCTION).toContain("Never invent a question I did not raise.");
  });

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
