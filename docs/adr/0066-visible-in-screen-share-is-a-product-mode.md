# ADR 0066 — "Visible in screen share" is a product mode, with an always-on indicator

- **Status:** accepted (2026-10-20, owner request; revised the same day with the owner's answers
  on toggle location, start warning, placement and materials; revised again after the owner's
  live tests: the main window keeps the OS material under much lighter ghost tints, and no
  window draws a violet edge). Implemented on
  `feat/desktop-visible-mode-redesign`; live screen-share behaviour not verified on this branch.
  Amended 2026-10-21: the indicator's tooltip was removed (see Amendment).
  Amended 2026-10-23: overlay ghost fill 0.80 → 0.85 (see Amendment).
  Amended 2026-11-05: a first run is visible to capture, with a switch in the setup wizard (see Amendment).
  Amended 2026-11-05: no OS window shadow while hidden (see Amendment).
  Amended 2026-11-05: Windows can hide only from build 19041 (see Amendment, Windows build gate).
  Amended 2026-12-30: the first run is the setup wizard alone, with no welcome screen (see Amendment).
- **Date:** 2026-10-20
- **Amends:** [ADR 0008](0008-debug-capture-visibility-toggle.md) — keeps its mechanism and its
  never-persisted guarantee; replaces its "debug/demo only" framing and its red banner.
  [ADR 0047](0047-overlay-windows-drop-the-os-glass-material.md) — the overlay shell's single
  0.96 "terminal" tint becomes two materials keyed to this mode (still no OS material on the
  overlays), and the main window takes the OS material back while hidden.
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
   strip (welcome, setup and the app alike, inset 20px from the right and centred on the traffic
   lights), a chip in the expanded rail's controls and in the panel header while hidden — while
   visible the strip below takes their place, so the top never says "Visible" twice — a tile at
   the top of the slim rail, and a footer line in the rail's menu popover.
   Home's footer fact uses the same words. Hidden is calm: a quiet white-alpha chip, a ghost,
   "Hidden from screen share". Visible is the brand violet fill (`#7A00FF`) with white text and an
   eye, "Visible in screen share". None of them is a control; the tooltip says "Change it in
   Settings."
