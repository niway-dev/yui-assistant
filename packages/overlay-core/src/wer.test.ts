import { describe, expect, it } from "vitest";
import { tokenizeForWer, wordErrorRate } from "./wer";

describe("wordErrorRate", () => {
  it("is 0 for an identical transcript, case- and punctuation-insensitive", () => {
    expect(wordErrorRate("We can ship on Friday.", "we can ship on friday").wer).toBe(0);
  });
  it("counts substitutions, deletions and insertions", () => {
    const r = wordErrorRate("we can ship on friday", "we cannot ship friday now");
    expect(r).toEqual({
      wer: 3 / 5,
      substitutions: 1,
      deletions: 1,
      insertions: 1,
      referenceWords: 5,
    });
  });
  it("tokenizes on unicode letters/digits keeping apostrophes", () => {
    expect(tokenizeForWer("Don't — stop; 42!")).toEqual(["don't", "stop", "42"]);
  });
  it("treats an empty reference as wer 0 when hypothesis is empty, 1 otherwise", () => {
    expect(wordErrorRate("", "").wer).toBe(0);
    expect(wordErrorRate("", "noise").wer).toBe(1);
  });
});
