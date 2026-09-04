import { describe, expect, it } from "vitest";
import { BASE_INSTRUCTIONS } from "./base-instructions";

describe("BASE_INSTRUCTIONS", () => {
  it("is a non-empty, static string", () => {
    expect(typeof BASE_INSTRUCTIONS).toBe("string");
    expect(BASE_INSTRUCTIONS.trim().length).toBeGreaterThan(0);
  });

  it("states the memory-assistant-not-a-teleprompter framing explicitly", () => {
    expect(BASE_INSTRUCTIONS).toMatch(/memory assistant/i);
    expect(BASE_INSTRUCTIONS).toMatch(/not a teleprompter/i);
  });

  it("instructs saying so rather than inventing when something is not in the notes", () => {
    expect(BASE_INSTRUCTIONS).toMatch(/not in (the|your) notes/i);
    expect(BASE_INSTRUCTIONS).toMatch(/inventing/i);
  });
});
