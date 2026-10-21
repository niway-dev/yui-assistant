import {
  isReasoningMode,
  type ReasoningMode,
  type TranscriptionMode,
} from "@invisible-assistant/overlay-core/reasoning-selection";

/**
 * Two independent axes (D14): `transcription: 'local-whisper' | 'gemini-live'`
 * and `reasoning: 'gemini' | 'local-llama'`. Re-exported here, unchanged,
 * from the pure package — this file does not define its own DTO layer for
 * these (unlike `profiles.ts`) since they are already exactly what crosses
 * the IPC boundary and what `AppSettings` stores: plain string-union values,
 * no revision/conflict concerns to translate.
 */
export {
  DEFAULT_ANTHROPIC_MODEL_ID,
  DEFAULT_OPENAI_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_REASONING_MODE,
  DEFAULT_TRANSCRIPTION_MODE,
  isReasoningMode,
  isTranscriptionMode,
  migrateTranscriptionMode,
  REASONING_MODES,
  TRANSCRIPTION_MODES,
} from "@invisible-assistant/overlay-core/reasoning-selection";
export type {
  ReasoningMode,
  TranscriptionMode,
} from "@invisible-assistant/overlay-core/reasoning-selection";

/**
 * The single language Whisper transcribes to, locked to English (2026-09-21):
 * per-segment `auto` detection misread short or noisy clips as Russian or
 * German and rendered Spanish speech as English translations in the first
 * real sessions. Desktop-specific (whisper-server's `language` request field,
 * not a shared reasoning/transcription axis), so it lives here rather than in
 * `overlay-core`. The one source of truth for both
 * `src/main/transcription/whisper-server-transcription.ts`'s request and
 * Home's "Spoken language" select — the renderer must import this from
 * `@shared/types`, never from main.
 */
export const TRANSCRIPTION_LANGUAGE = "en";

/**
 * The transcription modes an engine implements today, in the order Home lists
 * them. Every other `TRANSCRIPTION_MODES` value is listed but not built
 * (`gemini-live`): Settings disables it, Home refuses to start it, and main
 * refuses it too. One list, so the three can never disagree.
 */
export const IMPLEMENTED_TRANSCRIPTION_MODES = [
  "local-parakeet",
] as const satisfies readonly TranscriptionMode[];

export function isImplementedTranscriptionMode(mode: string): boolean {
  return (IMPLEMENTED_TRANSCRIPTION_MODES as readonly string[]).includes(mode);
}
export type TranscriptionLanguage = typeof TRANSCRIPTION_LANGUAGE;

/**
 * Whether answers may run in the cloud at all: Yui's hosted Cloud and the
 * own-key providers (Gemini, OpenAI, Anthropic). `false` until the hosted
 * cloud model ships (ADR-0068): every surface that chooses where answers run
 * draws the cloud options disabled with "Coming soon", a stored cloud mode is
 * read back as `local-llama`, and main refuses a cloud mode at
 * `settings:update`, at `session:start` and when it resolves a provider.
 * The cloud adapters in `src/main/ai/` stay, unreached, for the day this flips.
 *
 * Development escape hatch: `VITE_YUI_CLOUD_ANSWERS=on` in `apps/desktop/.env`
 * turns cloud answers back on in `bun run dev` only. `import.meta.env.DEV` is
 * `false` in every packaged build, so a release can never ship with it on.
 * `VITE_` is the one prefix electron-vite exposes to main and the renderer
 * alike, so both sides read the same value.
 */
export const CLOUD_ANSWERS_AVAILABLE: boolean =
  import.meta.env.DEV === true && import.meta.env.VITE_YUI_CLOUD_ANSWERS === "on";

/** The reasoning mode every unavailable one is read back as while cloud answers are off. */
export const LOCAL_REASONING_MODE = "local-llama" satisfies ReasoningMode;

/** Whether a reasoning mode can run in this build: the local one always, a cloud one only once cloud answers ship. */
export function isAvailableReasoningMode(value: unknown): value is ReasoningMode {
  return isReasoningMode(value) && (value === LOCAL_REASONING_MODE || CLOUD_ANSWERS_AVAILABLE);
}

/**
 * What a stored reasoning mode means now. A cloud mode saved before ADR-0068
 * becomes `local-llama` instead of the corrupt-value fallback, and the mapping
 * is returned so a caller can log it, the way `migrateTranscriptionMode` does
 * for a retired transcription engine. Anything that is not a reasoning mode at
 * all gets `fallback`.
 */
export function migrateReasoningMode(
  value: unknown,
  fallback: ReasoningMode,
): { mode: ReasoningMode; migratedFrom: ReasoningMode | null } {
  if (isAvailableReasoningMode(value)) return { mode: value, migratedFrom: null };
  if (isReasoningMode(value)) return { mode: LOCAL_REASONING_MODE, migratedFrom: value };
  return {
    mode: isAvailableReasoningMode(fallback) ? fallback : LOCAL_REASONING_MODE,
    migratedFrom: null,
  };
}
