# ADR 0079 — The tray icon leaves the menu bar for the whole session

- **Status:** accepted (2026-10-23). Implemented on `fix/hide-tray-icon-during-session`; not verified
  live in a screen share.
- **Date:** 2026-10-23
- **Relates to:** [ADR 0066](0066-visible-in-screen-share-is-a-product-mode.md) (what "Hidden from
  screen share" promises); [ADR 0073](0073-no-native-popups-in-the-renderer.md) (native UI drawn
  outside the windows leaks; it scoped itself to the renderer and left the tray out);
  [ADR 0074](0074-capture-invisibility-verified-per-provider-before-a-release.md) (the probes that
  should now include the menu bar).

## Context

Content protection (`setContentProtection`) hides Yui's _windows_ from screen capture. The macOS
menu bar and the Windows notification area are drawn by the OS and are captured like any other part
of the screen. Since the first build, `main/tray.ts` created the tray icon (Yui's face, tooltip
"Yui") at launch and destroyed it only at quit, so during a session the share indicator said "Hidden
from screen share" while the icon stayed in every participant's view of the shared screen. The Dock
icon and the Cmd+Tab entry were already removed for the session (`app.dock.hide()`,
`fix(desktop): list the app in the Dock/Cmd+Tab until a session starts`); the tray icon was the one
piece of chrome nobody had decided about. The owner reported it live on 2026-10-23.

The tray's "Show window" was documented as the way back to the base app during a session, which is
why it had been left alone.

## Decision

The tray icon is present only while the base app is the surface. It follows the same
`appSwitcherPresence.setListed` switch the Dock icon follows (`window-router.ts`): starting a
session removes it, closing the session puts it back. Electron's `Tray` has no hide, so `tray.ts`
destroys and recreates it (`setVisible`). This applies on every platform, not only macOS: the
Windows notification area is captured the same way.

Ways back to the base app during a session, unchanged: the rail's "Open profile" arrow and a second
launch of the app (both `router.showBase()`). Quit during a session is "End session" on the rail and
then the tray or Dock, or Cmd+Q on a focused Yui window.

## Alternatives rejected

1. **Keep the tray icon, hide only the Dock.** The previous state. Rejected because the icon
   defeats the product's one promise: a template-image face plus the tooltip "Yui" identifies the
   app to anyone who sees the shared screen.
2. **A neutral icon during the session** (a blank or generic glyph). Rejected: an unexplained blank
   slot in the menu bar is itself a tell, and it keeps the tooltip and the context menu as leak
   candidates (ADR 0073's reasoning).
3. **Hide the icon only while the share mode is "Hidden" (ADR 0066).** Rejected for now: the mode
   flips at runtime and the tray would have to track two predicates. The "Visible in screen share"
   mode makes the windows visible on purpose; nobody asked for the tray back in that mode. Reopen if
   someone does.

## Consequences

- During a session the only on-screen handle to Yui is the rail. The "Show window" menu item is
  gone with the icon; the docs name the two remaining paths back.
- `AppTray.refresh()` is a no-op while the icon is off the bar; the next `setVisible(true)` rebuilds
  the menu from the current settings, so a locale change made during a session shows up correctly.
- On Windows the taskbar entry was already removed with the main window; the notification-area icon
  now goes with it. Not verified on Windows.
- ADR 0074's provider probes should include a glance at the menu bar; this ADR does not change
  that ADR's text.

## Non-goals

- Hiding the macOS application menu (the "Yui" menu next to the Apple logo): `app.dock.hide()`
  already switches the process to an accessory app, which has no application menu. If a live check
  shows it still present, that is a separate defect in the Dock switch, not in this decision.
- Any change to the tray's menu items or icon artwork.

## Reopen when

- Someone needs to reach Settings or the base app from the menu bar mid-session and the rail arrow
  is not enough, or
- The "Visible in screen share" mode is expected to keep the tray icon (alternative 3).
