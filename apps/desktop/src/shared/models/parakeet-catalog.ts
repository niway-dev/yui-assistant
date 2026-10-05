import rawCatalog from "./parakeet-catalog.json";

/**
 * The Parakeet checkpoint this app downloads (ADR-0022), as one pinned unit.
 *
 * Unlike a language-model entry, this is a *directory* of four files that are
 * only meaningful together: a v3 encoder beside v2's tokens decodes to noise.
 * So the catalog pins them as one checkpoint — one repository revision, one
 * directory name — and the downloader installs them all or none
 * (`src/main/transcription/parakeet-download.ts`).
 *
 * Both the app and `scripts/setup-local-sherpa.sh` read this file, so the
 * development script and the in-app download cannot disagree about which
 * bytes are the right ones.
 */
export interface ParakeetFile {
  file: string;
  bytes: number;
  sha256: string;
}

export interface ParakeetCatalog {
  /** Stable id for progress events and download requests. */
  id: string;
  /** The directory under `models/parakeet/` — named after the checkpoint, never reused. */
  directory: string;
  source: { repository: string; revision: string };
  license: string;
  files: ParakeetFile[];
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const REVISION_PATTERN = /^[0-9a-f]{40}$/;
/** A bare file name: no separators, no `..` — it becomes a path under the model directory. */
const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function fail(field: string): never {
  throw new Error(`parakeet-catalog: invalid ${field}`);
}

/** Validates the JSON at load, so a malformed catalog fails at startup rather than mid-download. */
export function assertParakeetCatalog(value: unknown): asserts value is ParakeetCatalog {
  if (typeof value !== "object" || value === null) fail("catalog");
  const catalog = value as Record<string, unknown>;
  if (typeof catalog.id !== "string" || catalog.id.length === 0) fail("id");
  if (typeof catalog.directory !== "string" || !FILE_NAME_PATTERN.test(catalog.directory)) {
    fail("directory");
  }
  if (typeof catalog.license !== "string" || catalog.license.length === 0) fail("license");
  const source = catalog.source as Record<string, unknown> | undefined;
  if (typeof source?.repository !== "string" || source.repository.length === 0) {
    fail("source.repository");
  }
  if (typeof source.revision !== "string" || !REVISION_PATTERN.test(source.revision)) {
    fail("source.revision");
  }
  if (!Array.isArray(catalog.files) || catalog.files.length === 0) fail("files");
  for (const entry of catalog.files as Record<string, unknown>[]) {
    if (
      typeof entry.file !== "string" ||
      !FILE_NAME_PATTERN.test(entry.file) ||
      entry.file.includes("..")
    ) {
      fail("file");
    }
    if (typeof entry.bytes !== "number" || !Number.isInteger(entry.bytes) || entry.bytes <= 0) {
      fail(`bytes for ${entry.file}`);
    }
    if (typeof entry.sha256 !== "string" || !SHA256_PATTERN.test(entry.sha256)) {
      fail(`sha256 for ${entry.file}`);
    }
  }
}

assertParakeetCatalog(rawCatalog);
export const PARAKEET_CATALOG: ParakeetCatalog = rawCatalog;

export function parakeetTotalBytes(catalog: ParakeetCatalog): number {
  return catalog.files.reduce((sum, entry) => sum + entry.bytes, 0);
}

export function parakeetFileDownloadUrl(catalog: ParakeetCatalog, file: string): string {
  return `https://huggingface.co/${catalog.source.repository}/resolve/${catalog.source.revision}/${file}`;
}
