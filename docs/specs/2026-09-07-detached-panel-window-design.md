# Detached panel window — design

> **Status (checked 2026-10-16):** Implemented (`apps/desktop/src/main/windows/panel-window.ts`, `apps/desktop/src/renderer/src/features/panel`).
> The rail's geometry and placement have changed since (`rail-controller.ts`). Current description:
> `apps/documentation/src/content/docs/desktop/flow/panel.mdx` and `apps/documentation/src/content/docs/desktop/flow/live-session.mdx`.

> **Status: implemented** (proposed 2026-09-07, implemented 2026-09-07). Supersedes the
> "The session surface" and "Shortcuts" sections of
> `2026-09-06-two-surface-session-flow-design.md`, which shipped as PRs #15, #17, #18, #19
> and #20. Everything else in that document still stands.
>
> This document and its plan arrived in **#21**. The work shipped as two stacked pull
> requests: **#22** (three surfaces, the panel's own protected window, the router, the
> renderer split, and the Ask-cutoff broker) and the pull request that follows it (the
> shortcut set, the accelerator adapter, display recovery, the e2e follow-through and the
> records). What was built, every gate's real numbers, and every gap left open are in
> the [archived "Phase 11 — Detached panel window" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--detached-panel-window) — including the two things this
> spec asked for that are **not** proven on this machine: the pixel-level
> content-protection steps still self-skip, and the display-disconnect recovery is
> unit-tested only, never exercised against real hardware.

## Why this exists

The two-surface plan put the widget and the panel in one window, "two regions, always
together". Running it showed that is not what the product wants. The widget belongs where
your eyes already are — over the call, small. The panel is where you read a transcript and
type, and that wants a different part of the screen entirely: the widget bottom-left, the
panel down the right edge, each placed once and left there.

One window cannot do that. The two regions are glued: move one, the other follows; size one,
the other is squeezed. That squeeze is already a shipped defect — with the widget expanded
and the panel open, the expanded card's bottom row falls below the fold, because the window
takes the panel's stored size whatever the widget is doing.

So the session surface becomes two windows.

## What changes

