# ADR 0073 — The desktop renderer draws no OS-native popup

- **Status:** accepted (2026-10-21, after the live recording below; the owner set it as a rule).
  Implementation in progress: tooltips in `fix/remove-native-tooltips`, selects in
  `refactor/in-dom-select`. Spec:
  [`docs/specs/2026-10-21-capture-invisibility-audit-design.md`](../specs/2026-10-21-capture-invisibility-audit-design.md).
  Amended 2026-10-23: the cursor is the second OS-drawn leak; while capture-hidden the renderer
  forces the default cursor and main locks window resizing (#279, PR #281).
  Amended 2026-11-05: the macOS accent popover is the third OS-drawn leak (turned off for Yui), and
  the native save dialog of the call-audio export is the fourth OS window outside protection; no
  native dialog opens while a session runs.
- **Date:** 2026-10-21
- **Relates to:** [ADR 0074](0074-capture-invisibility-verified-per-provider-before-a-release.md)
  (the probes that measure whether native popups leak); [ADR 0066](0066-visible-in-screen-share-is-a-product-mode.md)
  (the share indicator's tooltip becomes an in-DOM tooltip; its decision 2 wording stands).
- **Applies to:** `apps/desktop/src/renderer/**` only. Main-process native UI (the tray menu in
  `src/main/tray.ts`, OS dialogs) is out of scope. The tray _icon_'s presence during a session is
  decided in [ADR 0079](0079-tray-icon-leaves-the-menu-bar-during-a-session.md).

## Context

Every Yui window calls `setContentProtection(true)` right after construction, and that is what keeps
it out of a screen share. The call covers the window. It does not cover anything the OS draws on
the window's behalf in a window of its own: the tooltip Chromium shows for a `title` attribute, the
picker it opens for a native `<select>`, `<datalist>`, date or colour input, and a native context
menu. The rail already learned this once: its microphone and display menus are small protected
windows beside the rail "because a native menu is not capture-protected"
(`desktop/flow/live-session.mdx`, `rail-popover-controller.ts`), and a public Electron report shows
a native app menu captured by Google Meet while the protected window stayed hidden
(electron/electron#45971, macOS 15.3.1, Electron 35).

**Confirmed live on 2026-10-21.** The owner shared the screen in a Google Meet call on macOS 26 and
watched it from a second Mac as the external participant. Every Yui window stayed hidden, and so
did the rail's microphone menu (a protected popover window). Native `title` tooltips appeared in the
share every time, as a tooltip floating over nothing, and so did the picker of a native `<select>` in
Settings (the Language list). The leak is not a stacking or `z-index` question: the rail menu is
pixels inside a protected window, while the tooltip and the picker are popups the OS draws in
windows of their own. The renderer draws them in 25 places today:

- `title` attributes on DOM elements in nine files: `features/widget/widget.tsx` (14, on
  `<button>`, `RailButton` and a `<span>`), `features/ask/ask-panel.tsx` (4, through `ui/button.tsx`,
  which spreads its props onto `<button>`), and one each in `features/panel/panel.tsx`,
  `features/home/home-page.tsx`, `features/models/llm-download-panel.tsx`,
  `features/thread/source-badges.tsx`, `features/thread/answer-markdown.tsx`,
  `features/settings/api-key-row.tsx` and `features/share-visibility/share-visibility-indicator.tsx`.
- one native select: `ui/select.tsx`, used by `features/onboarding/readiness-stage.tsx`,
  `features/onboarding/answers-step.tsx` and `features/settings/settings-page.tsx`. Its own comment
  says "Electron renders the OS picker, which is the right behaviour for desktop chrome".

About thirty other `title=` occurrences are component props (`Card`, `Notice`, `ConfirmDialog`,
`ReadyRow`, `WhereCard`) that render as headings. They are not tooltips and are not affected. There
is no `<datalist>`, date or colour input, and no native context menu in the renderer.

Some of these popups open during a call: the rail's buttons carry shortcut hints ("Ask ⌘⏎"), the
panel's action buttons carry titles, and the share indicator's tooltip reads "Change it in
Settings." A tooltip that shows in a share is a leak of the product's existence, which is the one
thing the product promises not to do.

## Decision

1. **No OS-native popup from the renderer.** No `title` attribute on a DOM element. No native
   `<select>`, `<datalist>`, `<input type="date|time|month|week|datetime-local|color">`. No native
   context menu (`contextmenu` left to Chromium, `Menu.popup()` requested by a renderer surface).
2. **Tooltips are removed, not replaced, for now** (owner decision after the recording). Each
   control keeps its accessible name on `aria-label`; information that only a tooltip carried moves
   to visible text or `aria-describedby`. If a sighted hint is wanted later, it is an in-DOM
   `Tooltip` component (`ui/tooltip.tsx`), as described next, and nothing else.
   The in-DOM `Tooltip`, if built, replaces `title` tooltips. It renders
   inside the window's DOM, so it is captured or hidden with the window. It is positioned within
   the window's bounds: the rail is 280 px wide and cannot draw outside itself, so a tooltip there
   is clamped or flipped, never clipped. Accessible names stay on `aria-label` as they are today;
   the tooltip is the sighted hint, and it is optional where the rail has no room.
3. **An in-DOM `Select` component** replaces `ui/select.tsx` with the same `value`/`onChange`
   surface: a `button` with `aria-haspopup="listbox"` opening an in-window listbox with keyboard
   support (arrows, Home/End, type-ahead, Esc). The three call sites keep their option lists.
4. **Wrapper components cannot forward `title`.** `ui/button.tsx`'s props become
   `Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title">`, and the same for any wrapper that
   spreads onto a DOM element, so TypeScript rejects `title` on `Button` and `RailButton`.
5. **Lint enforces the rule on DOM elements only.** In `apps/desktop/src/renderer`: a `title`
   attribute on a lowercase (intrinsic) JSX element, and the elements in decision 1, are errors.
   `title` on a capitalised component is allowed, which is what keeps `Card title=` and
   `Notice title=` legal. The mechanism is chosen at implementation: an oxlint plugin if the pinned
   oxlint supports one, otherwise a script run by `bun run verify`. The e2e fixture that shows a
   native tooltip, select and menu as a negative control (ADR-0074) lives under `apps/desktop/e2e/`,
   outside the linted path.
6. **The probes measure, the rule holds regardless.** ADR-0074's negative controls record whether
   each native popup appears in each capture path. A leak confirms this ADR; no leak on every path
   is a reopening condition, not an exemption.

## Alternatives rejected

- **Drop the tooltips and add nothing.** Cheapest. Rejected because the shortcut hints on the rail
  and the panel's icon-only buttons are how people learn the shortcuts, and the share indicator's
  "Change it in Settings." is the only pointer from the indicator to its control (ADR-0066
  decision 2). Accessible names would survive; discoverability would not.
- **Tooltips as protected child windows, like the rail popovers.** Correct by construction, and
  too heavy: a window per hover, created lazily, which is exactly the "window created after the
  share started" case the spec lists as failure 4. The popovers earn their window because they are
  menus with state; a tooltip does not.
- **Leave as is until a probe proves a leak.** The inference is strong (a native menu is
  documented to leak, and the tooltip is drawn the same way), the fix is contained (25 sites, one
  component), and a leak during a real call is the product's worst failure. Measuring first costs
  little and is still done (decision 6), but the renderer does not wait for it.
- **Keep the native `<select>` because it is "right for desktop chrome".** That was true until the
  window had to be invisible. Settings and onboarding open during calls (the main window via
  `showBase`), so the picker can open mid-share.

## Consequences

- 25 call sites migrate; `ui/select.tsx` is replaced; `ui/tooltip.tsx` is new. Positioning may use
  a library (for example Floating UI) as long as the element stays in the window's DOM.
- Keyboard behaviour the OS gave the native select for free (type-ahead, arrows, Esc) is now the
  app's to implement and test. A regression there is an accessibility regression.
- The rail's slim state has little room; some hints become `aria-label` only.
- `desktop/flow/live-session.mdx`, `panel.mdx` and `settings.mdx` must describe the in-DOM tooltip
  and select where they describe a hint or a picker today (CLAUDE.md, "Docs track the code"), in
  the implementing PR.
- A second `verify` failure mode: a new `title` on a DOM element fails lint, and a `title` on
  `Button` fails type-check.

## Non-goals

- Main-process native UI: the tray context menu (`Menu.buildFromTemplate` in `tray.ts`), OS
  permission prompts, `dialog.showMessageBox`. They are opened by the owner's own action, outside
  the windows, and the OS owns them. The tray menu is a probe candidate in ADR-0074, not a change
  here.
- Restyling tooltips or selects beyond replacing the native popup.
- Windows- or Linux-specific behaviour.
- Removing component props named `title`.

## What would reopen this

- ADR-0074's negative controls show that a native tooltip, select popup and menu are excluded on
  every capture path on every supported OS. The ban would then cost accessibility work for no
  protection, and decision 1 narrows to what still leaks.
- Electron or Chromium exposes a way to mark popups as content-protected.
- The in-DOM select proves unusable with assistive technology in a real test, and no in-window
  implementation fixes it.
- ADR-0074's first probe shows ScreenCaptureKit ignores `setContentProtection` on macOS 26 with
  Electron 44.1.1. Then every window leaks, and this ADR's problem is moot until that is solved.

## Amendment (2026-10-23)

The OS cursor is the second thing drawn outside a window's content protection: on 2026-10-23 the
widget's status button changed the cursor to a pointer and a share captured it (seen live). The
rule is keyed on capture state, not on screen: while capture-hidden nothing OS-drawn may change over
Yui, and visible mode is untouched. It is enforced in two places: `<html data-capture-hidden>`
(set in `main.tsx` before the first render, kept by `CaptureVisibilityProvider`) with the matching
block in `assets/base.css` (default cursor everywhere, no text-field I-beam, no textarea grip, no image
drag, and `dragstart` cancelled so selected text cannot be dragged out), and `setResizable(false)` from main's `onStatusChanged` on the main window and the panel (the
rail never resizes). Not verified live: the cursor over the drag-region grip, the OS drag ghost,
and the viewer side of a Meet or Zoom share.

## Amendment (2026-10-23, later)

The cursor rule now has its own record, [ADR 0080](0080-capture-hidden-the-cursor-is-not-yuis-to-change.md):
what hidden mode forbids, what visible mode keeps, and the lint check that guards the base rule.
The amendment above stays as the account of the fix.

## Amendment (2026-11-05, accent popover)

A third OS-drawn popup sits outside content protection: macOS's press-and-hold accent popover
(hold `e` → é è ê …), a system window that appears while someone types in the Ask box or notes
and that a share or recording captures while Yui stays hidden. It is not the renderer's, so it
cannot be drawn in-DOM; it is turned off through Yui's own defaults domain instead. At launch,
before any window is created, main calls
`systemPreferences.setUserDefault("ApplePressAndHoldEnabled", "boolean", false)`
(`src/main/infrastructure/press-and-hold.ts`, macOS only; no-op elsewhere). A held key repeats;
dead keys (Option+e, a Spanish layout's `´`) keep working. The default is per bundle id, so other
apps keep the popover. Residual: the IME candidate window (CJK input) cannot be suppressed this
way. Not verified live in a packaged app or in a share.

## Amendment (2026-11-05, save dialog)

The native save dialog (`dialog.showSaveDialog`, used by the call-audio export in
`call-audio.ipc.ts`) is a fourth OS window outside protection, a sheet. Exporting while a session
(live call) runs showed it in the screen share while Yui stayed hidden. The "main-process native UI
is out of scope" line in _Applies to_ does not hold for dialogs that can open during a session.

Rule: **no native dialog while a session runs.** Main refuses the export in the
`call-audio:save-export` handler when `getActiveSessionId()` is non-null and answers
`{ savedTo: null, refused: "session-active" }`; the replay page shows "Export after the call ends:
the save window would show in a screen share." Outside a session nothing changes. Not verified live.
