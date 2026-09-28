import { describe, expect, it } from "vitest";
import {
  languageCoverage,
  optionSpeaks,
  transcriptionOptionFor,
  TRANSCRIPTION_OPTIONS,
} from "./transcription-options";

const parakeet = transcriptionOptionFor("local-parakeet", undefined);

describe("the Parakeet option", () => {
  it("names the checkpoint that is actually installed", () => {
    // The directory `sherpa-process.ts` launches from is named after this
    // label; a session that says v3 and decodes with v2's tokens is the
    // failure this pins down.
    expect(parakeet?.label).toBe("parakeet-tdt-0.6b-v3");
  });

  it("claims 25 named languages, not every language", () => {
    expect(parakeet?.languages).toHaveLength(25);
    expect(parakeet?.languages).not.toContain("*");
    // The two that matter to this owner, and one the model cannot hear.
    expect(optionSpeaks(parakeet!, "en")).toBe(true);
    expect(optionSpeaks(parakeet!, "es")).toBe(true);
    expect(optionSpeaks(parakeet!, "ja")).toBe(false);
  });

  it("decides its own language, so nothing can be told to it", () => {
    expect(parakeet?.detectsLanguage).toBe(true);
    // The flag is per-option, not a global: an engine that *is* told a
    // language would leave it unset. None exists since ADR-0025, so this
    // asserts the shape rather than a second engine's behaviour.
    expect(TRANSCRIPTION_OPTIONS.every((o) => o.detectsLanguage === true)).toBe(true);
  });
});

describe("languageCoverage", () => {
  it("summarizes a long list as a count, because 25 tags is not readable", () => {
    expect(languageCoverage(parakeet!)).toEqual({ kind: "count", count: 25 });
  });

  it("spells out a short list", () => {
    // No shipped option has a short list since ADR-0025 removed Whisper's
    // `small.en`, so the branch is exercised against a constructed option —
    // it is reachable by any future engine, and losing the test with the
    // engine would leave the helper half-covered.
    const englishOnly = { ...parakeet!, languages: ["en"] as const };
    expect(languageCoverage(englishOnly)).toEqual({ kind: "list", languages: ["en"] });
  });

  it("keeps an all-languages claim its own answer rather than a count", () => {
    const multilingual = { ...parakeet!, languages: ["*"] as const };
    expect(languageCoverage(multilingual)).toEqual({ kind: "all" });
  });
});
