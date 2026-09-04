import { describe, expect, it } from "vitest";
import { ECHO_FIXTURES, HALLUCINATION_FIXTURES } from "./text-fixtures";

describe("ECHO_FIXTURES", () => {
  it("is non-empty and has unique labels", () => {
    expect(ECHO_FIXTURES.length).toBeGreaterThan(0);
    expect(new Set(ECHO_FIXTURES.map((f) => f.label)).size).toBe(ECHO_FIXTURES.length);
  });

  it("includes at least one positive and one negative case", () => {
    expect(ECHO_FIXTURES.some((f) => f.expectedEcho)).toBe(true);
    expect(ECHO_FIXTURES.some((f) => !f.expectedEcho)).toBe(true);
  });
});

describe("HALLUCINATION_FIXTURES", () => {
  it("is non-empty and has unique labels", () => {
    expect(HALLUCINATION_FIXTURES.length).toBeGreaterThan(0);
    expect(new Set(HALLUCINATION_FIXTURES.map((f) => f.label)).size).toBe(
      HALLUCINATION_FIXTURES.length,
    );
  });

  it("includes at least one keep and one drop case", () => {
    expect(HALLUCINATION_FIXTURES.some((f) => f.expectedKeep)).toBe(true);
    expect(HALLUCINATION_FIXTURES.some((f) => !f.expectedKeep)).toBe(true);
  });
});
