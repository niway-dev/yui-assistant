import type { Platform } from "./platform";

/**
 * Whether the app's windows show up in a screen share or recording right now
 * — the one fact every surface's share indicator renders
 * (`docs/adr/0065-visible-in-screen-share-is-a-product-mode.md`).
 *
 * Derived in main from the protection it actually applied to every window,
 * never from what the renderer last asked for, so the indicator cannot drift
 * from what the windows do.
 */
export interface CaptureVisibilityStatus {
  /**
   * True when at least one of the app's windows is not content-protected,
   * which is also always the case when `canHide` is false. "Hidden" is only
   * ever claimed when every window is protected.
   */
  visible: boolean;
  /**
   * Whether this build on this platform can keep the windows out of a capture
   * at all. False on Linux (Electron's `setContentProtection` is macOS and
   * Windows only) and in the dev capture-control build
   * (`OVERLAY_DISABLE_CONTENT_PROTECTION=1`, unpackaged). When false the app
   * is visible no matter what is chosen, and the toggle cannot change that.
   */
  canHide: boolean;
}

/**
 * Whether the windows wear the hidden "ghost glass" material for this status
 * (ADR-0065): only when the app can hide **and** is hidden. Visible — by
 * choice, or because this build or platform cannot hide — is always solid.
 * The one rule main uses to apply the main window's OS material and the
 * renderer uses to switch its translucent tints, so the two cannot disagree.
 */
export function usesGhostGlass(status: CaptureVisibilityStatus): boolean {
  return status.canHide && !status.visible;
}

/**
 * Whether the main window can show ghost glass at all: it has to be a
 * transparent window, and Electron's `transparent` only works on a framed
 * window on macOS ("On Windows, does not work unless the window is
 * frameless"; the main window keeps its Windows frame). Main builds the
 * window transparent by this rule; the renderer only paints the glass tint
 * by it, so a solid window never gets a tint over its opaque background.
 */
export function mainWindowSupportsGlass(platform: Platform): boolean {
  return platform === "mac";
}
