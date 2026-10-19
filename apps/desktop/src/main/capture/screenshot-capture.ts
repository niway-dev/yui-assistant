import { desktopCapturer, screen } from "electron";
import { matchScreenSource, type ResolvedScreenSource } from "./display-sources";

export interface CapturedScreenshot {
  source: ResolvedScreenSource;
  /** A real PNG, encoded by Electron's own `nativeImage.toPNG()` — never audio, never a raw bitmap. */
  pngBuffer: Buffer;
}

/**
 * Captures a *still image* (never audio — Phase 7 is manual screenshot only)
 * of the preference-selected display (`AppSettings.captureDisplayId`,
 * `preferredDisplayId` here), or the primary display when none is set.
 *
 * Reuses Phase 4's own `matchScreenSource` (`display-sources.ts`) — the same
 * string-vs-number `display_id` matching this codebase already got right
 * once — rather than duplicating that logic. Unlike `capture-devices.ts`'s
 * `getScreenSource` (which only needs an id/name/displayId triple for
 * system-audio acquisition), this asks `desktopCapturer` for a real,
 * full-resolution thumbnail: `thumbnailSize` is set to the target display's
 * *actual* size, since `desktopCapturer`'s default "thumbnail" is a small
 * preview image, not a usable screenshot.
 *
 * `null` when no screen source is available at all (e.g. the Screen
 * Recording permission is not granted) — `desktopCapturer.getSources()`
 * itself does not throw in that case, matching `getScreenSource`'s own
 * documented behaviour.
 *
 * No dedicated unit test, by the same established precedent as
 * `capture-devices.ts` (the Phase 4 entry, https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status: "thin
 * Electron-wrapper modules... exercised through their pure helpers' tests,
 * not mocked wholesale") — the one piece of real decision logic here
 * (`matchScreenSource`) is already exhaustively tested in `display-sources.test.ts`.
 */
export async function captureScreenshot(
  preferredDisplayId: string | null,
): Promise<CapturedScreenshot | null> {
  const targetDisplay =
    (preferredDisplayId !== null
      ? screen.getAllDisplays().find((display) => String(display.id) === preferredDisplayId)
      : undefined) ?? screen.getPrimaryDisplay();

  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: targetDisplay.size,
  });

  // Match the source to the display the thumbnail was sized for — the
  // preferred one, else the primary — never `matchScreenSource`'s own
  // "first listed source" fallback: `desktopCapturer` lists screens in an
  // order of its own (on a three-display Mac on 2026-10-19, "Screen 1" was an
  // external monitor, not the primary), so with no preference the shot came
  // from a display the widget never named. The first-source fallback still
  // applies only when the target display has no source at all.
  const resolved = matchScreenSource(
    sources.map((source) => ({ id: source.id, name: source.name, display_id: source.display_id })),
    String(targetDisplay.id),
  );
  if (!resolved) return null;

  const matchedSource = sources.find((source) => source.id === resolved.id);
  // Structurally shouldn't happen (matchScreenSource only ever returns an id
  // it was given), but never crash on a hypothetical race between the two
  // list reads — report "no source" honestly instead.
  if (!matchedSource) return null;

  return { source: resolved, pngBuffer: matchedSource.thumbnail.toPNG() };
}
