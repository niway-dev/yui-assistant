/**
 * Two independent axes (D14): `transcription: 'local-whisper' | 'gemini-live'`
 * and `reasoning: 'gemini' | 'local-llama'`. Re-exported here, unchanged,
 * from the pure package — this file does not define its own DTO layer for
 * these (unlike `profiles.ts`) since they are already exactly what crosses
 * the IPC boundary and what `AppSettings` stores: plain string-union values,
 * no revision/conflict concerns to translate.
 */
export {
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_REASONING_MODE,
  DEFAULT_TRANSCRIPTION_MODE,
  isReasoningMode,
  isTranscriptionMode,
  REASONING_MODES,
  TRANSCRIPTION_MODES,
} from "@invisible-assistant/overlay-core/reasoning-selection";
export type {
  ReasoningMode,
  TranscriptionMode,
} from "@invisible-assistant/overlay-core/reasoning-selection";
