import type { TranscriptionMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import { WHISPER_CATALOG } from "./catalog";

/**
 * Every engine-and-model pair a session can transcribe with, as one list
 * (ADR-0017).
 *
 * One list rather than two controls, because they are one decision: "Whisper"
 * alone does not say whether this session hears 99 languages or only English —
 * `small.en` and `large-v3-turbo` differ on exactly that, and by 1.1 GB.
 * Splitting engine and model across two rows would let a person pick a
 * combination whose consequences they never saw.
 *
 * Shared between Home (which offers the choice) and the Settings default, so
 * the two lists cannot drift.
 *
 * Parakeet contributes a single option: the engine ships one model, so there
 * is nothing to choose within it and `modelId` stays undefined rather than
 * inventing a catalog entry for a file no catalog describes.
 */
export interface TranscriptionOption {
  /** Stable value for a `<select>`; `"<mode>"` or `"<mode>:<modelId>"`. */
  value: string;
  mode: TranscriptionMode;
  /** Absent for an engine that ships one model. */
  modelId?: string;
  /** What to show as the option's name — the model, not the vendor. */
  label: string;
  /** Bytes on disk, for the size a person is agreeing to keep. */
  bytes: number;
  /** BCP-47-ish tags from the catalog; `["*"]` means the model's card claims all of them. */
  languages: readonly string[];
  /**
   * Whether the engine picks the language itself from the audio, with no
   * language to send it. True for the Parakeet transducer, which exposes no
   * language argument at all: it transcribes what it hears among the languages
   * it knows. Whisper is the other shape — it takes a language, and this app
   * pins it (`TRANSCRIPTION_LANGUAGE`) because per-segment `auto` misread
   * short clips. The distinction is the model's, not a preference, so a
   * session cannot set it.
   */
  detectsLanguage?: boolean;
}

/** Measured, not estimated: `du -sh` on the installed v3 directory (642 MiB). */
const PARAKEET_BYTES = 673_000_000;

/**
 * The 25 languages the `parakeet-tdt-0.6b-v3` model card claims, not `["*"]`:
 * the list is long but finite, and Japanese or Mandarin speech would come back
 * as confident nonsense in one of these. Stating it lets the UI say "25
 * languages" and `optionSpeaks` answer honestly for any one of them.
 */
const PARAKEET_V3_LANGUAGES = [
  "bg",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "et",
  "fi",
  "fr",
  "hr",
  "hu",
  "it",
  "lt",
  "lv",
  "mt",
  "nl",
  "pl",
  "pt",
  "ro",
  "ru",
  "sk",
  "sl",
  "sv",
  "uk",
] as const;

export const TRANSCRIPTION_OPTIONS: readonly TranscriptionOption[] = [
  ...WHISPER_CATALOG.models.map((entry) => ({
    value: `local-whisper:${entry.id}`,
    mode: "local-whisper" as const,
    modelId: entry.id,
    label: entry.id,
    bytes: entry.bytes,
    languages: entry.languages,
  })),
  {
    value: "local-parakeet",
    mode: "local-parakeet" as const,
    label: "parakeet-tdt-0.6b-v3",
    bytes: PARAKEET_BYTES,
    languages: PARAKEET_V3_LANGUAGES,
    detectsLanguage: true,
  },
];

/**
 * The same options, with the ones this machine cannot run sunk to the bottom
 * (ADR-0018).
 *
 * A dropdown's first entry is read as the recommended one whether or not it
 * is selected, so an engine whose runtime is not installed leading the list
 * points people at the one thing that cannot work. It still *appears* —
 * hiding it would hide the gap, and the option says how to install it — it
 * just stops going first.
 *
 * `installed` returns `null` while the engine list is still loading: unknown
 * is not "missing", so an option in that state keeps its catalog position
 * rather than jumping to the bottom and back as the answer arrives.
 *
 * `Array.prototype.sort` is stable, so options that rank equally stay in
 * catalog order — the order is a demotion, never a reshuffle.
 */
export function transcriptionOptionsByAvailability(
  installed: (mode: TranscriptionMode) => boolean | null,
): readonly TranscriptionOption[] {
  const rank = (option: TranscriptionOption): number => (installed(option.mode) === false ? 1 : 0);
  return [...TRANSCRIPTION_OPTIONS].sort((a, b) => rank(a) - rank(b));
}

/** The option a stored `(mode, modelId)` pair names, or `null` when nothing matches it. */
export function transcriptionOptionFor(
  mode: TranscriptionMode,
  modelId: string | undefined,
): TranscriptionOption | null {
  if (mode === "local-whisper") {
    return TRANSCRIPTION_OPTIONS.find((o) => o.mode === mode && o.modelId === modelId) ?? null;
  }
  return TRANSCRIPTION_OPTIONS.find((o) => o.mode === mode) ?? null;
}

/** Splits a `<select>` value back into what a session stores. */
export function parseTranscriptionValue(value: string): {
  mode: TranscriptionMode;
  modelId?: string;
} | null {
  const option = TRANSCRIPTION_OPTIONS.find((o) => o.value === value);
  if (!option) return null;
  return option.modelId === undefined
    ? { mode: option.mode }
    : { mode: option.mode, modelId: option.modelId };
}

/** Whether this option can transcribe the app's locked language (`TRANSCRIPTION_LANGUAGE`). */
export function optionSpeaks(option: TranscriptionOption, language: string): boolean {
  return option.languages.includes("*") || option.languages.includes(language);
}

/**
 * How to state an option's language coverage, decided here so Home and
 * Settings cannot describe the same model differently.
 *
 * A short list reads better spelled out ("en only"); Parakeet v3's 25 tags
 * spelled out is a wall of text nobody reads, so past `LANGUAGE_LIST_MAX` the
 * honest summary is the count. `"*"` stays its own answer rather than a count,
 * because "all" is a claim about languages the card never enumerates.
 */
const LANGUAGE_LIST_MAX = 3;

export type LanguageCoverage =
  | { kind: "all" }
  | { kind: "list"; languages: readonly string[] }
  | { kind: "count"; count: number };

export function languageCoverage(option: TranscriptionOption): LanguageCoverage {
  if (option.languages.includes("*")) return { kind: "all" };
  if (option.languages.length > LANGUAGE_LIST_MAX)
    return { kind: "count", count: option.languages.length };
  return { kind: "list", languages: option.languages };
}
