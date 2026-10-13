import { describe, expect, it } from "vitest";
import {
  IMPLEMENTED_TRANSCRIPTION_MODES,
  isImplementedTranscriptionMode,
  TRANSCRIPTION_MODES,
} from "./ai";

describe("implemented transcription modes", () => {
  it("is the one list Settings, Home and main read: Parakeet is built, Gemini Live is not", () => {
    expect(isImplementedTranscriptionMode("local-parakeet")).toBe(true);
    expect(isImplementedTranscriptionMode("gemini-live")).toBe(false);
    expect(isImplementedTranscriptionMode("local-whisper")).toBe(false);
  });

  it("only names modes that exist", () => {
    for (const mode of IMPLEMENTED_TRANSCRIPTION_MODES) {
      expect(TRANSCRIPTION_MODES as readonly string[]).toContain(mode);
    }
  });
});
