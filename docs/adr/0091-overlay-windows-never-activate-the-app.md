# ADR 0091 — The overlay windows never activate the app

- **Status:** accepted (2026-11-05). Implemented on `fix/desktop-non-activating-overlay-panels`;
  not verified live in a screen share.
- **Date:** 2026-11-05
- **Relates to:** [ADR 0066](0066-visible-in-screen-share-is-a-product-mode.md) (what "Hidden from
  screen share" promises); [ADR 0073](0073-no-native-popups-in-the-renderer.md) (OS-drawn UI outside
  the window's content protection leaks); [ADR 0079](0079-tray-icon-leaves-the-menu-bar-during-a-session.md)
  (the menu bar is captured like any other part of the display).
- **Applies to:** the rail, the panel and the rail menu popover on macOS. The main (base) window is
  an ordinary app window and may activate the app.

## Context

`setContentProtection` hides Yui's windows from a share. A full-display share still captures the
macOS menu bar, and the menu bar names the _active_ app. A click on a normal `BrowserWindow`
activates its app, so the first click on the rail or the panel during a call flips the menu bar to
"Yui" in everyone's view. `showInactive()` on the rail and the panel only avoids activation at the
moment the window appears. The popover used `show()`, which on macOS activates the app explicitly
(Electron calls `activateIgnoringOtherApps` before ordering the window front).

## Decision

1. On macOS the three overlay windows are constructed with `type: "panel"`. In Electron 44.1.1
   that creates an `NSPanel` (`ElectronNSPanel`) with `NSWindowStyleMaskNonactivatingPanel`, which
   receives clicks and can become the key window without activating the app. The option comes from
   `overlayWindowType(platform)` in `main/overlay/glass-material.ts`, beside the other pure option
   helper. Other platforms get no `type`.
2. The popover is shown on macOS with `showInactive()` followed by `focus()`, never `show()`
   (`showFocusableOverlay`). Esc and the arrow keys still reach it, and the controller still hands
   focus back to the rail on Esc or selection.
3. Everything else is unchanged: `setContentProtection` right after construction, the
   `setAlwaysOnTop` actions, `showInactive()` for the rail and the panel, the shadow handling.

## Alternatives rejected

1. **Keep normal windows and re-activate the previous app after each click.** Rejected: the menu
   bar still flips for a frame, and it needs the previous app's identity.
2. **A native module to set the style mask by hand.** Rejected: `type: "panel"` is the framework's
   own switch for it; a native add-on is more surface for the same effect.

## Consequences

- Clicking or typing in the rail, panel or popover should not change the menu bar.
- A panel is not a regular window: it is not in the window cycle and does not take part in Cmd+`.
  The overlay windows were already unlisted and always on top.
- Risk: `focus()` on the popover calls `activateIgnoringOtherApps:NO` in Electron's macOS
  implementation; whether that activates the app when the panel is the only Yui window shown is
  unconfirmed.

## Non-goals

- The main window, the tray and the Dock (ADR 0079 owns them).
- Windows and Linux: no equivalent change.

## Reopen when

A live share shows the menu bar still switching to Yui (most likely through the popover's
`focus()`), or Electron changes what `type: "panel"` does.
