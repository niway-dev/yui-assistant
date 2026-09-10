import rawCatalog from "./whisper-catalog.json";

/**
 * The single source of truth for which Whisper model weights this app
 * offers, where they come from, and what they must hash to. Both the app
 * (this module) and `scripts/setup-local-runtimes.sh` (which reads the JSON
 * directly, at bun runtime) read from this one file. Two lists of the same
 * checksums drifting apart is a download that fails with nothing useful to
 * read — see docs/adr and the plan this catalog implements.
 */
export interface WhisperModelEntry {
  id: string;
  file: string;
  /** Exact size on disk. Progress is a fraction of this, so a wrong value is a lying progress bar. */
  bytes: number;
  sha256: string;
  /** BCP-47 tags, or ["*"] for the multilingual models. */
  languages: string[];
  /** The whisper.cpp tag this weight file is known to run under. */
  runtime: string;
  license: string;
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
