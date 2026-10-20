/**
 * A kind of input a model can be given. Text-only entries refuse an image
 * rather than dropping it silently.
 */
export type ModelInputKind = "text" | "image";

export const MODEL_INPUT_KINDS: readonly ModelInputKind[] = ["text", "image"];

/** Hardware classes a language model is offered for: light laptops to high-memory machines. */
export const MODEL_TIERS = ["low", "medium", "high"] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

/**
 * The fields every catalog entry carries regardless of whether it has been
 * measured yet — shared by the Whisper catalog and the language-model
 * catalog (`llm-catalog.ts`).
 */
interface ModelEntryFields {
  id: string;
  file: string;
  /** BCP-47 tags, or ["*"] for the multilingual models. */
  languages: string[];
  /** The runtime tag (whisper.cpp or llama.cpp) this weight file is known to run under. */
  runtime: string;
  license: string;
  /** What the entry can be given. Text-only entries refuse an image rather than dropping it. */
  accepts: readonly ModelInputKind[];
  /** Pinned Hugging Face source for language-model setup. */
  source?: { repository: string; revision: string };
  /** Language models only: the hardware class the entry is offered for. */
  tier?: ModelTier;
  /**
   * Language models only: the smallest Mac memory, in GB, the entry is offered
   * for (ADR-0060). Absent means no minimum was set, so no fit claim is made.
   */
  minMemoryGb?: number;
}

/**
 * A catalog entry. `verified: false` means its size and digest have not
 * been measured yet, so the entry carries neither field at all — not a
 * zero, not a placeholder, not a number copied from documentation. Only
 * `isRunnable` narrows a `ModelEntry` to the measured half that may
 * download or run.
 */
export type ModelEntry =
  | (ModelEntryFields & { verified: true; bytes: number; sha256: string })
  | (ModelEntryFields & { verified: false });

export function isRunnable(entry: ModelEntry): entry is Extract<ModelEntry, { verified: true }> {
  return entry.verified;
}