|                          | Before                                | After                                             |
| ------------------------ | ------------------------------------- | ------------------------------------------------- |
| Windows during a session | 1 (widget over panel)                 | 2 (widget, panel), independently placed           |
| Panel position           | Below the widget, always              | Wherever you put it, remembered                   |
| Widget's Ask button      | Opens the panel, focuses the composer | **Removed** — the widget keeps one capture button |
| `toggleVisibility`       | Hides/shows the session window        | **Retired** — nothing hides the widget any more   |
| `togglePanel`            | `⌘⇧\`                                 | `⌘\` — the short chord for the frequent action    |
| Accelerators on screen   | `Ctrl/⌘ + Alt + ↑`                    | `⌘⌥↑` on macOS, `Ctrl+Alt+↑` elsewhere            |

## The three windows

`main` (the base app) is unchanged. The session surface splits:

- **Widget** (`?surface=widget`, the current session window renamed) — the bar or the card.
  Always on top, never takes focus when shown, frameless, transparent, content-protected.
  **Never hides while a session runs.** It is the status light: the elapsed time and the two
  voice meters are how you know the app is still listening. Its two states, collapsed and
  expanded, are its own business and change only its own size.
- **Panel** (`?surface=panel`, new) — tabs, thread, composer. Always on top,
  content-protected, frameless. Shown and hidden by one action. Resizable by its grip;
  moved by dragging its header.

All three windows are content-protected by the same pair — `shouldEnableContentProtection`
plus `resolveContentProtection` — and all three go into `registerOverlayIpc`'s
`protectedWindows`, so the debug capture-visibility override can never leave one exposed and
another not. That list growing from two entries to three is the whole change on that side.

### Why the widget never hides

Two windows made this decision, not taste. The app is invisible to screen capture by
construction: the person on the other end of the call never sees the widget. So hiding it
protects nobody and costs the only reference you have that capture is still running and
where the controls are. "Hide everything" is therefore not a feature this app has. The panel
hides, because a transcript covering a third of your screen genuinely gets in the way.

## Position, size and persistence

Each window owns its own bounds record. `overlay-window.json` becomes two records rather
than one — the widget's, and the panel's.

- **Widget**: size is derived from its state, never from the person
  (`SESSION_WINDOW_SIZES`: collapsed 640×72, expanded 400×560), and it is not resizable.
  Position is the person's, persisted, moved by dragging or by `moveWidget*`.
- **Panel**: both size and position are the person's, persisted, and it is resizable. First
  run it opens to the right of the widget; after that it opens where it last was.

This is what dissolves the shipped sizing defect. The expanded card is 560 tall in its own
window; the panel is whatever the person made it, in its own. Neither squeezes the other,
and `resolveSessionWindowSize`'s "panel shown → the stored panel size" branch disappears
with the problem it created.

### When a display disappears

A panel dragged onto a second monitor is stranded when that monitor is unplugged: its saved
bounds point at a screen that no longer exists. Main listens for Electron's
`display-removed` and moves any session window whose bounds fall outside every remaining
display back onto the primary one. This is not a shortcut the person has to remember —
it happens because the alternative is a window they cannot reach.

A `gatherWindows` action also brings both windows to the display holding the cursor, for
the case where they are merely inconvenient rather than lost.

## Focus

The rule is about **what triggered the action**, never about which window is involved:

| Trigger                                       | Focus                                               |
| --------------------------------------------- | --------------------------------------------------- |
| A click on one of our own windows             | Focus already moved — the click did it. Use it.     |
| A global shortcut                             | **Never** moves focus. The call keeps the keyboard. |
| An answer arriving                            | **Never** moves focus, whatever started it.         |
| The panel appearing because an answer arrived | Shown without focus.                                |

The one exception this rule reserves — a shortcut whose entire purpose is "let me type a
question", which must take focus or the keystrokes go to the call — has no binding today and
is out of scope here. The rule is written now so that adding it later changes nothing else.

Removing the widget's Ask is what makes this simple. It was the only thing that pressed a
button in one window expecting a caret to land in another, and across two windows that would
have needed a main-process relay and a focus decision on every press. There is no such path
now: the only Ask is the composer's own submit, inside the panel, reached by clicking into
it.

## The widget's controls

Collapsed, left to right: drag handle · pause · stop · recording dot and elapsed time ·
**capture** · panel toggle · divider · expand chevron.

Expanded: the same first row (drag handle · Pause with its label · stop · collapse chevron),
then the profile block, the status row with the channel mode, the `ME`/`CALL` meters, the
display row, **Capture**, and the panel toggle with its shortcut.

Ask is gone from both. It promised something the app does not do: there is no answer without
a typed question, so the button's real meaning was "open the panel and let me type" — which
is what the panel toggle beside it already says, honestly. The composer's own Ask is
untouched.

`captureScreenshot` keeps its existing `⌘↩` binding; the widget's capture button is the same
action with a mouse.

## Shortcuts

| Action                                | macOS         | Windows / Linux | What it does                                                 |
| ------------------------------------- | ------------- | --------------- | ------------------------------------------------------------ |
| `togglePanel`                         | `⌘\`          | `Ctrl+\`        | Shows or hides the panel window. No-op with no session.      |
| `showBaseApp`                         | `⌘⇧H`         | `Ctrl+Shift+H`  | Brings the base app forward; the session keeps running.      |
| `moveWidgetUp/Down/Left/Right`        | `⌥↑ ⌥↓ ⌥← ⌥→` | `Ctrl+↑ …`      | Moves the **widget**. The panel is dragged.                  |
| `gatherWindows`                       | `⌥⇧G`         | `Ctrl+Shift+G`  | Brings both session windows to the display under the cursor. |
| `toggleClickThrough`                  | `⌘M`          | `Ctrl+M`        | **Widget only.** The panel stays clickable.                  |
| `captureScreenshot`                   | `⌘↩`          | `Ctrl+Enter`    | Unchanged.                                                   |
| `previousAnswer` / `nextAnswer`       | `⌘[` / `⌘]`   | same            | Act on the thread, now in the panel window.                  |
| `scrollThreadUp` / `scrollThreadDown` | `⌘⇧↑` / `⌘⇧↓` | same            | As above.                                                    |

`toggleVisibility` is retired. Nothing hides the widget, and hiding the panel is
`togglePanel`, so the action had no meaning left. Retiring it frees `⌘\`, which the panel
toggle takes — the frequent action gets the short chord, which is the point. The collision
guard added in `shortcuts.test.ts` stays and still fails if any two defaults collide.

`moveOverlay*` is renamed `moveWidget*` in the same change: with two session windows,
"overlay" no longer names one of them.

**Migration.** `sanitizeShortcuts` iterates `SHORTCUT_ACTIONS`, so a stored `settings.json`
drops the retired and renamed keys and picks up the new ones at their defaults. A person who
had rebound `toggleVisibility` or a `moveOverlay*` loses that rebinding silently. That is the
honest cost of the rename and it is small: the actions are new-named, not lost.

### Click-through applies to the widget only

`toggleClickThrough` exists so the widget stops intercepting clicks meant for the call. The
panel is where you read and type; a click-through panel is a decoration you cannot use. If
the panel is in the way, the answer is `togglePanel`, which is one keystroke.

## Accelerators are written in the running platform's own alphabet

Today the app renders `Ctrl/⌘ + ⇧ + \` and `Alt + ↑` — two systems' notation in one string,
and on a Mac a key called Alt that the keyboard calls ⌥.

A platform adapter fixes it. `DesktopApi` grows `app.getPlatform(): Promise<Platform>` where
`Platform` is `"mac" | "windows" | "linux"`, resolved in main from `process.platform`, and
the renderer maps accelerator tokens to that platform's symbols:

| Token              | mac | windows / linux |
| ------------------ | --- | --------------- |
| `CommandOrControl` | `⌘` | `Ctrl`          |
| `Alt`              | `⌥` | `Alt`           |
| `Shift`            | `⇧` | `Shift`         |
| `Control`          | `⌃` | `Ctrl`          |
| `Return`           | `↩` | `Enter`         |

On macOS the symbols join with no separator (`⌘⇧\`), which is the platform's own convention;
elsewhere they join with `+` (`Ctrl+Shift+\`).

**The stored accelerator strings do not change.** `Alt+Up` is what Electron's
`globalShortcut` expects and it already maps it to Option on macOS. Only the presentation
changes. Renaming the token would break registration.

The same adapter replaces `navigator.platform` in the sidebar footer, which is deprecated
and was flagged when it was introduced.

## Capture stays owned by exactly one window

`useSessionCapture` is mounted by the widget's surface and by nothing else. The panel reads
the thread, the transcription state and the session, all through IPC broadcasts, and never
starts, stops or holds the capture engine.

This is the rule that a second window most easily breaks, and the defect it prevents is the
worst one this project has hit: a microphone left live with no owner. The widget's surface
keeps the ownership flag and the after-await re-checks exactly as they are; the panel's
surface has no capture code at all, which its test asserts.

## What is not in this change

- **Ask without a typed question** — answering from the call's recent speech, and a shortcut
  to trigger it. It is a reasoning capability, not a window change, and mixing them would
  put two unrelated failure modes in one branch. When it lands, its answers appear in the
  Answers tab like any other; no new surface, nothing here to redo.
- **The Answers and Checklist tab bodies**, the richer History, cloud engines, and the
  spoken-language choice — all still out of scope, as in the previous spec.

## Testing

- `window-router.test.ts` grows the panel window: it is shown and hidden with the session,
  it never shows without one, and `sessionOnly` still pins the acceptance harness.
- A pure test for "these bounds fall outside every display" and the primary-display fallback,
  with no Electron in it.
- The accelerator adapter: every token, on all three platforms, plus the join rule.
- The collision guard already added stays; the shortcut set it checks is the new one.
- `panel-surface.test.tsx` asserts the panel mounts no capture.
- e2e: the replay suite resolves three windows rather than two, and reads the thread from the
  panel's own page. The layout measurement it carries — the widget must not swallow the panel
  slot — is deleted with the slot itself; there is no shared surface left to measure.
- The pixel-level content-protection acceptance steps still self-skip on this machine (the
  suite's own preflight finds that even an unprotected window never reaches the actively
  captured display). The third window inherits that gap. It is not made worse here, and it is
  not fixed here either.
