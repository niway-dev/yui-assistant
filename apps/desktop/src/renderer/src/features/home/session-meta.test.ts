import { describe, expect, it } from "vitest";
import { formatSessionDate, sessionMinutes } from "./session-meta";

describe("session-meta", () => {
  it("formats the day and short month in the given locale", () => {
    const at = Date.UTC(2026, 8, 3, 12);
    expect(formatSessionDate("en", at)).toBe("Sep 3");
    expect(formatSessionDate("es", at)).toMatch(/3 sept?\.?/i);
  });

  it("rounds a session's length to whole minutes and never goes negative", () => {
    expect(sessionMinutes(0, 42 * 60_000)).toBe(42);
    expect(sessionMinutes(0, 42 * 60_000 + 29_000)).toBe(42);
    expect(sessionMinutes(0, 42 * 60_000 + 31_000)).toBe(43);
    expect(sessionMinutes(10, 0)).toBe(0);
  });
});
