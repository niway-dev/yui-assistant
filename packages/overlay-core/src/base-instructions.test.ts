import { describe, expect, it } from "vitest";
import {
  BASE_INSTRUCTIONS,
  LEGACY_BASE_INSTRUCTIONS_V1,
  PROFILE_INSTRUCTIONS_SEED,
} from "./base-instructions";

describe("BASE_INSTRUCTIONS", () => {
  it("is a non-empty, static string", () => {
    expect(typeof BASE_INSTRUCTIONS).toBe("string");
    expect(BASE_INSTRUCTIONS.trim().length).toBeGreaterThan(0);
  });

  it("states the memory-assistant-not-a-teleprompter framing explicitly", () => {
    expect(LEGACY_BASE_INSTRUCTIONS_V1).toMatch(/memory assistant/i);
    expect(LEGACY_BASE_INSTRUCTIONS_V1).toMatch(/not a teleprompter/i);
  });

  it("instructs saying so rather than inventing when something is not in the notes", () => {
    expect(LEGACY_BASE_INSTRUCTIONS_V1).toMatch(/not in (the|your) notes/i);
    expect(LEGACY_BASE_INSTRUCTIONS_V1).toMatch(/inventing/i);
  });
});

describe("profile instructions seed", () => {
  it("BASE_INSTRUCTIONS is the new seed, and the legacy text is kept separately for migration", () => {
    expect(BASE_INSTRUCTIONS).toBe(PROFILE_INSTRUCTIONS_SEED);
    expect(LEGACY_BASE_INSTRUCTIONS_V1).toContain(
      "You are a memory assistant for a live conversation",
    );
    expect(PROFILE_INSTRUCTIONS_SEED).not.toContain("memory assistant");
    expect(PROFILE_INSTRUCTIONS_SEED).toContain("Describe here who you are");
  });
});
