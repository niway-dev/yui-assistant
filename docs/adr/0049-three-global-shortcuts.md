# ADR 0049 — Three global shortcuts, the rest removed until there is a need

- **Status:** accepted; implemented in the branch that adds this file (`chore/trim-shortcuts`).
  Not verified in the running app.
- **Date:** 2026-10-16
- **Amends:** [ADR-0009](0009-emergency-erase-dropped-for-now.md) (the shortcut count and list). It
  also retires the keyboard-move and click-through shortcuts recorded in [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-3--shortcuts-and-click-through)'s Phase 3
  entry.

## Context

By 2026-10-16 the app registered 14 global shortcuts: four to move the rail, click-through,
screenshot, previous/next answer, thread scrolling, show/hide the panel, show the base app, gather
the windows, and Assist me. The owner uses three of them. Every global shortcut is registered
system-wide, so each extra one is a chord another app can no longer use, a row in the editor to
explain, and code to keep correct.

One of the extra ones was also a trap. `toggleClickThrough` was the documented way to turn
click-through back off.

## Decision

| Decision                                                                                                                                                                                                                  | Why                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Exactly three global shortcuts: `Cmd/Ctrl+\` hides or shows the panel (`togglePanel`), `Cmd/Ctrl+Enter` is "Assist me" (`askAboutTheCall`), `Cmd/Ctrl+Shift+Enter` is "Assist me" with a screenshot (`captureScreenshot`) | These are the three the owner uses                                      |
| Every other action is deleted: registration, handler, `shortcuts:*` settings entry, message keys, and the code only they used (the `thread:navigate` channel, `RailController.nudge` and `gather`)                        | "Until there is a need": git keeps them, and nothing unused is carried  |
| Two defaults change: Assist me moves from `Cmd+Shift+A` to `Cmd+Enter`, and `captureScreenshot` from `Cmd+Enter` to `Cmd+Shift+Enter`                                                                                     | They now match the owner's list                                         |
| The previous defaults are recorded as retired defaults, so an existing `settings.json` that stores them is upgraded                                                                                                       | `settings.json` stores defaults as well as rebinds                      |
| The composer's own `Cmd/Ctrl+Enter` and `Cmd/Ctrl+Shift+Enter` keys follow the same meaning, and its hint says so                                                                                                         | One meaning per chord, in and out of the window                         |
| The shortcut editor and the `shortcuts:*` IPC stay, for the three that remain (ADR-0010 still applies)                                                                                                                    | Rebinding a chord that another app owns still needs somewhere to happen |

## Alternatives rejected

- **Keep the removed shortcuts unbound but present.** The owner asked for the code to go too.
- **Delete the shortcut editor as well.** A chord can still be taken by another app; the editor and
  its "Not active" warning remain useful for three actions.
- **Remove click-through itself.** The Settings checkbox, the chip and the banner exist
  independently of the shortcut. That is a separate, larger decision; see Consequences.

## Consequences

- The rail moves by dragging only. Nothing moves or gathers windows by keyboard.
- Click-through has no keyboard way back. Its state is not persisted, so a restart resets it. The
  Settings hint says this. Whether the checkbox is reachable while it is on has not been verified in
  the running app.
- Plain `Cmd/Ctrl+Enter` on Home ("Start session", window-local) is shadowed by the global Assist me
  while the app is running. `Cmd+Return` was already taken by the old screenshot shortcut, so this is
  not new, but it stays unresolved.
- `ThreadViewHandle` (`scrollBy`, `focusPreviousAnswer`, `focusNextAnswer`) has no caller left. It
  was left in place to avoid touching the thread screen while it is being redesigned.

## Non-goals

- No new shortcut, and no change to emergency erase (still dropped, ADR-0009).
- No change to click-through, window placement by dragging, or the Ask pipeline itself.

## Reopen condition

Reopen when the owner reports needing a removed action again; restore only that action, from git.
