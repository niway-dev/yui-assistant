/**
 * The two independent axes (D14, carried per the spec's own decision-
 * inheritance table): `transcription: 'local-whisper' | 'gemini-live'` and
 * `reasoning: 'gemini' | 'local-llama'` are two separate preferences, not one
 * combined mode. Plus D12's per-profile model override within whichever
 * concrete cloud model the reasoning axis resolves to.
 *
 * Local Whisper and local Parakeet transcription both run for real
 * (`apps/desktop/src/main/transcription/transcription-service.ts`). Local
 * llama reasoning's engine exists too (Phase 11 Tasks 2-4 —
 * `apps/desktop/src/main/reasoning/llama-process.ts`,
 * `.../local-provider.ts`, `apps/desktop/src/main/ai/reasoning-provider.ts`'s
 * `computeLocalReasoningAvailable`), but reports unavailable in every real
 * build today because no `llm-catalog.json` entry is verified yet (Task 7)
 * — this module itself adds only the *preference/selection shape* and the
 * resolution logic, pure and testable, independent of whether either engine
 * can actually run right now.
 */

/**
 * `local-parakeet` (2026-09-22, ADR-0017) is a second *local* engine on the
 * same axis, not a second axis: a session transcribes with exactly one of
 * them, chosen on Home before it starts, defaulting to whatever Settings
 * holds. Whisper stays because Parakeet v2 hears English only.
 */
export const TRANSCRIPTION_MODES = ["local-whisper", "local-parakeet", "gemini-live"] as const;
export type TranscriptionMode = (typeof TRANSCRIPTION_MODES)[number];

export const REASONING_MODES = ["gemini", "local-llama"] as const;
export type ReasoningMode = (typeof REASONING_MODES)[number];

export function isTranscriptionMode(value: unknown): value is TranscriptionMode {
  return typeof value === "string" && (TRANSCRIPTION_MODES as readonly string[]).includes(value);
}

export function isReasoningMode(value: unknown): value is ReasoningMode {
  return typeof value === "string" && (REASONING_MODES as readonly string[]).includes(value);
}

export const DEFAULT_TRANSCRIPTION_MODE: TranscriptionMode = "local-whisper";

/**
 * D14's documented default combination was "transcribe locally, reason in the
 * cloud". The reasoning half changed on 2026-09-24 (ADR-0018): a fresh
 * install has no Gemini API key — there is nowhere for one to come from —
 * so defaulting to `gemini` meant the app shipped pointing at a provider it
 * could not reach, and every unattended job that resolves against the stored
 * default failed with "No Gemini API key is configured yet" until somebody
 * noticed (the post-session digest did exactly that, for every session ever
 * recorded, until ADR-0019).
 *
 * `local-llama` can also be unavailable, on a machine where `setup:local`
 * has not run — but it fails with an instruction that machine can act on
 * ("Run bun run setup:local"), and it is what the repository's own setup
 * installs. A default should name the thing the product is set up to do.
 *
 * `gemini` remains a first-class choice; it is simply no longer what someone
 * who has chosen nothing gets.
 */
export const DEFAULT_REASONING_MODE: ReasoningMode = "local-llama";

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
