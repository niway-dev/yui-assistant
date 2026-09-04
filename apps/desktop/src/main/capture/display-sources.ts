/**
 * The string-vs-number `display_id` trap, isolated into pure, unit-testable
 * functions — already hit once in this codebase, in the Phase 2 acceptance
 * test's `capture-probe.cjs`: `screen.getAllDisplays()` reports `id` as a
 * *number*, `desktopCapturer.getSources()` reports `display_id` as a
 * *string*. Every comparison in this module is string-to-string on purpose;
 * `String(Display.id)` is what gets persisted as `AppSettings.captureDisplayId`
 * (`src/shared/types/settings.ts`) so no caller ever has to remember to
 * convert at the comparison site.
 */

export interface DisplaySummary {
  /** Always `String(Display.id)` — never compared to, or stored as, a number. */
  id: string;
  label: string;
  isPrimary: boolean;
  width: number;
  height: number;
}

/** A minimal, structural subset of `DesktopCapturerSource` — kept narrow so this module needs no `electron` import at all. */
export interface ScreenSourceSummary {
  id: string;
  name: string;
  display_id: string;
}

export interface ResolvedScreenSource {
  id: string;
  name: string;
  displayId: string;
}

/**
 * Picks the `desktopCapturer` source for the preferred display id, falling
 * back to the first available source when no id is given or nothing matches
 * — the same fallback `capture-probe.cjs` uses, so a single-display machine
 * (or a persisted id from a monitor that's no longer connected) still
 * resolves to *something* rather than silently capturing nothing.
 */
export function matchScreenSource(
  sources: readonly ScreenSourceSummary[],
  preferredDisplayId: string | null,
): ResolvedScreenSource | null {
  if (sources.length === 0) return null;

  const preferred =
    preferredDisplayId !== null
      ? sources.find((source) => source.display_id === preferredDisplayId)
      : undefined;
  const chosen = preferred ?? sources[0];
  if (!chosen) return null;

  return { id: chosen.id, name: chosen.name, displayId: chosen.display_id };
}
