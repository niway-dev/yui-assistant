import { desktopCapturer, screen } from "electron";
import type { CaptureDisplayOption } from "@shared/types";
import { toCaptureDisplayOption } from "./display-info";
import { matchScreenSource, type ResolvedScreenSource } from "./display-sources";

/** The "capture display" preference picker list (`09-reimplementation-reference.md` §3). */
export function listDisplays(): CaptureDisplayOption[] {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen
    .getAllDisplays()
    .map((display, index) => toCaptureDisplayOption(display, index, primaryId));
}

/**
 * A fresh `desktopCapturer` source for the preferred display (or the primary
 * one, when `preferredDisplayId` is `null`) — resolved on demand rather than
 * cached, since source ids are not guaranteed stable across calls. `null`
 * when no screen source is available at all (e.g. the Screen Recording
 * permission is not granted — `desktopCapturer.getSources()` itself does not
 * throw in that case, it returns an empty array or blank thumbnails; see
 * `docs/execution-plan.md` Phase 2's own note on that behaviour).
 */
export async function getScreenSource(
  preferredDisplayId: string | null,
): Promise<ResolvedScreenSource | null> {
  const sources = await desktopCapturer.getSources({ types: ["screen"] });
  return matchScreenSource(sources, preferredDisplayId);
}
