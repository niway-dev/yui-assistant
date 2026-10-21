import type { ModelEntry, ModelInputKind } from "./catalog";
import { isRunnable, MODEL_INPUT_KINDS, MODEL_TIERS, type ModelTier } from "./catalog";
import rawCatalog from "./llm-catalog.json";

export type { ModelEntry };
export { isRunnable };

/**
 * The single source of truth for which local language models this app
 * offers to run under `llama-server`. Unlike the Whisper catalog, an entry
 * here may be `verified: false` — chosen as a reasonable default but not
 * yet measured, so it carries no size or digest and `isRunnable` refuses
 * it. A later task measures these files for real and flips the flag;
 * nothing in this module may substitute a plausible number before that.
 */
export interface LlmCatalog {
  /** Bumped whenever an entry changes, so a stored selection can be reviewed against the catalog it was made from. */
  revision: number;
  models: ModelEntry[];
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Exported so its own test (`llm-catalog.test.ts`, M3, `final-review.md`)
 * can exercise the `verified: false`-with-`bytes`/`sha256` smuggle guard
 * directly, rather than only through the once-at-module-load call against
 * the real, shipped `llm-catalog.json` below — a mutation deleting either
 * throw stayed invisible against the shipped catalog alone, since no real
 * entry carries the smuggled fields to begin with.
 */
export function assertLlmCatalogEntry(value: unknown, index: number): asserts value is ModelEntry {
  if (typeof value !== "object" || value === null) {
    throw new Error(`llm-catalog.json: models[${index}] is not an object`);
  }
  const entry = value as Record<string, unknown>;
  if (typeof entry.id !== "string" || entry.id.length === 0) {
    throw new Error(`llm-catalog.json: models[${index}].id is not a non-empty string`);
  }
  if (typeof entry.file !== "string" || entry.file.length === 0) {
    throw new Error(`llm-catalog.json: models[${index}].file is not a non-empty string`);
  }
  if (
    !Array.isArray(entry.languages) ||
    entry.languages.length === 0 ||
    !entry.languages.every((language) => typeof language === "string")
  ) {
    throw new Error(`llm-catalog.json: models[${index}].languages is not a non-empty string array`);
  }
  if (typeof entry.runtime !== "string" || entry.runtime.length === 0) {
    throw new Error(`llm-catalog.json: models[${index}].runtime is not a non-empty string`);
  }
  if (typeof entry.license !== "string" || entry.license.length === 0) {
    throw new Error(`llm-catalog.json: models[${index}].license is not a non-empty string`);
  }
  if (
    !Array.isArray(entry.accepts) ||
    entry.accepts.length === 0 ||
    !entry.accepts.every((kind) => MODEL_INPUT_KINDS.includes(kind as ModelInputKind))
  ) {
    throw new Error(
      `llm-catalog.json: models[${index}].accepts is not a non-empty array of ${MODEL_INPUT_KINDS.join("/")}`,
    );
  }
  if (typeof entry.verified !== "boolean") {
    throw new Error(`llm-catalog.json: models[${index}].verified is not a boolean`);
  }
  if (entry.source !== undefined) {
    const source = entry.source as Record<string, unknown>;
    if (
      typeof source !== "object" ||
      source === null ||
      typeof source.repository !== "string" ||
      !/^[\w.-]+\/[\w.-]+$/.test(source.repository) ||
      typeof source.revision !== "string" ||
      !/^[a-f0-9]{40}$/.test(source.revision)
    )
      throw new Error(`llm-catalog.json: models[${index}].source must pin a repository and commit`);
  }
  if (entry.tier !== undefined && !MODEL_TIERS.includes(entry.tier as ModelTier)) {
    throw new Error(
      `llm-catalog.json: models[${index}].tier is not one of ${MODEL_TIERS.join("/")}`,
    );
  }
  if (
    entry.minMemoryGb !== undefined &&
    (typeof entry.minMemoryGb !== "number" ||
      !Number.isInteger(entry.minMemoryGb) ||
      entry.minMemoryGb <= 0)
  ) {
    throw new Error(`llm-catalog.json: models[${index}].minMemoryGb is not a positive integer`);
  }
  if (entry.verified) {
    if (typeof entry.bytes !== "number" || !Number.isInteger(entry.bytes) || entry.bytes <= 0) {
      throw new Error(`llm-catalog.json: models[${index}].bytes is not a positive integer`);
    }
    if (typeof entry.sha256 !== "string" || !SHA256_PATTERN.test(entry.sha256)) {
      throw new Error(`llm-catalog.json: models[${index}].sha256 is not a 64-char hex digest`);
    }
  } else {
    // The point of the flag: an unverified entry carries no number at all,
    // not a zero and not a placeholder — so a smuggled-in field is an error.
    if ("bytes" in entry) {
      throw new Error(`llm-catalog.json: models[${index}] is unverified but carries "bytes"`);
    }
    if ("sha256" in entry) {
      throw new Error(`llm-catalog.json: models[${index}] is unverified but carries "sha256"`);
    }
  }
}

function assertCatalog(value: unknown): asserts value is LlmCatalog {
  if (typeof value !== "object" || value === null) {
    throw new Error("llm-catalog.json: root is not an object");
  }
  const catalog = value as Record<string, unknown>;
  if (typeof catalog.revision !== "number" || !Number.isInteger(catalog.revision)) {
    throw new Error("llm-catalog.json: revision is not an integer");
  }
  if (!Array.isArray(catalog.models) || catalog.models.length === 0) {
    throw new Error("llm-catalog.json: models is not a non-empty array");
  }
  catalog.models.forEach((entry, index) => assertLlmCatalogEntry(entry, index));
}

/**
 * Validated once at module load. A malformed catalog throws immediately
 * rather than silently offering nothing to run.
 */
assertCatalog(rawCatalog);

export const LLM_CATALOG: LlmCatalog = rawCatalog;

export function llmCatalogEntry(id: string): ModelEntry | null {
  return LLM_CATALOG.models.find((entry) => entry.id === id) ?? null;
}

/**
 * The download URL for a verified entry that carries a pinned source —
 * mirrors `modelDownloadUrl` in `catalog.ts`, and the exact URL shape
 * `scripts/local-setup.ts`'s `downloadLlm` already builds by hand for the
 * developer setup path. Not every verified entry is guaranteed to carry
 * `source` (the type itself leaves it optional on every entry regardless of
 * `verified`), so callers must check before calling this — `llm-models.ipc.ts`
 * refuses a download for an entry with no source rather than calling this
 * and catching the throw.
 */
export function llmModelDownloadUrl(entry: Extract<ModelEntry, { verified: true }>): string {
  if (!entry.source) {
    throw new Error(`llm-catalog: "${entry.id}" has no verified download source`);
  }
  return `https://huggingface.co/${entry.source.repository}/resolve/${entry.source.revision}/${entry.file}`;
}

/**
 * The catalog's own first entry — the shipped default for
 * the LOCAL model in `AppSettings.answers`, mirroring `DEFAULT_WHISPER_MODEL_ID`
 * (`src/main/transcription/runtime-locator.ts`). Read once at module load,
 * like `LLM_CATALOG` itself; `assertCatalog` above already guarantees
 * `models` is non-empty, so this never falls through to the throw in
 * practice — it exists so a caller gets a typed `string`, not
 * `string | undefined`, without repeating the same defensive check at every
 * call site.
 */
export const DEFAULT_LLM_MODEL_ID: string = (() => {
  const entry = LLM_CATALOG.models[0];
  if (!entry) throw new Error("llm-catalog.ts: LLM_CATALOG has no entries");
  return entry.id;
})();

const GIB = 1024 ** 3;

/**
 * Whether this machine has the memory the entry is offered for (ADR-0060).
 * `null` when the entry carries no `minMemoryGb`: no minimum, no claim.
 * Marketed Mac sizes are binary gigabytes, so "16 GB" reads as 16 GiB here.
 */
export function fitsMachineMemory(entry: ModelEntry, totalMemoryBytes: number): boolean | null {
  if (entry.minMemoryGb === undefined) return null;
  return entry.minMemoryGb * GIB <= totalMemoryBytes;
}

/**
 * The model to suggest for a machine with this much memory (ADR-0060): the
 * largest Light or Balanced entry that fits, or the lightest one when none
 * fits. Heavy is offered but never suggested (ADR-0015: about twice as slow as
 * Balanced, with no measured quality gain). `null` when the reading is
 * unusable or no entry carries a tier and a minimum.
 */
export function suggestedLlmModelId(
  totalMemoryBytes: number,
  models: readonly ModelEntry[] = LLM_CATALOG.models,
): string | null {
  if (!Number.isFinite(totalMemoryBytes) || totalMemoryBytes <= 0) return null;
  const candidates = models
    .filter(
      (entry) =>
        isRunnable(entry) &&
        (entry.tier === "low" || entry.tier === "medium") &&
        entry.minMemoryGb !== undefined,
    )
    .sort((a, b) => a.minMemoryGb! - b.minMemoryGb!);
  const fitting = candidates.filter((entry) => fitsMachineMemory(entry, totalMemoryBytes));
  return (fitting.at(-1) ?? candidates[0])?.id ?? null;
}
