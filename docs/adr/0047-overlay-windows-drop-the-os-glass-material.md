# ADR 0047 — Overlay and main windows drop the OS glass material

- **Status:** accepted; implemented in the PR that adds this file (`feat/rail-inner-corners`).
  Amended by ADR-0065.
- **Amended by:** [ADR-0065](0065-visible-in-screen-share-is-a-product-mode.md) (the overlay
  shell's tint follows screen-share visibility)
- **Date:** 2026-10-16
- **Supersedes:** the "frosted overlay" choice recorded only in code comments
  (`apps/desktop/src/main/overlay/glass-material.ts`, `glassMaterial`). No earlier ADR covered it.

## Context

The three overlay windows (the rail, the panel and the rail's selector menus) were transparent
CSS shells until a branch gave them the OS material: `vibrancy: "hud"` on macOS and acrylic on
Windows 11. It was added because CSS `backdrop-filter` cannot blur what is behind a window,
and a real blur was wanted.

Using it during live calls on 2026-10-16 showed what it costs in this product:

- **Shape.** The material fills the window rect, and macOS rounds all four of its corners or none
  of them. The rail docks flush to a display edge and has to be square on that side and rounded
  inside. With the material that cannot be done. Pushing the window 16px past the edge hid the
  docked corners, but only when no display sits beyond that edge, and the owner's setup has one.
- **Legibility.** The tint had to be tuned against the material and the backdrop at once. It
  went from 0.58 to 0.30 to 0.50 and still read differently over a white document than over a
  dark video.
- **Consistency.** Removing the material from the rail alone made it visibly different from the
  frosted panel beside it.
- **Cost and behaviour.** The material costs GPU on top of a video call. It also behaves oddly with
  windows that never take focus (it needs `visualEffectState: "active"`) and with capture
  protection.

The owner's call: "lo importante no es que sea un vidrio, es que sea un asistente factible".

## Decision

| Decision                                                                                                                                                                                    | Why                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Rail, panel and menus are transparent windows with no OS material on every platform (`overlayWindowMaterial`), square on macOS (`roundedCorners: false`)                                    | Each window's CSS decides its own shape: the rail is square against the edge and rounded inside                   |
| The shell is the "terminal" recipe in `theme.css`: a dark gradient `#1C1E24 → #121318` at 0.96, a 1px `rgba(255,255,255,.12)` border and a 1px top inner highlight. Menus are a step darker | It looks like glass without being glass (Raycast dark, Warp, Terminal), and reads the same over any backdrop      |
| The panel and menus keep an OS shadow. The rail, which is docked and resized in place, has none                                                                                             | A transparent window's shadow follows its drawn pixels, so the panel and menus keep their lift                    |
| The main (base) window drops its `under-window` material too: solid `#121318`, the page in the same gradient (`--app-page`) and the sidebar a step darker (`--app-sidebar`)                 | Owner's call once the overlays had it: one palette across the app, and every page reads the same over any desktop |

## Alternatives rejected

- **Keep the material and accept rounded docked corners.** The owner asked three times for a
  square docked edge.
- **Material plus a 16px overhang past a free edge.** This cannot work next to another display.
- **Material on the panel, CSS shell on the rail.** The two windows sit side by side and visibly
  differ.
- **A Glass / Terminal toggle.** That means two looks to maintain for a choice the owner has
  already made.

## Consequences

- There is no blur behind the overlays. At 0.96 the backdrop barely shows through, by design.
- The shell tokens are the only knobs: `--ov-shell`, `--ov-shell-menu`, `--ov-border` and
  `--ov-highlight`. The material-era alpha history (`--ov-shell-alpha`) is gone.
- The rail's slim ↔ expanded swap and its flush edge are unaffected
  (`rail-controller.ts`, `RAIL_SWAP`).

## Non-goals

- No change to capture protection or to window placement.
- No opacity setting in Settings.

## Reopen condition

Reopen if Electron exposes a per-corner mask for the macOS material, or if the owner wants a real
blur back and accepts rounded docked corners.

## Amendment (2026-10-20)

[ADR-0065](0065-visible-in-screen-share-is-a-product-mode.md) replaces the single shell tint on
the rail, the panel and the menus with two materials keyed to "Visible in screen share":

- **Hidden:** "ghost glass" — `rgba(13,15,19,.80)` with a `rgba(255,255,255,.12)` border. More
  see-through than the 0.96 shell this ADR chose, and still no blur and no OS material.
- **Visible:** solid — a `#141519 → #0B0C0F` gradient with a `rgba(122,0,255,.45)` violet border.

Unchanged for the overlays: no OS material, the square docked edge and the shadows. The
legibility risk this ADR recorded applies to the hidden material and is ADR-0065's reopening
condition.

**The main window** (added the same day, after the owner's live tests): it first took the OS
material back while hidden (`vibrancy: "under-window"`, acrylic on Windows 11), and dropped it
again after the next live test, because the blur filled in behind the tint and the window looked
solid. It now has no OS material on any platform, as this ADR chose. What changed instead: on
macOS it is a transparent window (`transparent: true`, `#00000000`), the overlays' own recipe, so
while hidden its page grounds show the desktop through the same 0.80 ghost tint as the rail; while
visible its CSS paints the solid `#121318` ground. That changes this ADR's fourth decision row
for the main window only, from "solid `#121318`" to "a transparent window whose CSS is solid
while visible". Windows and Linux keep the solid window. This ADR's shape argument does not
apply: the main window keeps its rounded corners, drawn in CSS at 10px. The risks of a
transparent framed window (native resize, shadow) are ADR-0065's reopening condition.
