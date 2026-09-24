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
}

/** Measured, not estimated: `du` on the installed directory (ADR-0017's own table). */
const PARAKEET_BYTES = 663_000_000;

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
    label: "parakeet-tdt-0.6b-v2",
    bytes: PARAKEET_BYTES,
    languages: ["en"],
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
