import type { TranscriptionMode } from "@invisible-assistant/overlay-core/reasoning-selection";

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
