/**
 * The debug/demo override: temporarily lets the overlay appear in screen
 * captures again, so its owner can record a demo or attach a screenshot to a
 * bug report — see `docs/adr/0008-debug-capture-visibility-toggle.md` for why
 * this exists and the guarantees it has to keep.
 *
 * Deliberately **not** `SettingsStore` (`src/main/infrastructure/settings-store.ts`,
 * `AppSettings`): that file is JSON on disk and survives a restart by design.
 * This state lives only in memory, for exactly one reason — it must reset to
 * `false` (protected) on every launch, so forgetting to turn it back off costs
 * at most the current session, never a real meeting started later that day
 * with a stale preference nobody remembered setting.
 */
export class CaptureVisibilityState {
  private visible = false;

  get(): boolean {
    return this.visible;
  }

  set(next: boolean): boolean {
    this.visible = next;
    return this.visible;
  }
}

/**
 * The content protection actually applied to the window, combining the
 * build-time gate (`content-protection-gate.ts` — can this build protect at
 * all?) with this runtime override (is protection deliberately suspended
 * right now?). Pure and separate from both so each can be reasoned about and
 * tested on its own: a build that structurally cannot protect (the dev
 * control build) is unaffected by this toggle either way, and this function
 * is the one place that combines them, so nothing downstream has to
 * re-derive the rule.
 */
export function resolveContentProtection(options: {
  baseProtectionEnabled: boolean;
  debugCaptureVisible: boolean;
}): boolean {
  return options.baseProtectionEnabled && !options.debugCaptureVisible;
}
