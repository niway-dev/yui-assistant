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
 * Where manual screenshots live on disk, and how a saved file's on-disk
 * bytes relate to the *relative* `imageRef` a `screen` event actually
 * stores. There is no real per-session folder yet (`docs/execution-plan.md`
 * Phase 9: "Session = folder") — `SCREENSHOTS_DIR_NAME`
 * (`@invisible-assistant/overlay-core/screenshot-ref`) is a deliberate,
 * clearly-named placeholder root, resolved here under `app.getPath("userData")`,
 * matching every prior phase's own storage pattern
 * (`settings.json`/`overlay-window.json`/`profiles/`). **Phase 9 must decide
 * how this relative-ref scheme maps onto its real per-session folder
 * layout** — see `docs/progress.md`'s Phase 7 entry. Nothing here bakes in
 * an absolute path: `imageRef` stays `screenshots/<filename>.png` regardless
 * of where `screenshotsRoot` itself resolves to, which is what lets a future
 * phase re-root it with no data migration.
 */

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
