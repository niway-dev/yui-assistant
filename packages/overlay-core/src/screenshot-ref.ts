/**
 * Pure helpers for the manual-screenshot filename / relative-reference
 * scheme (`docs/execution-plan.md` Phase 7). A screenshot is saved as a PNG
 * file under a fixed `screenshots/` directory, and referenced from a
 * `ScreenEvent` (`session-context.ts`) by a path *relative to that
 * directory's own root* — never an absolute filesystem path, and never the
 * image's bytes (N7 / this phase's own exit criterion: "screenshots never
 * enter the event log as base64").
 *
 * There is no real per-session folder yet (`docs/execution-plan.md` Phase 9:
 * "Session = folder"). `SCREENSHOTS_DIR_NAME` is a deliberate, clearly-named
 * placeholder root — `apps/desktop`'s `src/main/thread/screenshot-store.ts`
 * resolves it under `app.getPath("userData")` — not a guess at Phase 9's
 * future per-session layout. Keeping the reference genuinely relative (never
 * an absolute path baked in here) is what lets Phase 9 re-root it under a
 * real session folder later with no data migration — see the
 * Phase 7 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-7--the-live-session-thread) for the full reasoning.
 */

export const SCREENSHOTS_DIR_NAME = "screenshots";

/**
 * A stable, collision-resistant filename: the event's own timestamp plus a
 * caller-supplied random token (the caller owns randomness — `node:crypto`
 * in `apps/desktop`, so this module stays dependency-free and deterministic
 * for tests).
 */
export function buildScreenshotFilename(t: number, randomToken: string): string {
  return `screenshot-${t}-${randomToken}.png`;
}

/**
 * Always forward-slash, always relative to {@link SCREENSHOTS_DIR_NAME}'s own
 * root — deliberately not `path.join`, which would emit a backslash on
 * Windows and defeat the "genuinely relative, portable reference"
 * requirement (a `ScreenEvent.imageRef` is a logical reference stored in
 * JSON, not a filesystem path on the machine that eventually reads it back).
 */
export function buildScreenshotImageRef(filename: string): string {
  return `${SCREENSHOTS_DIR_NAME}/${filename}`;
}

/**
 * A structural sanity check, not a full validator: rejects every shape a
 * `ScreenEvent.imageRef` must never take — an absolute POSIX path, a Windows
 * drive-letter path, a backslash, or (the one this exists for) an inline
 * `data:` URI. Used both defensively, in `apps/desktop`'s screenshot-store,
 * before an event is ever built, and as a direct assertion in
 * `event-log.test.ts`'s "screen events never carry base64 into the log".
 */
export function isPlausibleRelativeImageRef(imageRef: string): boolean {
  if (imageRef.length === 0 || imageRef.length > 300) return false;
  if (imageRef.startsWith("/")) return false;
  if (imageRef.includes("\\")) return false;
  if (/^[a-zA-Z]:/.test(imageRef)) return false;
  if (imageRef.startsWith("data:")) return false;
  return true;
}
