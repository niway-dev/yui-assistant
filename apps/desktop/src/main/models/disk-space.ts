import { statfs } from "node:fs/promises";

/**
 * The disk-space gate for every in-app model download
 * (`docs/specs/2026-09-21-local-usability-roadmap.md` §1, "Disk-space
 * check"). A pure formula plus one real syscall, kept in their own
 * functions so the formula itself is unit-testable without touching a real
 * filesystem — `checkDiskSpace` below is the only piece that does.
 */

/** Never below this many bytes, even for a tiny catalog entry. */
export const DISK_SPACE_MIN_MARGIN_BYTES = 1024 ** 3; // 1 GiB

/** Of the download's total size, whichever margin is larger wins. */
export const DISK_SPACE_MARGIN_FRACTION = 0.1;

/**
 * `max(1 GiB, 10% of bytes)` — the roadmap's own formula. A small model
 * still gets a full 1 GiB cushion; a large one gets a cushion that scales
 * with it, since a bigger transfer has more room to leave a bigger stray
 * partial or fragmented free space behind.
 */
export function downloadMargin(totalBytes: number): number {
  return Math.max(DISK_SPACE_MIN_MARGIN_BYTES, Math.ceil(totalBytes * DISK_SPACE_MARGIN_FRACTION));
}

/**
 * `required = entry.bytes − existingPartialBytes + margin` — the roadmap's
 * own formula, verbatim. `existingPartialBytes` is 0 for a fresh download
 * and the `.partial` file's current size for a resume; either way, only the
 * bytes still to be fetched need fresh disk space, since the partial file
 * is renamed in place on the same volume rather than copied.
 */
export function requiredDiskSpaceBytes(totalBytes: number, existingPartialBytes: number): number {
  const remaining = Math.max(0, totalBytes - existingPartialBytes);
  return remaining + downloadMargin(totalBytes);
}

export interface DiskSpaceCheck {
  requiredBytes: number;
  freeBytes: number;
  fits: boolean;
}

export interface CheckDiskSpaceOptions {
  totalBytes: number;
  existingPartialBytes: number;
  /**
   * Any path on the volume to check the free space of — `fs.statfs`
   * resolves the containing filesystem, so this need not be the exact
   * directory the download lands in, only somewhere on the same volume.
   * Callers pass `userData`, which the app has already created by the time
   * this runs.
   */
  volumePath: string;
  /** Injected so tests never depend on the real disk's actual free space. */
  statfsImpl?: typeof statfs;
}

/**
 * `bavail × bsize` — the free space actually available to this (unprivileged)
 * process, not `bfree`, which includes space reserved for the superuser.
 */
export async function checkDiskSpace(options: CheckDiskSpaceOptions): Promise<DiskSpaceCheck> {
  const requiredBytes = requiredDiskSpaceBytes(options.totalBytes, options.existingPartialBytes);
  const stats = await (options.statfsImpl ?? statfs)(options.volumePath);
  const freeBytes = stats.bavail * stats.bsize;
  return { requiredBytes, freeBytes, fits: freeBytes >= requiredBytes };
}
