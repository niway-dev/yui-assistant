# ADR 0065 — "Visible in screen share" is a product mode, with an always-on indicator

- **Status:** accepted (2026-10-20, owner request; revised the same day with the owner's answers
  on toggle location, start warning, placement and materials; revised again after the owner's
  live tests: the main window is a transparent, see-through window while hidden on macOS). Implemented on
  `feat/desktop-visible-mode-redesign`; live screen-share behaviour not verified on this branch.
- **Date:** 2026-10-20
- **Amends:** [ADR 0008](0008-debug-capture-visibility-toggle.md) — keeps its mechanism and its
  never-persisted guarantee; replaces its "debug/demo only" framing and its red banner.
  [ADR 0047](0047-overlay-windows-drop-the-os-glass-material.md) — the overlay shell's single
  0.96 "terminal" tint becomes two materials keyed to this mode (still no OS material on the
  overlays), and the main window becomes a transparent window on macOS, still without OS
  material.
- **Applies to:** `apps/desktop/src/main/overlay/capture-visibility.ts`,
  `src/main/ipc/overlay.ipc.ts`, `src/shared/types/capture-visibility.ts`, the renderer's
  `features/share-visibility/`, and every surface that renders it (main window, rail, panel, rail
  popover, Home, Settings).

## Context

ADR-0008 added a runtime toggle that lifts content protection so the owner could record a demo or
attach a screenshot to a bug report. It was framed as a debug tool and shown as an alarm: a red
banner on the main window, a red strip on the panel, a red block and red edge on the rail, and
nothing at all while protected.

Two things changed. The owner wants people to use the app visibly on purpose — walking a colleague
through it in a shared screen is a normal use, not a debugging session — so the alarm treatment
reads as "something is broken". And the old design only spoke when the app was exposed: the
reassurance that a share _cannot_ see Yui was implied by the absence of a red bar, which is the
one state a user cannot verify by looking.

The renderer also learned the state from the session window alone, echoed back as a boolean. That
said nothing about platforms where protection does not exist: Electron documents
`setContentProtection` for macOS and Windows only, so on Linux the app claimed "hidden" without any
basis.

The Claude Design project's two designs give the visual language: `App 1 Home v2` (a share chip
top-right in the main window's top bar; a solid window with a violet edge when visible) and
`App 2 Live Session v2` / `YuiRailScene2` (two window materials — "Hidden · ghost" and
"Visible · solid" — and a "Visible mode" strip across the top of the rail and the panel).

## Decision

1. **An official mode, named for what it does.** "Visible in screen share" — on, every Yui window
   appears in screen shares and recordings; off, none does. No "debug", "demo" or "bug report"
   wording anywhere in user-facing copy.
2. **An indicator that is always present, in both states, and status only.** One component,
   `ShareVisibilityIndicator`, on every surface: a chip top-right in the main window's title-bar
   strip (welcome, setup and the app alike), a chip in the expanded rail's controls, a tile at the
   top of the slim rail, a chip in the panel header, and a footer line in the rail's menu popover.
   Home's footer fact uses the same words. Hidden is calm: a quiet white-alpha chip, a ghost,
   "Hidden from screen share". Visible is the brand violet fill (`#7A00FF`) with white text and an
   eye, "Visible in screen share". None of them is a control; the tooltip says "Change it in
   Settings."
3. **Two window materials** (owner's rule). Hidden is translucent "ghost glass":
   `rgba(13,15,19,.80)` with a `rgba(255,255,255,.12)` border. Visible is solid: the
   `#141519 → #0B0C0F` gradient with a `rgba(122,0,255,.45)` violet border. Applied to the rail,
   the panel and the rail's menus. While visible, the expanded rail and the panel also carry the
   design's strip ("Visible in screen share" / "Shown in your share · rail and panel" or "Others
   can see this panel in your share", with a 2px violet top line), without its "Hide" button.
   **The main window** (every page, the sidebar, welcome and setup) on macOS is a transparent
   window (`transparent: true`, `backgroundColor: "#00000000"`) with no OS material — exactly the
   live-session widget's recipe — so its CSS is the only thing between the content and the
   desktop. Hidden (`data-material="glass"`), every page ground (page, sidebar, welcome/setup)
   takes the overlays' ghost glass exactly, `--share-ghost-fill` `rgba(13,15,19,.80)`: plain
   see-through, no blur. Visible (`data-material="solid"`), the CSS paints the opaque grounds,
   the shell itself `#121318` underneath, and a 1px violet ring and 2px top line. A transparent
   window has no OS-drawn background to round, so the shell draws its own 10px corners
   (`data-window="transparent"`). `transparent` is construction-only, which is why the CSS, not
   main, switches the two states. The owner chose 0.80 over the AA-safe 0.88 after a live test:
   with a white desktop straight behind, tertiary text (white at 50%) reads at 3.85:1, below
   WCAG AA 4.5:1. Windows keeps the solid main window — Electron's `transparent` "does not work
   [on Windows] unless the window is frameless", and the main window keeps its Windows frame —
   and Linux cannot hide, so it is always visible and solid. One rule decides both sides
   (`mainWindowSupportsGlass`, macOS only; `usesGhostGlass` for the state).
4. **The indicator says what main applied, never what was asked.** Main derives a
   `CaptureVisibilityStatus { visible, canHide }` from every protected window's live
   `contentProtectionEnabled` and from `canHide = build gate && platform supports protection`
   (`resolveCaptureVisibilityStatus`, `canHideFromCapture`). "Hidden" is reported only when the
   app can hide and every window is protected; a single unprotected window, the dev control build
   or a platform without `setContentProtection` all read visible. Get, set and the broadcast all
   carry this status over the typed IPC contract (`overlay:get-capture-visibility`,
   `overlay:set-capture-visible`, `overlay:capture-visibility-changed`).
5. **Changed in Settings only.** Settings › General's checkbox, "Visible in screen share" (with an
   "On" badge while on), is the one control. Where the app cannot hide, it is checked and
   disabled, with the reason.
