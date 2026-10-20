# ADR 0063 — "Visible in screen share" is a product mode, with an always-on indicator

- **Status:** accepted (2026-10-20, owner request). Implemented on
  `feat/desktop-visible-mode-redesign`; live screen-share behaviour not verified on this branch.
- **Date:** 2026-10-20
- **Amends:** [ADR 0008](0008-debug-capture-visibility-toggle.md) — keeps its mechanism and its
  never-persisted guarantee; replaces its "debug/demo only" framing and its red banner.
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

## Decision

1. **An official mode, named for what it does.** "Visible in screen share" — on, every Yui window
   appears in screen shares and recordings; off, none does. No "debug", "demo" or "bug report"
   wording anywhere in user-facing copy.
2. **An indicator that is always present, in both states.** One component,
   `ShareVisibilityIndicator`, rendered on every surface the user sees: a status bar at the bottom
   of the main window (welcome, setup and the app alike), a chip in the expanded rail's controls,
   a tile at the top of the slim rail, a chip in the panel header, and a footer line in the rail's
   menu popover. Home's footer fact uses the same words. Hidden is calm: a quiet white-alpha chip,
   a ghost icon, "Hidden from screen share". Visible is noticeable but not an alarm: the brand
   violet fill (`#7A00FF`) with white text and an eye, "Visible in screen share", plus a violet
   edge on every window. The visual language follows the Home v2 design's share chip.
3. **The indicator says what main applied, never what was asked.** Main derives a
   `CaptureVisibilityStatus { visible, canHide }` from every protected window's live
   `contentProtectionEnabled` and from `canHide = build gate && platform supports protection`
   (`resolveCaptureVisibilityStatus`, `canHideFromCapture`). "Hidden" is reported only when the
   app can hide and every window is protected; a single unprotected window, the dev control build
   or a platform without `setContentProtection` all read visible. Get, set and the broadcast all
   carry this status over the typed IPC contract (`overlay:get-capture-visibility`,
   `overlay:set-capture-visible`, `overlay:capture-visibility-changed`). The renderer never sets
   its own copy from the requested value.
4. **Toggle where the user looks.** Settings › General keeps the checkbox (now "Visible in screen
   share", with an "On" badge while on). The indicator itself is a toggle on the main window's bar
   ("Show in share" / "Hide from share"), the rail and the panel. The popover line is a status
   only, because a click there would close the menu. Where the app cannot hide, no control is
   offered and the Settings checkbox is checked and disabled, with the reason.
5. **Still hidden on every launch.** ADR-0008's guarantee stands unchanged: the state lives only in
   memory and every launch starts hidden.

## Alternatives rejected

- **Keep the red treatment and only rename the copy.** Rejected: red says "error", which is
  wrong for a mode the owner wants used on purpose, and it still leaves the hidden state unsaid.
- **Show the indicator only when visible, but tasteful.** Rejected: the reassuring half is the one
  the owner asked for. An absent badge cannot be told apart from a renderer that failed to draw it.
- **A floating pill in the main window's top-right corner** (where the Home v2 design puts it).
  Rejected for now: the top strip is the macOS drag region and several pages place controls near
  it; the bottom edge already hosted the banner and belongs to nobody. The Home v2 branch can move
  it once that layout lands.
- **Report the requested value, or the session window's state only.** Rejected: either can claim
  hidden while some window, or the whole platform, is not protected.
- **Fold the platform check into `shouldEnableContentProtection`.** Rejected: that gate answers a
  different question (can this _build_ protect — the Phase 2 control-build guarantee) and is
  pinned by its own tests. The platform check is combined beside it instead.
- **A global shortcut for the toggle.** Not added: one accidental keystroke mid-call would expose
  every window. Left as an open question for the owner.

## Consequences

- `DesktopApi.overlay` changes shape: `getCaptureVisibility()` and `setCaptureVisible()` resolve to
  a `CaptureVisibilityStatus`; `onCaptureVisibilityChanged` replaces `onCaptureVisibleChanged`.
- `registerOverlayIpc` takes `canHide`, computed once in `bootstrap()`.
- `Widget` and `Panel` no longer take the capture state as a prop; they read
  `useCaptureVisibility()`, the one copy of what main reported. `Widget` loses `onOpenSettings`,
  which only the removed red block used.
- The main window always gives up one ~32 px row to the share bar.
- On Linux the app always says visible and offers no toggle — honest, and a visible change for
  anyone running it there.
- The theme gains `--share-*` tokens; the palette note that mapped "visible in captures" to the
  warning amber now maps it to the brand violet, which keeps it distinct from the amber
  click-through banner.

## Non-goals

- Persisting the choice, or remembering it per profile.
- Auto-expiring the mode, or warning at session start while it is on (ADR-0008's open idea).
- The Home v2 redesign (branch `feat/home-v2-design`); only the share fact inside Home changed.
- The "ghost glass" versus "solid" window materials the Home v2 design pairs with each state.

## Reopening condition

- The owner decides the mode should survive a restart (or be set per profile): that reopens
  ADR-0008's never-persisted guarantee and this ADR's decision 5 together.
- A real incident of someone sharing their screen while the mode was on without noticing the
  indicator: revisit the visible state's strength or add a session-start warning.
- Electron gains (or loses) content protection on a platform: `platformSupportsContentProtection`
  must follow it.
