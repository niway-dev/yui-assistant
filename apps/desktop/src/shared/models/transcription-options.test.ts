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
    // Whisper is the other shape: it takes the language the app pins.
    for (const option of TRANSCRIPTION_OPTIONS.filter((o) => o.mode === "local-whisper")) {
      expect(option.detectsLanguage).toBeUndefined();
    }
  });
});

describe("languageCoverage", () => {
  it("summarizes a long list as a count, because 25 tags is not readable", () => {
    expect(languageCoverage(parakeet!)).toEqual({ kind: "count", count: 25 });
  });

  it("spells out a short list", () => {
    const englishOnly = TRANSCRIPTION_OPTIONS.find((o) => o.modelId === "small.en");
    expect(languageCoverage(englishOnly!)).toEqual({ kind: "list", languages: ["en"] });
  });

  it("keeps an all-languages claim its own answer rather than a count", () => {
    const multilingual = TRANSCRIPTION_OPTIONS.find((o) => o.languages.includes("*"));
    expect(languageCoverage(multilingual!)).toEqual({ kind: "all" });
  });
});
