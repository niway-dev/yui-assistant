/**
 * The two independent axes (D14, carried per the spec's own decision-
 * inheritance table): `transcription: 'local-whisper' | 'gemini-live'` and
 * `reasoning: 'gemini' | 'local-llama'` are two separate preferences, not one
 * combined mode. Plus D12's per-profile model override within whichever
 * concrete cloud model the reasoning axis resolves to.
 *
 * Neither local Whisper nor local llama exist yet in this build (Phase 11,
 * blocked on open decision O1) — this module adds the *preference/selection
 * shape* and the resolution logic, pure and testable now, not a working
 * local transcription/reasoning engine. See `docs/progress.md`'s Phase 8
 * entry for the explicit scoping.
 */

export const TRANSCRIPTION_MODES = ["local-whisper", "gemini-live"] as const;
export type TranscriptionMode = (typeof TRANSCRIPTION_MODES)[number];

export const REASONING_MODES = ["gemini", "local-llama"] as const;
export type ReasoningMode = (typeof REASONING_MODES)[number];

export function isTranscriptionMode(value: unknown): value is TranscriptionMode {
  return typeof value === "string" && (TRANSCRIPTION_MODES as readonly string[]).includes(value);
}

export function isReasoningMode(value: unknown): value is ReasoningMode {
  return typeof value === "string" && (REASONING_MODES as readonly string[]).includes(value);
}

/** D14's own documented default combination: transcribe locally, reason in the cloud. */
export const DEFAULT_TRANSCRIPTION_MODE: TranscriptionMode = "local-whisper";
export const DEFAULT_REASONING_MODE: ReasoningMode = "gemini";

/** D9's shipped choice, reasoned about in full there — used whenever a profile does not override `model` (D12). */
export const DEFAULT_GEMINI_MODEL_ID = "gemini-2.5-flash";

export interface TranscriptionPreferences {
  transcriptionMode: TranscriptionMode;
}

/** The transcription axis has no per-profile override anywhere in the spec (D12 is reasoning-model-specific) — it is purely the global preference. */
export function resolveTranscriptionMode(preferences: TranscriptionPreferences): TranscriptionMode {
  return preferences.transcriptionMode;
}

export interface ReasoningPreferences {
  reasoningMode: ReasoningMode;
}

export interface ReasoningModeProfileInput {
  confidential: boolean;
}

/**
 * D13/D14: "A `confidential: true` profile... forces `reasoning: 'local-llama'`"
 * — regardless of the global preference. This is a *selection* concern
 * (which axis value applies), independent of `confidential-policy.ts`'s
 * separate job (whether the resolved axis is actually allowed to run right
 * now). Both exist because D13's privacy guarantee and D14's mode-forcing
 * are the same product rule stated twice, from two angles — this function
 * captures the "which mode" half, `confidential-policy.ts` the "is it safe
 * to actually construct a cloud adapter" half.
 */
export function resolveReasoningMode(
  preferences: ReasoningPreferences,
  profile: ReasoningModeProfileInput,
): ReasoningMode {
  return profile.confidential ? "local-llama" : preferences.reasoningMode;
}

/** D12: "Model selectable per profile" — an override wins over the shipped default whenever it is a real, non-blank value. */
export function resolveGeminiModelId(profileModelOverride: string | null | undefined): string {
  const trimmed = profileModelOverride?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_GEMINI_MODEL_ID;
}
