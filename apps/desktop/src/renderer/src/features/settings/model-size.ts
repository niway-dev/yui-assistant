const MB = 1024 * 1024;
const GB = MB * 1024;

/**
 * A size fact from a catalog's byte count, formatted for reading — never a
 * value copied from documentation. Binary units (1024-based), matching what
 * actually lands on disk. Shared by `model-section.tsx` (the transcription
 * control) and `language-model-section.tsx` (the reasoning control): the one
 * genuinely identical piece between the two — everything else about a row's
 * readiness (verified/unverified, on disk, downloading) differs enough
 * between the two catalogs that forcing a shared row component would be the
 * "wrapper that fits both by accident" the plan's own self-review warns
 * against.
 */
export function formatModelSize(bytes: number): string {
  if (bytes >= GB) {
    const value = bytes / GB;
    return `${value < 10 ? value.toFixed(1) : Math.round(value)} GB`;
  }
  return `${Math.round(bytes / MB)} MB`;
}

/**
 * A machine's physical memory as Macs are sold: whole binary gigabytes
 * ("16 GB"), so it reads the same as the catalog's `minMemoryGb` (ADR-0060).
 */
export function formatMemory(bytes: number): string {
  return `${Math.round(bytes / GB)} GB`;
}
