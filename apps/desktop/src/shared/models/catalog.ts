import rawCatalog from "./whisper-catalog.json";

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

/**
 * The single source of truth for which Whisper model weights this app
 * offers, where they come from, and what they must hash to. Both the app
 * (this module) and `scripts/setup-local-runtimes.sh` (which reads the JSON
 * directly, at bun runtime) read from this one file. Two lists of the same
 * checksums drifting apart is a download that fails with nothing useful to
 * read — see docs/adr and the plan this catalog implements.
 *
 * Every Whisper entry is verified: its size and digest were measured before
 * being written here, so `verified` is always `true` and `bytes`/`sha256`
 * are always present.
 */
export interface WhisperModelEntry extends Extract<ModelEntry, { verified: true }> {
  /** Null until the benchmark the roadmap requires has run. Never rendered as a claim. */
  benchmark: null;
}

export interface WhisperCatalog {
  /** Bumped whenever an entry changes, so a stored selection can be reviewed against the catalog it was made from. */
  revision: number;
  /** The Hugging Face revision every entry's URL pins. */
  sourceRevision: string;
  models: WhisperModelEntry[];
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

function assertAccepts(entry: Record<string, unknown>, index: number): void {
  if (
    !Array.isArray(entry.accepts) ||
    entry.accepts.length === 0 ||
    !entry.accepts.every((kind) => MODEL_INPUT_KINDS.includes(kind as ModelInputKind))
  ) {
    throw new Error(
      `whisper-catalog.json: models[${index}].accepts is not a non-empty array of ${MODEL_INPUT_KINDS.join("/")}`,
    );
  }
}

function assertEntry(value: unknown, index: number): asserts value is WhisperModelEntry {
  if (typeof value !== "object" || value === null) {
    throw new Error(`whisper-catalog.json: models[${index}] is not an object`);
  }
  const entry = value as Record<string, unknown>;
  if (typeof entry.id !== "string" || entry.id.length === 0) {
    throw new Error(`whisper-catalog.json: models[${index}].id is not a non-empty string`);
  }
  if (entry.file !== `ggml-${entry.id}.bin`) {
    throw new Error(
      `whisper-catalog.json: models[${index}].file does not match "ggml-${entry.id}.bin"`,
    );
  }
  if (entry.verified !== true) {
    throw new Error(`whisper-catalog.json: models[${index}].verified must be true`);
  }
  if (typeof entry.bytes !== "number" || !Number.isInteger(entry.bytes) || entry.bytes <= 0) {
    throw new Error(`whisper-catalog.json: models[${index}].bytes is not a positive integer`);
  }
  if (typeof entry.sha256 !== "string" || !SHA256_PATTERN.test(entry.sha256)) {
    throw new Error(`whisper-catalog.json: models[${index}].sha256 is not a 64-char hex digest`);
  }
  if (
    !Array.isArray(entry.languages) ||
    entry.languages.length === 0 ||
    !entry.languages.every((language) => typeof language === "string")
  ) {
    throw new Error(
      `whisper-catalog.json: models[${index}].languages is not a non-empty string array`,
    );
  }
  if (typeof entry.runtime !== "string" || entry.runtime.length === 0) {
    throw new Error(`whisper-catalog.json: models[${index}].runtime is not a non-empty string`);
  }
  if (typeof entry.license !== "string" || entry.license.length === 0) {
    throw new Error(`whisper-catalog.json: models[${index}].license is not a non-empty string`);
  }
  assertAccepts(entry, index);
  if (entry.benchmark !== null) {
    throw new Error(`whisper-catalog.json: models[${index}].benchmark must be null`);
  }
}

function assertCatalog(value: unknown): asserts value is WhisperCatalog {
  if (typeof value !== "object" || value === null) {
    throw new Error("whisper-catalog.json: root is not an object");
  }
  const catalog = value as Record<string, unknown>;
  if (typeof catalog.revision !== "number" || !Number.isInteger(catalog.revision)) {
    throw new Error("whisper-catalog.json: revision is not an integer");
  }
  if (typeof catalog.sourceRevision !== "string" || catalog.sourceRevision.length === 0) {
    throw new Error("whisper-catalog.json: sourceRevision is not a non-empty string");
  }
  if (!Array.isArray(catalog.models) || catalog.models.length === 0) {
    throw new Error("whisper-catalog.json: models is not a non-empty array");
  }
  catalog.models.forEach((entry, index) => assertEntry(entry, index));
}

/**
 * Validated once at module load. A malformed catalog throws immediately
 * rather than silently offering nothing to download.
 */
assertCatalog(rawCatalog);

export const WHISPER_CATALOG: WhisperCatalog = rawCatalog;

export function catalogEntry(id: string): WhisperModelEntry | null {
  return WHISPER_CATALOG.models.find((entry) => entry.id === id) ?? null;
}

export function modelDownloadUrl(entry: WhisperModelEntry): string {
  return `https://huggingface.co/ggerganov/whisper.cpp/resolve/${WHISPER_CATALOG.sourceRevision}/${entry.file}`;
}
