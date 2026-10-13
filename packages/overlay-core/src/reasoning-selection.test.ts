import { describe, expect, it } from "vitest";
import {
  ANTHROPIC_FALLBACK_MODEL_IDS,
  DEFAULT_ANTHROPIC_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_OPENAI_MODEL_ID,
  GEMINI_FALLBACK_MODEL_IDS,
  OPENAI_FALLBACK_MODEL_IDS,
  geminiModelChain,
  openaiModelChain,
  DEFAULT_REASONING_MODE,
  DEFAULT_TRANSCRIPTION_MODE,
  isReasoningMode,
  isRetiredTranscriptionMode,
  anthropicModelChain,
  isTranscriptionMode,
  migrateTranscriptionMode,
  resolveAnthropicModelId,
  resolveGeminiModelId,
  resolveReasoningMode,
  resolveTranscriptionMode,
} from "./reasoning-selection";

describe("reasoning-selection (D12/D14 — two independent axes plus the per-profile model override)", () => {
  describe("defaults (D14, amended by ADR-0018: both halves run on this machine)", () => {
    it("default transcription mode is the only local engine left", () => {
      // Was local-whisper until ADR-0025 removed that engine. A default has to
      // name something an engine implements.
      expect(DEFAULT_TRANSCRIPTION_MODE).toBe("local-parakeet");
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
      expect(resolveTranscriptionMode({ transcriptionMode: "local-parakeet" })).toBe(
        "local-parakeet",
      );
    });
  });

  describe("a retired transcription mode", () => {
    it("does not validate as a mode, so nothing resolves an engine for it", () => {
      // The point of keeping it out of TRANSCRIPTION_MODES: a stored
      // "local-whisper" must not reach `transcriptionEngineFor`, which throws.
      expect(isTranscriptionMode("local-whisper")).toBe(false);
      expect(isRetiredTranscriptionMode("local-whisper")).toBe(true);
    });

    it("migrates to the only local engine left, and says where it came from", () => {
      // A machine that chose Whisper before ADR-0025 has this in settings.json
      // and in every session record it wrote. It has to mean something.
      expect(migrateTranscriptionMode("local-whisper")).toEqual({
        mode: "local-parakeet",
        migratedFrom: "local-whisper",
      });
    });

    it("leaves a live mode alone", () => {
      expect(migrateTranscriptionMode("gemini-live")).toEqual({
        mode: "gemini-live",
        migratedFrom: null,
      });
    });

    it("treats an unrecognised value as absent, not as retired", () => {
      // "garbage" is a corrupt record; "local-whisper" is a decision we
      // removed. Reporting both as a migration would hide file corruption.
      expect(migrateTranscriptionMode("garbage")).toEqual({
        mode: DEFAULT_TRANSCRIPTION_MODE,
        migratedFrom: null,
      });
      expect(migrateTranscriptionMode(undefined)).toEqual({
        mode: DEFAULT_TRANSCRIPTION_MODE,
        migratedFrom: null,
      });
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

    it("ignores an override that is not a gemini-* id (ADR-0039)", () => {
      expect(resolveGeminiModelId("gpt-6-sol")).toBe(DEFAULT_GEMINI_MODEL_ID);
      expect(resolveGeminiModelId("claude-sonnet-5-5")).toBe(DEFAULT_GEMINI_MODEL_ID);
    });

    it("runs Gemini 3.8 Flash by default and falls back only to Flash-Lite (ADR-0039)", () => {
      expect(DEFAULT_GEMINI_MODEL_ID).toBe("gemini-3.8-flash");
      expect(GEMINI_FALLBACK_MODEL_IDS).toEqual(["gemini-3.5-flash-lite"]);
      expect(geminiModelChain("gemini-3.8-flash")).toEqual([
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite",
      ]);
    });
  });

  describe("the openai mode (ADR-0030, default amended 2026-10-13)", () => {
    it("runs GPT-6.1 Sol by default and falls back to GPT-6 Luna", () => {
      expect(DEFAULT_OPENAI_MODEL_ID).toBe("gpt-6.1-sol");
      expect(OPENAI_FALLBACK_MODEL_IDS).toEqual(["gpt-6-luna"]);
      expect(openaiModelChain("gpt-6.1-sol")).toEqual(["gpt-6.1-sol", "gpt-6-luna"]);
    });
  });

  describe("the anthropic mode (ADR-0031)", () => {
    it("runs Claude Sonnet 5.5 by default and falls back to Claude Haiku 5.5", () => {
      expect(DEFAULT_ANTHROPIC_MODEL_ID).toBe("claude-sonnet-5-5");
      expect(ANTHROPIC_FALLBACK_MODEL_IDS).toEqual(["claude-haiku-5-5"]);
      expect(anthropicModelChain("claude-sonnet-5-5")).toEqual([
        "claude-sonnet-5-5",
        "claude-haiku-5-5",
      ]);
    });

    it("does not try the requested model twice when it is already the fallback", () => {
      expect(anthropicModelChain("claude-haiku-5-5")).toEqual(["claude-haiku-5-5"]);
    });

    it("takes only a claude-* profile override, trimmed; anything else falls back to the default", () => {
      expect(resolveAnthropicModelId("  claude-opus-5-5 ")).toBe("claude-opus-5-5");
      expect(resolveAnthropicModelId("gemini-3.5-flash")).toBe(DEFAULT_ANTHROPIC_MODEL_ID);
      expect(resolveAnthropicModelId("gpt-6-sol")).toBe(DEFAULT_ANTHROPIC_MODEL_ID);
      expect(resolveAnthropicModelId(null)).toBe(DEFAULT_ANTHROPIC_MODEL_ID);
      expect(resolveAnthropicModelId("   ")).toBe(DEFAULT_ANTHROPIC_MODEL_ID);
    });
  });

  describe("type guards", () => {
    it("isTranscriptionMode/isReasoningMode accept only the closed set of values", () => {
      expect(isTranscriptionMode("local-parakeet")).toBe(true);
      expect(isTranscriptionMode("gemini-live")).toBe(true);
      // Retired, not accepted — see "a retired transcription mode" below.
      expect(isTranscriptionMode("local-whisper")).toBe(false);
      expect(isTranscriptionMode("something-else")).toBe(false);
      expect(isTranscriptionMode(42)).toBe(false);

      expect(isReasoningMode("gemini")).toBe(true);
      expect(isReasoningMode("local-llama")).toBe(true);
      expect(isReasoningMode("anthropic")).toBe(true);
      expect(isReasoningMode("something-else")).toBe(false);
    });
  });
});
