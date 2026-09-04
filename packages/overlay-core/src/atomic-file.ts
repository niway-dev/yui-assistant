/**
 * Atomic, **revisioned** single-file writes — the primitive every profile
 * document write goes through (`profile.ts`).
 *
 * Two things layered together, per D30:
 *
 * 1. **Atomic**: write-then-rename, extending the pattern already
 *    established in this codebase (`event-log.ts`'s append-only design,
 *    and `apps/desktop`'s `SettingsStore`/`OverlayWindowStateStore`, which
 *    write a sibling temp file then `rename()` it into place). A crash
 *    mid-write leaves the previous file intact, never a truncated one.
 * 2. **Revisioned**: "reads return a revision fingerprint; writes compare it
 *    with the current file and reject a mismatch" (D30, verbatim) — optimistic
 *    concurrency, not file-watching or a lock. `readRevisioned` reads a file
 *    and returns a fingerprint alongside its content; `writeAtomicRevisioned`
 *    takes the fingerprint the caller last observed and refuses to write
 *    (throwing {@link RevisionMismatchError}, carrying the file's *current*
 *    content and revision) when the file has changed since — the direct
 *    mechanism behind "manual edits do not lose to autosave" and "the editor
 *    keeps the draft and offers reload/copy rather than silently overwriting
 *    the external edit."
 *
 * **Revision fingerprint choice: a content hash (SHA-256, truncated to 16
 * hex characters), not mtime+size.** Documented here because the task
 * explicitly leaves room for judgment on this point:
 *
 * - A content hash answers the actual question this mechanism exists to
 *   answer — "is the file I last read still the file that's there now?" —
 *   directly, with no platform-dependent metadata semantics to reason about.
 * - mtime has coarse (often whole-second) resolution on some filesystems; a
 *   read immediately followed by a write within that same window (autosave
 *   firing quickly, or a scripted test) could see an *unchanged* mtime+size
 *   pair on a file that a concurrent writer genuinely changed and changed
 *   back to the same size, or — more importantly for correctness in the
 *   *other* direction — could report a spurious mismatch purely from
 *   clock/filesystem quirks with content that never actually changed.
 * - Profile documents are small (markdown, at most tens of KB) — the cost of
 *   hashing the full content on every read/write is negligible, so there is
 *   no real efficiency argument for the cheaper metadata-based check here.
 *
 * The one race this does *not* close: a concurrent writer could change the
 * file in the window between `writeAtomicRevisioned`'s own revision check and
 * its rename. That is accepted by design — D30 is explicit that this is
 * "optimistic concurrency, not file watching or bidirectional sync," and a
 * single local desktop user's own app is the only expected writer besides
 * the user's own editor.
 */

import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export function computeRevision(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex").slice(0, 16);
}

export interface RevisionedRead {
  content: string;
  revision: string;
}

/**
 * Thrown by {@link writeAtomicRevisioned} when the file's current revision
 * does not match `expectedRevision`. Carries the file's *current* content and
 * revision so a caller (the profile editor) can offer "reload" (discard the
 * local draft, show what's on disk now) or "copy" (keep the draft visible,
 * let the user manually reconcile) rather than silently overwriting an
 * external edit.
 */
export class RevisionMismatchError extends Error {
  constructor(
    public readonly filePath: string,
    public readonly expectedRevision: string | null,
    public readonly currentRevision: string | null,
    public readonly currentContent: string | null,
  ) {
    super(
      `atomic-file: revision mismatch writing ${filePath} (expected ${expectedRevision ?? "<new file>"}, found ${currentRevision ?? "<missing>"})`,
    );
    this.name = "RevisionMismatchError";
  }
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "ENOENT"
  );
}

/** Reads a file and its revision. `null` when the file does not exist — never throws for a missing file. */
export async function readRevisioned(filePath: string): Promise<RevisionedRead | null> {
  let content: string;
  try {
    content = await readFile(filePath, "utf8");
  } catch (error) {
    if (isEnoent(error)) return null;
    throw error;
  }
  return { content, revision: computeRevision(content) };
}

/**
 * Writes `content` to `filePath`, atomically, after confirming the file's
 * current revision matches `expectedRevision`.
 *
 * `expectedRevision: null` means "this file must not already exist" — the
 * create case. Passing the revision from a prior {@link readRevisioned} (or
 * a prior write's own returned revision) is the update case; a stale value
 * — the file changed since it was last read — rejects with
 * {@link RevisionMismatchError} instead of writing.
 */
export async function writeAtomicRevisioned(
  filePath: string,
  content: string,
  expectedRevision: string | null,
): Promise<{ revision: string }> {
  await mkdir(dirname(filePath), { recursive: true });

  const current = await readRevisioned(filePath);
  const currentRevision = current?.revision ?? null;

  if (currentRevision !== expectedRevision) {
    throw new RevisionMismatchError(
      filePath,
      expectedRevision,
      currentRevision,
      current?.content ?? null,
    );
  }

  // A unique temp name (rather than a fixed `${filePath}.tmp`) so two
  // writes racing on the *same* path never interleave into one corrupt
  // temp file before either gets to rename.
  const tmpPath = `${filePath}.tmp-${randomBytes(6).toString("hex")}`;
  await writeFile(tmpPath, content, "utf8");
  await rename(tmpPath, filePath);

  return { revision: computeRevision(content) };
}
