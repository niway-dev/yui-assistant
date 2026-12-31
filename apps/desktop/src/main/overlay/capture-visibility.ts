import type { CaptureVisibilityStatus } from "@shared/types";

/**
 * "Visible in screen share" — the product mode that lifts content protection
 * so the people a user shares their screen with can see the app
 * (`docs/adr/0066-visible-in-screen-share-is-a-product-mode.md`, which
 * promotes the debug/demo override `docs/adr/0008-debug-capture-visibility-toggle.md`
 * introduced).
 *
 * Deliberately **not** `SettingsStore` (`src/main/infrastructure/settings-store.ts`,
 * `AppSettings`): that file is JSON on disk and survives a restart by design.
 * This state lives only in memory, for exactly one reason — it must reset to
 * `false` (hidden) on every launch, so forgetting to turn it back off costs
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
 * The content protection actually applied to one window, combining the
 * build-time gate (`content-protection-gate.ts` — can this build protect at
 * all?) with the runtime request (has the user asked to be visible in screen
 * share right now?). Pure and separate from both so each can be reasoned about and
 * tested on its own: a build that structurally cannot protect (the dev
 * control build) is unaffected by this toggle either way, and this function
 * is the one place that combines them, so nothing downstream has to
 * re-derive the rule.
 */
export function resolveContentProtection(options: {
  baseProtectionEnabled: boolean;
  captureVisibleRequested: boolean;
}): boolean {
  return options.baseProtectionEnabled && !options.captureVisibleRequested;
}

/**
 * Whether Electron can keep a window out of screen captures on this
 * platform at all: `setContentProtection` is documented for macOS and
 * Windows only. On Linux capture exclusion is compositor-dependent and out of
 * the app's control (see `platform-overlay-actions.ts`), so the app must say
 * it is visible there rather than assume a call it cannot verify worked.
 */
export function platformSupportsContentProtection(platform: NodeJS.Platform): boolean {
  return platform === "darwin" || platform === "win32";
}

/**
 * The first Windows build whose `SetWindowDisplayAffinity` honours
 * `WDA_EXCLUDEFROMCAPTURE` (Windows 10 version 2004). Electron's
 * `setContentProtection` docs: older Windows "behave as if `WDA_MONITOR` is
 * applied capturing a black window" — not hidden, and a visible tell.
 */
export const WINDOWS_MIN_EXCLUDE_FROM_CAPTURE_BUILD = 19041;

/**
 * Whether a Windows release string (`os.release()`, `"10.0.19041"`) is a
 * build that can exclude a window from capture. Anything unparsable is
 * treated as unable: a false hidden is the answer that can hurt the user.
 */
export function windowsCanExcludeFromCapture(osRelease: string): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(osRelease.trim());
  if (!match) return false;
  const [major, , build] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return major > 10 || (major === 10 && build >= WINDOWS_MIN_EXCLUDE_FROM_CAPTURE_BUILD);
}

/**
 * Whether this build, on this platform, can hide the app from captures. Fixed
 * for the process's lifetime. `osRelease` is Node's `os.release()`, injected so
 * this stays Electron-free; only Windows reads it.
 */
export function canHideFromCapture(options: {
  buildCanProtect: boolean;
  platform: NodeJS.Platform;
  osRelease: string;
}): boolean {
  if (!options.buildCanProtect || !platformSupportsContentProtection(options.platform)) {
    return false;
  }
  return options.platform !== "win32" || windowsCanExcludeFromCapture(options.osRelease);
}

/**
 * The status every share indicator renders, derived from what main actually
 * applied: "hidden" only when this build and platform can hide **and** every
 * window is protected right now. Anything else — a platform that cannot
 * protect, the dev control build, or a single window left unprotected — says
 * visible, because a false "hidden" is the one answer that can hurt the user.
 */
export function resolveCaptureVisibilityStatus(options: {
  canHide: boolean;
  windows: readonly { readonly contentProtectionEnabled: boolean }[];
}): CaptureVisibilityStatus {
  const allProtected = options.windows.every((window) => window.contentProtectionEnabled);
  return {
    visible: !options.canHide || !allProtected,
    canHide: options.canHide,
  };
}
