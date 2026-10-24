# ADR 0080 — Capture-hidden, the cursor is not Yui's to change

- **Status:** accepted (2026-10-23, owner rule after two live sightings). Enforced on `main` since
  PR #281 (`base.css`, `main.tsx`, `setResizable(false)`); this ADR adds the lint check
  `scripts/check-no-cursor-important.ts`. Viewer side of a share: not verified.
- **Date:** 2026-10-23
- **Relates to:** [ADR 0073](0073-no-native-popups-in-the-renderer.md) (native popups, the first
  OS-drawn leak; its 2026-10-23 amendment records the cursor fix), [ADR 0066](0066-visible-in-screen-share-is-a-product-mode.md)
  (the two modes this rule is keyed on), [ADR 0074](0074-capture-invisibility-verified-per-provider-before-a-release.md)
  (the probes that should check the viewer's cursor), [ADR 0079](0079-tray-icon-leaves-the-menu-bar-during-a-session.md)
  (the third OS-drawn leak). Issue #279 is the sighting.

## Context

Content protection hides a window's pixels from a screen share. It hides nothing the OS draws on
its own: tooltips and menus (ADR 0073), the tray icon (ADR 0079), and the mouse cursor. Zoom, Meet
and Teams capture the cursor as its own layer. A pointer that turns into a hand, an I-beam, a grab
or a resize arrow over what the viewer sees as empty screen tells everyone an invisible interactive
surface is there. The owner saw it live on 2026-10-23 over the rail's status button; later that day
the mute toggle landed with its own `cursor: pointer` and raised the question again.

The renderer had 35 `cursor:` declarations and no global rule. Every new control is a new chance
to forget, so this cannot stay a per-element convention. It has to be one rule, enforced.

## Decision

**While capture-hidden, nothing Yui does changes the cursor. While visible, everything behaves as
any desktop app.** The rule is keyed on the capture state (`CaptureVisibilityStatus.visible`, the
`<html data-capture-hidden>` flag), never on "a session is running" or on which window it is.

1. **Hidden means the arrow, everywhere.** Over every Yui window (main, rail, panel, popover),
   over every element and pseudo-element, over text fields and editable content, over drag grips
   and resize edges. No hand, no I-beam, no grab, no resize, no not-allowed, no help, no wait, no
   custom cursor, no textarea grip, no native drag ghost of an image or of selected text.
2. **One rule does it.** `assets/base.css` under `html[data-capture-hidden]`: `cursor: default
!important` on `*`, `*::before`, `*::after`, the UA I-beam overridden on `input`, `textarea`
   and `[contenteditable]`, `resize: none` on textareas, `-webkit-user-drag: none` on images, and
   `dragstart` cancelled at the document (`blockDragWhileCaptureHidden`). Main sets
   `setResizable(false)` on the main window and the panel from the same status (the rail is never
   resizable). The flag is set before the first paint and on every status change before React
   renders (`capture-visibility-context.tsx`).
3. **Visible is untouched.** Per-element `cursor:` declarations are the visible-mode affordances
   and stay allowed: `pointer` on a button, `grab` on a grip, `text` on a field. They lose to the
   base rule while hidden and come back the instant the status flips. Nothing has to be written
   twice.
4. **Nothing may win over the base rule.** No `cursor: … !important` anywhere in the renderer
   outside `base.css`, in CSS or inline, and no `style.setProperty("cursor", …, "important")`.
   `scripts/check-no-cursor-important.ts` fails `lint` on either. A cursor set through a
   library's inline styles is caught by the same CSS rule as long as it is not important.
5. **Hidden-mode state is said with pixels, never with the cursor.** Hover fills, pressed fills,
   struck-through labels, `aria-pressed`, in-DOM tooltips. Pixels are protected; the cursor is
   not. A control that needs a cursor change to be understood is a control that is not finished.
6. **Window chrome follows.** A window that the person may resize while visible is locked while
   hidden; a new window type starts non-resizable and opts in for visible mode only.

## Alternatives rejected

1. **Delete every `cursor:` declaration and ship the arrow in both modes** (issue #279's first
   direction). Rejected: visible mode (ADR 0066) exists so the person can use Yui openly, and a
   desktop app whose buttons never show a hand reads as broken. The global override gives hidden
   mode the arrow without paying for it in visible mode.
2. **Per-element discipline, a convention in CLAUDE.md.** Rejected: 35 declarations already
   existed when the rule was written, and the mute toggle added more within a day. A convention
   nobody can see in a diff is not a rule.
3. **Hide the cursor entirely (`cursor: none`) while hidden.** Rejected: a cursor that vanishes
   over a region of the screen is as loud a tell as one that changes shape, and it hurts the
   person steering the rail.
4. **Click-through everywhere while hidden, so the cursor never meets Yui.** Rejected as the
   general mechanism: the rail and panel are meant to be clicked during a call. Click-through
   stays an explicit mode.

## Consequences

- Reviewers no longer argue about a `cursor: pointer` in a feature PR: it is a visible-mode
  affordance and the base rule covers hidden mode. The question to ask instead is whether the
  control also reads correctly with the arrow.
- `lint` fails on the one thing that could defeat the rule, an important cursor.
- Not verified from a viewer's side yet. ADR 0074's per-provider probes should include hovering
  every control of the rail, panel and popover, the drag grip and the window edges, and the
  visible → hidden flip, from a second account in Meet, Zoom and Teams.
- Not known: whether `-webkit-app-region: drag` makes macOS draw a different cursor (believed
  not). A probe decides it.

## Non-goals

- Changing what visible mode shows. This ADR adds no visible-mode constraint.
- The mechanics of click-through (`setIgnoreMouseEvents`), which is its own mode.
- Tooltips, menus and the tray icon: ADR 0073 and ADR 0079 own them.

## Reopen when

- A provider probe (ADR 0074) shows the viewer never receives the cursor layer, which would make
  this rule unnecessary for that provider only, or
- A hidden-mode control cannot be made understandable with pixels alone and the owner decides a
  cursor change is worth the exposure.
