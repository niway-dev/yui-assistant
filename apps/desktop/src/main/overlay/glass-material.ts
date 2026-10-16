// Type-only: erased at build/test time, so this file makes no runtime
// `electron` call and stays unit-testable with no Electron process present.
import type { BrowserWindowConstructorOptions } from "electron";

/**
 * The window options that make an overlay window actually frosted, per
 * platform — as data rather than as a branch inside each window module, so
 * "which properties, with which values, on which platform" is one decision
 * with its own tests, and the two overlay windows cannot drift apart.
 *
 * ## Why this exists at all
 *
 * CSS `backdrop-filter` does not blur what is behind a window. Chromium can
 * only sample pixels it rendered itself, and everything behind a transparent
 * window belongs to other processes — so the filter samples an empty backdrop
 * and leaves nothing but the element's own background colour. Measured, not
 * assumed: with the CSS-only build, text in the window behind the panel
 * stayed perfectly sharp through it.
 *
 * Translucency is unaffected, because it is the opposite operation: we hand
 * the compositor pixels with alpha and it composites them over whatever is
 * there. Blur needs a read; alpha only needs a write.
 *
 * So the blur has to come from the OS compositor, which means a native
 * material — `vibrancy` on macOS, `backgroundMaterial` on Windows 11.
 *
 * ## The constraints that come with it
 *
 * - **`transparent: true` and a native material do not mix.** The material is
 *   the window's background; a transparent window has none to replace. The
 *   working pair is `transparent: false` with a fully clear
 *   `backgroundColor`.
 * - **`visualEffectState: "active"`** is not optional for this product. The
 *   overlay never takes focus by design (`showInactive`, and `restore()` that
 *   never steals it), so with the default the material would render in its
 *   inactive, greyed state for the entire session — the one state that looks
 *   broken.
 * - **The material fills the window rect**, so the shell has to fill it too.
 *   The transparent margin the CSS drop shadow used to fall into would now
 *   show as a frosted halo outside the shell, which is why `hasShadow` flips
 *   to `true` and the CSS shadow goes away: the shadow becomes the OS's.
 */
export function glassMaterial(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform === "darwin") {
    return {
      transparent: false,
      backgroundColor: "#00000000",
      vibrancy: "hud",
      visualEffectState: "active",
      hasShadow: true,
    };
  }

  if (platform === "win32") {
    return {
      transparent: false,
      backgroundColor: "#00000000",
      backgroundMaterial: "acrylic",
      hasShadow: true,
    };
  }

  // Linux has no compositor-level material to ask for, and asking for one
  // that does not exist is worse than not asking: the window would lose its
  // transparency and gain nothing. It keeps the previous shape and the
  // CSS tint, which is legible — it is simply not frosted. It also loses the
  // drop shadow, because the shell now fills the window on every platform and
  // there is no margin left for a CSS one to fall into. That is an open
  // question on this branch, not a settled trade: see the PR.
  return {
    transparent: true,
    hasShadow: false,
  };
}

/**
 * The rail's window on macOS: no material, a transparent window and square
 * corners, so the rail can be square on the side docked to the display edge
 * and rounded on the inner side. The material fills the whole window rect and
 * macOS rounds either all four of its corners or none, so a per-side shape is
 * impossible with it; the shell is a CSS tint instead (`--ov-shell-rail`,
 * dense enough to read over a white slide without the blur). Elsewhere the
 * rail keeps `glassMaterial`.
 */
export function railWindowMaterial(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform === "darwin") {
    return {
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      roundedCorners: false,
    };
  }
  return glassMaterial(platform);
}

/**
 * The same material for the *main* window, which is a different kind of
 * window and needs a different subset.
 *
 * It keeps its frame, its shadow and its opacity-by-default shape — nothing
 * here says `transparent` or `hasShadow`, because a standard framed window
 * already has both answers right. All it takes is a clear background colour
 * so the material has somewhere to show, and the material itself.
 *
 * `under-window` rather than the overlay's `hud`: this is a window you look
 * *at* for minutes at a time with a page of body text on it, not a bar you
 * glance at, and `hud` is tuned to be dark and heavy enough to read a chip
 * against. On Linux it stays exactly the opaque page the design doc specifies.
 */
export function mainWindowMaterial(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform === "darwin") {
    return {
      backgroundColor: "#00000000",
      vibrancy: "under-window",
      visualEffectState: "active",
    };
  }

  if (platform === "win32") {
    return { backgroundColor: "#00000000", backgroundMaterial: "acrylic" };
  }

  // Kept in step with `--background` in `theme.css`.
  return { backgroundColor: "#0e1013" };
}
