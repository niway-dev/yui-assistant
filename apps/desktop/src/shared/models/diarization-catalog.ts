import rawCatalog from "./diarization-catalog.json";

/**
 * The two diarization models this app downloads, as one pinned unit
 * (ADR-0096): CAM++ embeddings and Pyannote segmentation.
 *
 * The downloader installs both or neither (`src/main/diarization/`), so the
 * catalog pins the exact URLs, byte sizes, SHA-256 digests and licenses.
 */
export type DiarizationFileRole = "embedding" | "segmentation";

export interface DiarizationFile {
  role: DiarizationFileRole;
  file: string;
  url: string;
  bytes: number;
  sha256: string;
  license: string;
}

export interface DiarizationCatalog {
  /** Stable id for progress events and download requests. */
  id: string;
  /** The directory under `models/diarization/` — named after the checkpoint, never reused. */
  directory: string;
  files: DiarizationFile[];
}

export const DIARIZATION_FILE_ROLES: readonly DiarizationFileRole[] = ["embedding", "segmentation"];

const SHA256_PATTERN = /^[0-9a-f]{64}$/;
/** A bare file name: no separators, no `..` — it becomes a path under the model directory. */
const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function fail(field: string): never {
  throw new Error(`diarization-catalog: invalid ${field}`);
}

function isSafeName(value: unknown): value is string {
  return typeof value === "string" && FILE_NAME_PATTERN.test(value) && !value.includes("..");
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** Validates the JSON at load, so a malformed catalog fails at startup rather than mid-download. */
export function assertDiarizationCatalog(value: unknown): asserts value is DiarizationCatalog {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail("catalog");
  const catalog = value as Record<string, unknown>;
  if (typeof catalog.id !== "string" || catalog.id.length === 0) fail("id");
  if (!isSafeName(catalog.directory)) fail("directory");
  if (!Array.isArray(catalog.files) || catalog.files.length === 0) fail("files");

  const seenRoles = new Set<string>();
  for (const entry of catalog.files as unknown[]) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) fail("file entry");
    const file = entry as Record<string, unknown>;
    if (
      typeof file.role !== "string" ||
      !(DIARIZATION_FILE_ROLES as readonly string[]).includes(file.role)
    ) {
      fail("role");
    }
    if (seenRoles.has(file.role)) fail(`duplicate role ${file.role}`);
    seenRoles.add(file.role);
    if (!isSafeName(file.file)) fail("file");
    if (!isHttpsUrl(file.url)) fail(`url for ${file.file}`);
    if (typeof file.bytes !== "number" || !Number.isSafeInteger(file.bytes) || file.bytes <= 0) {
      fail(`bytes for ${file.file}`);
    }
    if (typeof file.sha256 !== "string" || !SHA256_PATTERN.test(file.sha256)) {
      fail(`sha256 for ${file.file}`);
    }
    if (typeof file.license !== "string" || file.license.length === 0) {
      fail(`license for ${file.file}`);
    }
  }
  for (const role of DIARIZATION_FILE_ROLES) {
    if (!seenRoles.has(role)) throw new Error(`diarization-catalog: missing ${role} file`);
  }
}

assertDiarizationCatalog(rawCatalog);
export const DIARIZATION_CATALOG: DiarizationCatalog = rawCatalog;

export function diarizationTotalBytes(catalog: DiarizationCatalog): number {
  return catalog.files.reduce((sum, entry) => sum + entry.bytes, 0);
}

export function diarizationFileByRole(
  catalog: DiarizationCatalog,
  role: DiarizationFileRole,
): DiarizationFile {
  const file = catalog.files.find((entry) => entry.role === role);
  if (!file) throw new Error(`diarization-catalog: missing ${role} file`);
  return file;
}
