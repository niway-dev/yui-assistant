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
