// `electron` is imported type-only: erased at build/test time, so this file
// makes no runtime `electron` call and stays unit-testable with no Electron
// process present.
import type { SystemPreferences } from "electron";

/**
 * The key of the macOS defaults domain entry that controls the press-and-hold
 * accent popover (hold `e` → é è ê …). `false` makes a held key repeat instead.
 */
export const PRESS_AND_HOLD_KEY = "ApplePressAndHoldEnabled";

/**
 * The accent popover is a system window, drawn outside the window's content
 * protection, so a share or recording shows it while Yui stays hidden
 * (ADR-0073 amendment 2026-11-05). Only macOS has it; elsewhere this is a
 * no-op.
 */
export function shouldDisablePressAndHold(platform: NodeJS.Platform): boolean {
  return platform === "darwin";
}

/**
 * Writes `ApplePressAndHoldEnabled = false` to Yui's own defaults domain (per
 * bundle id; other apps keep the popover). Dead keys (Option+e, a Spanish
 * layout's `´`) are a different mechanism and keep working. Must run before
 * any window is created.
 */
export function registerPressAndHoldOff(
  platform: NodeJS.Platform,
  prefs: Pick<SystemPreferences, "setUserDefault">,
): void {
  if (!shouldDisablePressAndHold(platform)) return;
  prefs.setUserDefault(PRESS_AND_HOLD_KEY, "boolean", false);
}