6. **Starting a call while visible asks first.** Home's Start (Quick call included, and ⌘⏎) opens
   a confirmation — "This call will be visible in screen share" — with "Start visible", "Hide and
   start" (turns the mode off, then starts) and "Cancel" (focused, and Esc). While hidden there is
   no extra step. Where the app cannot hide, it does not ask: there is no mode to turn off.
7. **Still hidden on every launch.** ADR-0008's guarantee stands unchanged: the state lives only in
   memory and every launch starts hidden. No global shortcut.

## Alternatives rejected

- **Keep the red treatment and only rename the copy.** Rejected: red says "error", which is
  wrong for a mode the owner wants used on purpose, and it still leaves the hidden state unsaid.
- **Show the indicator only when visible** (as the live-session design does). Rejected: the
  reassuring half is the one the owner asked for. An absent badge cannot be told apart from a
  renderer that failed to draw it.
- **Toggles on the indicators** (the first cut of this ADR, and the design's "Hide" button).
  Rejected by the owner: one place to change it, Settings.
- **A bottom status bar on the main window** (the first cut). Replaced by the design's top-right
  chip.
- **The design's full 42px top bar across the main column.** Not built: it is part of the Home v2
  restructure (`feat/home-v2-design`). The chip floats in the existing title-bar strip instead,
  and History's detail pane gained top padding to clear it.
- **Ghost glass with a real blur on the overlays** (the design's `backdrop-filter: blur(26px)`).
  Not possible with CSS in a transparent Electron window, which cannot blur what is behind it,
  and the OS material stays off the overlays for ADR-0047's reasons (the rail's square docked
  edge). The overlay glass is translucency only.
- **The OS material on the main window while hidden** (`vibrancy: "under-window"` on macOS,
  acrylic on Windows 11, switched at runtime). Built, then rejected after the owner's live test:
  the blur fills in behind the 0.80 tint, so the window looked solid and no transparency showed.
- **A transparent main window on Windows.** Rejected: Electron's `transparent` needs a frameless
  window there, and a frameless main window means drawing its own window controls, a product
  decision this ADR does not make.
- **Report the requested value, or the session window's state only.** Rejected: either can claim
  hidden while some window, or the whole platform, is not protected.
- **Fold the platform check into `shouldEnableContentProtection`.** Rejected: that gate answers a
  different question (can this _build_ protect — the Phase 2 control-build guarantee) and is
  pinned by its own tests. The platform check is combined beside it instead.
- **A global shortcut for the toggle.** Rejected by the owner.

## Consequences

- `DesktopApi.overlay` changes shape: `getCaptureVisibility()` and `setCaptureVisible()` resolve to
  a `CaptureVisibilityStatus`; `onCaptureVisibilityChanged` replaces `onCaptureVisibleChanged`.
- `registerOverlayIpc` takes `canHide`, computed once in `bootstrap()`.
- `Widget` and `Panel` no longer take the capture state as a prop; they read
  `useCaptureVisibility()`, the one copy of what main reported. `Widget` loses `onOpenSettings`,
  which only the removed red block used.
- Hidden, the overlays are more see-through than ADR-0047's 0.96 shell (0.80, no blur): the
  backdrop shows more, and legibility over a busy backdrop is the risk ADR-0047 recorded.
- On macOS the main window is transparent in both states. Electron's documentation lists limits
  for transparent windows that may apply to a framed one: they "are not resizable" (setting
  `resizable` may stop it working on some platforms), the native shadow may not follow, and
  transparent windows "can sometimes leave behind visual artifacts on macOS"
  (`invalidateShadow`). The window keeps `hiddenInset`, its traffic lights, `resizable` and
  fullscreen; whether native resize, the shadow, zoom/fullscreen and the corner mask behave is
  not verified live, nor is the visual result.
- On Linux the app always says visible, offers no toggle and never asks at Start.
- The theme gains `--share-*` tokens (indicator colours and both materials); the palette note that
  mapped "visible in captures" to the warning amber now maps it to the brand violet, which keeps
  it distinct from the amber click-through banner.

## Non-goals

- Persisting the choice, or remembering it per profile.
- Auto-expiring the mode.
- The rest of the Live Session v2 design: the rail's disclosure header with the audio sources, the
  health chip, the Ask and End layout, the panel's tabs and composer layout. Only the materials,
  the share chip and the visible strip are taken from it.
- The rest of the Home v2 redesign (`feat/home-v2-design`); only Home's share fact and the Start
  confirmation changed.

## Reopening condition

- The main window's glass proves hard to read in real use (busy or bright backdrops): raise the
  `data-material="glass"` tints in `app.module.css`.
- A transparent main window loses native resizing, its shadow or its fullscreen behaviour on
  macOS: build it opaque again (`mainWindowMaterial`) and keep the main window solid while hidden.

- The owner decides the mode should survive a restart (or be set per profile): that reopens
  ADR-0008's never-persisted guarantee and this ADR's decision 7 together.
- Ghost glass proves unreadable over real backdrops during calls: raise `--share-ghost-fill`'s
  alpha, which reopens decision 3 against ADR-0047's legibility finding.
- A real incident of someone sharing their screen while the mode was on without noticing the
  indicator or the Start confirmation: revisit the visible state's strength.
- Electron gains (or loses) content protection on a platform: `platformSupportsContentProtection`
  must follow it.
