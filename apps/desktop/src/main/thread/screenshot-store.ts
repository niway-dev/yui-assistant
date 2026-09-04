import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  buildScreenshotFilename,
  buildScreenshotImageRef,
  isPlausibleRelativeImageRef,
  SCREENSHOTS_DIR_NAME,
} from "@invisible-assistant/overlay-core/screenshot-ref";

/**
 * How a saved screenshot's on-disk bytes relate to the *relative* `imageRef`
 * a `screen` event actually stores. `saveScreenshotPng`/
 * `readScreenshotAsDataUrl` below take `screenshotsRoot` as a plain
 * parameter — they have never cared *which* directory that is, only that
 * `imageRef` stays relative to it (`screenshot-ref.ts`'s own `SCREENSHOTS_DIR_NAME`
 * subfolder name, never an absolute path).
 *
 * **Resolved by `docs/execution-plan.md` Phase 9:** the real root is now
 * `<sessionsRoot>/<sessionId>/screenshots/` — inside each session's own
 * folder (D26), computed by `SessionManager.getScreenshotsRoot()`
 * (`src/main/session/session-manager.ts`), not this file. Phase 7's own
 * fixed, single, non-session-scoped root is gone from `bootstrap()`'s real
 * wiring; `resolveScreenshotsRoot` below survives only as a small, generic
 * "build me a `screenshots/` subdirectory path" helper this file's own test
 * suite still uses to construct a real path to exercise
 * `saveScreenshotPng`/`readScreenshotAsDataUrl` against — nothing in
 * production code calls it anymore.
 */

/** A generic `<root>/screenshots` path-join helper — see the module doc for why this is no longer `bootstrap()`'s own screenshots root. */
export function resolveScreenshotsRoot(userDataPath: string): string {
  return join(userDataPath, SCREENSHOTS_DIR_NAME);
}

export interface SavedScreenshot {
  /** Relative to the screenshots root — this, and only this, is what goes into a `ScreenEvent.imageRef`. */
  imageRef: string;
  absolutePath: string;
}

/**
 * Saves a captured PNG buffer under `screenshotsRoot`, generating a
 * collision-resistant filename from the event's own timestamp plus a fresh
 * random token (mirrors `atomic-file.ts`'s own `${filePath}.tmp-${randomHex}`
 * reasoning: a fixed name would let two rapid manual screenshots race).
 */
export async function saveScreenshotPng(
  screenshotsRoot: string,
  pngBuffer: Buffer,
  t: number,
): Promise<SavedScreenshot> {
  const token = randomBytes(4).toString("hex");
  const filename = buildScreenshotFilename(t, token);
  const imageRef = buildScreenshotImageRef(filename);
  const absolutePath = join(screenshotsRoot, filename);

  await mkdir(screenshotsRoot, { recursive: true });
  await writeFile(absolutePath, pngBuffer);

  return { imageRef, absolutePath };
}

/**
 * Reads a screenshot back for display — the renderer never touches the
 * filesystem itself (no Node, per this app's process-boundary rules), so
 * this is the one path a `screen` event's `imageRef` is ever turned into
 * pixels. Returns a `data:` URL, computed fresh on every call and never
 * persisted — this is strictly a display-time convenience; the durable event
 * log only ever stores the relative path (see `screenshot-ref.ts`'s own doc
 * comment, and `event-log.test.ts`'s "screen events never carry base64 into
 * the log").
 *
 * Validates `imageRef` before ever touching disk, the same discipline
 * `profiles.ipc.ts` established for slugs/filenames: rejects anything that
 * isn't a plausible relative ref, anything that doesn't sit under
 * {@link SCREENSHOTS_DIR_NAME}'s own prefix, and any nested path separator or
 * `..` segment in what's left — a flat, single-level directory only, no
 * traversal. `null` for a missing file (ENOENT) or a rejected ref alike; the
 * caller does not need to distinguish "not found" from "not allowed."
 */
export async function readScreenshotAsDataUrl(
  screenshotsRoot: string,
  imageRef: string,
): Promise<string | null> {
  if (!isPlausibleRelativeImageRef(imageRef)) return null;
  const prefix = `${SCREENSHOTS_DIR_NAME}/`;
  if (!imageRef.startsWith(prefix)) return null;

  const filename = imageRef.slice(prefix.length);
  if (filename.length === 0 || filename.includes("/") || filename.includes("..")) return null;

  try {
    const buffer = await readFile(join(screenshotsRoot, filename));
    return `data:image/png;base64,${buffer.toString("base64")}`;
  } catch (error) {
    if (isEnoent(error)) return null;
    throw error;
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
