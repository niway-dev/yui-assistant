import { describe, expect, it } from "vitest";
import {
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_REASONING_MODE,
  DEFAULT_TRANSCRIPTION_MODE,
  isReasoningMode,
  isTranscriptionMode,
  resolveGeminiModelId,
  resolveReasoningMode,
  resolveTranscriptionMode,
} from "./reasoning-selection";

describe("reasoning-selection (D12/D14 — two independent axes plus the per-profile model override)", () => {
  describe("defaults (D14, amended by ADR-0018: both halves run on this machine)", () => {
    it("default transcription mode is local-whisper", () => {
      expect(DEFAULT_TRANSCRIPTION_MODE).toBe("local-whisper");
    });

    /**
     * The rule worth keeping past this constant: a default must name
     * something a fresh install can actually reach. No Gemini API key exists
     * on a machine nobody has configured, so `gemini` here meant every job
     * resolving against the stored default failed for want of a credential.
     */
    it("default reasoning mode is local-llama, not a provider that needs a key", () => {
      expect(DEFAULT_REASONING_MODE).toBe("local-llama");
    });
  });

  describe("resolveTranscriptionMode", () => {
    it("is purely the global preference — no per-profile override exists for this axis", () => {
      expect(resolveTranscriptionMode({ transcriptionMode: "gemini-live" })).toBe("gemini-live");
      expect(resolveTranscriptionMode({ transcriptionMode: "local-whisper" })).toBe(
        "local-whisper",
      );
    });
  });

  describe("resolveReasoningMode", () => {
    it("uses the global preference for a non-confidential profile", () => {
      expect(resolveReasoningMode({ reasoningMode: "gemini" }, { confidential: false })).toBe(
        "gemini",
      );
    });

    it("D13/D14: a confidential profile always forces local-llama, regardless of the global preference", () => {
      expect(resolveReasoningMode({ reasoningMode: "gemini" }, { confidential: true })).toBe(
        "local-llama",
      );
      expect(resolveReasoningMode({ reasoningMode: "local-llama" }, { confidential: true })).toBe(
        "local-llama",
      );
    });
  });

  describe("resolveGeminiModelId (D12)", () => {
    it("falls back to the shipped default when the profile has no override", () => {
      expect(resolveGeminiModelId(undefined)).toBe(DEFAULT_GEMINI_MODEL_ID);
      expect(resolveGeminiModelId(null)).toBe(DEFAULT_GEMINI_MODEL_ID);
      expect(resolveGeminiModelId("")).toBe(DEFAULT_GEMINI_MODEL_ID);
      expect(resolveGeminiModelId("   ")).toBe(DEFAULT_GEMINI_MODEL_ID);
    });

    it("uses the profile's override, trimmed, when one is set", () => {
      expect(resolveGeminiModelId("gemini-2.5-pro")).toBe("gemini-2.5-pro");
      expect(resolveGeminiModelId("  gemini-2.5-pro  ")).toBe("gemini-2.5-pro");
    });
  });

  describe("type guards", () => {
    it("isTranscriptionMode/isReasoningMode accept only the closed set of values", () => {
      expect(isTranscriptionMode("local-whisper")).toBe(true);
      expect(isTranscriptionMode("gemini-live")).toBe(true);
      expect(isTranscriptionMode("something-else")).toBe(false);
      expect(isTranscriptionMode(42)).toBe(false);

      expect(isReasoningMode("gemini")).toBe(true);
      expect(isReasoningMode("local-llama")).toBe(true);
      expect(isReasoningMode("something-else")).toBe(false);
    });
  });
});