3. **Two window materials** (owner's rule), **and no violet edge.** Hidden is translucent "ghost
   glass"; visible is solid. Every window keeps the same neutral `rgba(255,255,255,.12)` border
   and its own radius in both states: the 1px violet ring, the 2px violet top line and the
   violet borders were removed after a live test, because they did not follow the windows'
   rounded corners (a line straight across the panel's top, the main window's ring off its
   macOS corners). The material, the chip and the strip say "visible" instead.
   - **Rail, panel and menus:** ghost glass `rgba(13,15,19,.80)`, CSS only; solid the
     `#141519 → #0B0C0F` gradient. While visible, the expanded rail and the panel carry the
     design's strip ("Visible in screen share" / "Shown in your share · rail and panel", or one
     line "· Others can see this panel in your share" on the panel), with no "Hide" button and
     no top line.
   - **Main window** (every page, the sidebar, welcome and setup): while hidden, main puts the
     OS material behind it — `vibrancy: "under-window"` with `visualEffectState: "active"` on
     macOS, `backgroundMaterial: "acrylic"` on Windows 11, over a `#00000000` background — and
     removes it at runtime while visible (`setVibrancy(null)` / `setBackgroundMaterial("none")`,
     solid `#121318`). Its own tints (`--main-ghost-page` 0.55, `--main-ghost-sidebar` 0.62) sit
     far below the overlays' 0.80, because the material already blurs and darkens the backdrop;
     at 0.80 it read as solid in a live test. In glass, secondary text rises to 80% white and
     tertiary to 64% instead of raising the tint, and cards and inputs take a slightly stronger
     white fill. Under a light system appearance the material is light, so the tints rise to
     0.82 / 0.86 there (`prefers-color-scheme: light`). Main applies the material from the same
     status as the indicators (`usesGhostGlass` over `resolveCaptureVisibilityStatus`, via
     `registerOverlayIpc`'s `onStatusChanged`); the renderer switches the tints by the same rule
     (`data-material` on the main shell). Linux cannot hide, so it is always visible and solid.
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
- **A transparent main window with no OS material** (the widget's recipe). Rejected by the owner:
  the blur is wanted. It also costs what a transparent framed window costs — `transparent` is
  construction-only, Electron's docs say it does not work on a framed Windows window, and
  native resize and shadow are at risk.
- **The overlays' 0.80 tint on the main window.** Rejected after a live test: over the material
  it read as solid.
- **Forcing the dark material** (`nativeTheme.themeSource = "dark"`). Not done: `themeSource`
  is the Theme setting's (System / Dark), and Electron 44's `vibrancy` types offer no dark-only
  material. The tints rise under a light appearance instead.
- **A violet window edge** (ring, top line, border; the first cuts of this ADR and the design).
  Removed after a live test: it did not follow the rounded corners.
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
- Hidden, the main window shows the blurred desktop through 0.55 tints. Contrast is judged
  against the blur, not raw white: assuming the dark material leaves a backdrop no brighter than
  about `rgb(90,90,90)`, primary text is about 11:1, secondary (80%) about 8:1 and tertiary (64%)
  about 5.5:1 — an estimate, not measured. Not verified live: the visual result, and that
  `setContentProtection` still excludes the window while the material is on (ADR-0047 noted odd
  behaviour between the two; Electron's types do not say). Windows 10 and Windows 11 before
  22H2 have no `setBackgroundMaterial`, so there the light tints sit over a transparent
  background with no blur.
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

- The main window's glass proves hard to read in real use (bright or busy backdrops, the light
  appearance): raise `--main-ghost-*` in `theme.css`, or brighten its text further.
- A capture shows the main window while the material is on and protection should hide it: drop
  the material (ADR-0047's fourth row) until that is understood.

- The owner decides the mode should survive a restart (or be set per profile): that reopens
  ADR-0008's never-persisted guarantee and this ADR's decision 7 together.
- Ghost glass proves unreadable over real backdrops during calls: raise `--share-ghost-fill`'s
  alpha, which reopens decision 3 against ADR-0047's legibility finding.
- A real incident of someone sharing their screen while the mode was on without noticing the
  indicator or the Start confirmation: revisit the visible state's strength.
- Electron gains (or loses) content protection on a platform: `platformSupportsContentProtection`
  must follow it.

## Amendment (2026-10-21)

The share indicator's native tooltip (decision 2: "the tooltip says 'Change it in Settings.'") was
removed. The owner recorded a real screen share on macOS 26 from a second Mac and native tooltips
(the HTML `title` attribute) appeared in it: the OS draws them as its own popup, outside the
window's content protection. The label and detail now ride on the indicator's accessible name and
description (`aria-label`, `aria-description`) instead. See
[ADR 0073](0073-no-native-popups-in-the-renderer.md) and the rule in `CLAUDE.md`.

## Amendment (2026-10-21, chip placement)

The main window's chip moved from the top-right of the title-bar strip (decision 2: "inset 20px
from the right") to the top-left, 12px after the traffic lights (`left: 84px`, the same 18px top).
Top-right put it over the page column, whose content scrolled underneath it; the sidebar's reserved
top strip never scrolls. History's detail pane no longer needs the extra top padding that cleared
it. Welcome and setup keep the chip in the same place: their left columns start below it.

## Amendment (2026-10-21, top bar)

The design's 42px top bar across the main column — listed under "Alternatives rejected" as "not
built" — is now built (`features/base/base-app.tsx`): the page's eyebrow at the left and the share
chip at the right end, over every page of the base app. The chip-placement amendment above now
applies only to the welcome and setup screens, which have no top bar; there the chip stays top-left
beside the traffic lights. Home's footer fact became the Share tile of the "This call uses" row,
in the same words and colour, and it opens Settings › General.

## Amendment (2026-10-23, ghost fill 0.85)

The owner saw the live panel disappear over a black background with white text. A dark fill over
black gives no visible edge, and the white text behind the panel showed through the 20% that the
fill let past as a readable grey, competing with Yui's own text. For people with low vision that is
a readability problem, not only a style one.

The overlays' ghost fill (rail, panel and rail menus, hidden from screen share) rises from
`rgba(13,15,19,.80)` to `rgba(13,15,19,.85)` (`--share-ghost-fill` in `theme.css`). The border, the
text colours, the cards and the main window's `--main-ghost-*` tints are unchanged. The 0.80 figures
in the decision text above record what was decided on 2026-10-20 and are not rewritten. Not
verified live.

## Amendment (2026-11-05, first run is recordable)

A product demo has to film the download, sign-in and onboarding path, and a window that capture
cannot see makes that impossible. On a **first run** (the account is known and
`hasCompletedOnboarding` is false: the welcome screen, then the setup wizard) the renderer asks main
to lift hiding, and asks for it back the moment first-run setup ends. The wizard's stage rail carries
a "Visible in screen share" switch, on while it starts, so a new person can hide Yui and check that
it stays out of a recording. A **replay** from Settings and a **returning sign-in** change nothing:
opening them during a screen share never exposes Yui, and the same switch lets the person show it.

The switch is the one control outside Settings, the exception to "the mode changes in Settings
alone". It calls the same `overlay:set-capture-visible` path, so the status stays derived from the
windows' live protection and every indicator follows. The mode is still never persisted: quitting
mid-setup restarts the first run visible, and finishing it returns to hidden. The wizard's chip uses
the one-word label so it fits the 15rem stage rail. Not verified live.

## Amendment (2026-11-05, no OS shadow while hidden)

A Kaipu recording of a call, with Yui hidden and the main window open, showed a shadowed empty
rectangle exactly where the window was. macOS excludes a protected window's pixels from a capture,
but the window shadow is the window server's own layer, drawn around the window, and it is still
captured. Any recorder or share shows the same; it is not specific to Kaipu.

So the three windows that carry an OS shadow (main window, panel, rail menu popover) carry it only
while visible to capture: `setHasShadow(false)` goes with the hidden status, in the same hook that
locks resizing (issue #279), and the popover follows its own protection because it is created on
demand. The rail never had one. The decision text above, which keeps the main window's native
shadow, still holds for the visible state. Each window's neutral border keeps marking its edge
while hidden. If a faint rectangle remains in a recording after this, it is the `under-window`
material's backdrop leaking, which would reopen the ghost-glass decision. Not verified live.

## Amendment (2026-11-05, Windows build gate)

`platformSupportsContentProtection` treated every Windows as able to hide. Electron's
`setContentProtection` docs (44.1.1) say Windows calls `SetWindowDisplayAffinity` with
`WDA_EXCLUDEFROMCAPTURE`, which removes the window from capture only on Windows 10 version 2004
(build 19041) and later; older versions "behave as if `WDA_MONITOR` is applied capturing a black
window". That is not hidden, and a black rectangle is itself a tell, so reporting "Hidden" there
broke this ADR's rule that a false hidden is the answer that can hurt.

`canHideFromCapture` now also takes `os.release()` and, on `win32`, is true only for a release
`>= 10.0.19041`; an older or unparsable release reports "cannot hide", exactly like Linux, so every
indicator says Visible. macOS is unaffected. The decision text above is unchanged. The shadow
amendment's `setHasShadow(false)` has no Windows counterpart here; its effect on Windows is not
verified. Not verified on Windows.

## Amendment (2026-12-30, the first run is the wizard alone)

The welcome and sign-in screen is gone ([ADR-0093](0093-the-account-is-optional.md)), so the first
run that lifts hiding is the setup wizard only, with or without an account, and there is no
returning sign-in screen any more. The rest of the 2026-11-05 amendment stands.
