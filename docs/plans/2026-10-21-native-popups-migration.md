# Native popups in the renderer — analysis and migration to an in-DOM Select

Working document. The PR that ships the last step deletes it; git keeps it.

Executes the Select half of ADR-0073 "The desktop renderer draws no OS-native popup", accepted
on 2026-10-21 after the live recording (PR #234, branch `design/capture-invisibility-audit`). The
tooltip half is PR #238 (`fix/remove-native-tooltips`). Nothing in this plan is implemented; every claim about `main` was read from the code at
`bbddebd`.

## Summary (one minute)

**The owner's question: "the live-session select works — is it because it is a flat surface without
a z-index?" No.** `z-index` only orders pixels _inside one window's_ document; it cannot move
anything in or out of a window. What decides whether a control is hidden from a screen share is
**which OS window its pixels are painted into**:

- Every Yui `BrowserWindow` calls `setContentProtection(true)` right after construction
  (`overlay-window.ts:131`, `panel-window.ts:140`, `main-window.ts:115`,
  `rail-popover-controller.ts:148`). On macOS that sets the window's `sharingType` to none, so
  ScreenCaptureKit and `desktopCapturer` skip the whole window surface — every DOM element in it,
  whatever its `z-index`, `position: fixed`, portal or top layer.
- The rail's microphone and display menus are hidden because they are **DOM inside a second
  protected `BrowserWindow`** (`rail-popover-window.ts`, rendering
  `features/rail-popover/listbox.tsx`, `mic-menu.tsx`, `display-menu.tsx`). They are not native
  menus. They got a window of their own only because the 280 px rail cannot contain a 316 px menu
  (`live-session.mdx`, "The microphone and display menus").
- A native `<select>` (`ui/select.tsx`) leaks because Chromium on macOS shows its picker as an
  **OS popup window of its own** (an `NSMenu`-style popup owned by the OS, not by the
  `BrowserWindow`), and nothing ever calls `setContentProtection` on that. The same is true of
  `title` tooltips (an OS tooltip window), native context menus and the tray menu
  (electron/electron#45971 shows a native menu captured while the protected window stayed hidden).

So the rule is: **draw every popup inside a protected window.** When the open list fits inside the
window that owns the control — the main window at Settings and the setup wizard, 1100×720 and
960×680 minimum — a plain in-DOM popover is enough. Only when the popup must extend past the host
window's bounds (the rail) does it need a protected popover window of its own.

**What this plan does:** replace `ui/select.tsx`'s native `<select>` with an in-DOM
`Select` (a `role="combobox"` button opening a `role="listbox"` popover inside the window), built on
the rail popover's `Listbox` lifted into `ui/`. The API keeps `value`, `onChange(event.target.value)`,
`disabled`, `className`, `aria-label` and `<option>` children, so the 11 call sites on `main` and the
7 on `feat/desktop-settings-redesign` need no edit except one component (`ReasoningModeOption`) and
the tests.

### Live evidence (owner, 2026-10-21, macOS 26, Electron 44.1.1, second Mac viewing a real share)

| Observation                                                                 | Status                                                   |
| --------------------------------------------------------------------------- | -------------------------------------------------------- |
| Every Yui window (rail, panel, main, rail popover) absent from the share    | confirmed live                                           |
| The rail's microphone and display menus absent from the share               | confirmed live                                           |
| A native `<select>` picker (Settings) visible in the share                  | confirmed live                                           |
| Native `title` tooltips visible in the share                                | confirmed live                                           |
| The _mechanism_ (OS-owned popup window vs pixels inside a protected window) | inferred from Chromium's architecture and electron#45971 |
| Context menus, alert/confirm, file dialogs, tray menu leaking               | inferred, not run                                        |

### Decisions

| #   | Decision                                                                                                                                                                                 | Why                                                                                                                                                                       | ADR                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1   | No OS-native popup from the renderer: `<select>`, `<datalist>`, date/time/color inputs, native context menus, `alert/confirm/prompt`                                                     | Their pixels live in OS windows no `setContentProtection` call covers; the select leak is confirmed live                                                                  | reuses ADR-0073 decision 1 (proposed, PR #234)                    |
| 2   | Decision rule: in-DOM popover when the open popup fits inside the host window; a protected popover window only when it must leave the host's bounds                                      | In-window pixels are protected with the window; a second window is heavy (lazy creation mid-share is the spec's failure 4) and earns its cost only when nothing else fits | new rule, recorded in `live-session.mdx`; no ADR                  |
| 3   | `ui/select.tsx` becomes an in-DOM `Select`: `<button role="combobox" aria-haspopup="listbox">` + a `role="listbox"` popover rendered in the same window's DOM                            | ADR-0073 decision 3; it is what the rail menus already do, one window closer                                                                                              | reuses ADR-0073 decision 3                                        |
| 4   | The rail popover's `Listbox` moves to `ui/listbox.tsx` and gains type-ahead; `MicMenu`, `DisplayMenu` and `Select` share it                                                              | One keyboard model for every list; the shipped, tested code is reused rather than duplicated                                                                              | none                                                              |
| 5   | The `Select` API stays source-compatible: `value`, `onChange(event)` with `event.target.value`, `disabled`, `className`, `aria-label`, `<option>` children (mapped to in-DOM options)    | Zero edits at the 11 call sites on `main` and the 7 on `feat/desktop-settings-redesign`, so the redesign merges without conflicts in its sections                         | none                                                              |
| 6   | Positioning is hand-written: `position: fixed` in a portal, below the trigger, flipped above when it fits better, `max-height` capped to the free space, inner scroll; no new dependency | The only failure of an in-DOM popup is clipping at the window edge; ~40 lines cover it. `@floating-ui/react-dom` (already in `bun.lock` via web-ui) is the fallback       | none (ADR-0073 allows a library "as long as it stays in the DOM") |
| 7   | Keyboard and ARIA follow the WAI-ARIA APG "Select-Only Combobox" pattern, with DOM focus roving into the listbox (the shipped `Listbox` model) instead of `aria-activedescendant`        | Parity with the native select is the accessibility bar; roving focus is what the rail menus ship and test today                                                           | none                                                              |
| 8   | Tests use two helpers (`selectOption`, `expectSelectValue`) in `src/renderer/src/test/select.ts`, replacing `user.selectOptions` and `toHaveValue` mechanically                          | One rewrite recipe serves `main` and the redesign branch                                                                                                                  | none                                                              |
| 9   | Main-process native UI (tray menu, OS dialogs) stays out of scope                                                                                                                        | ADR-0073 non-goal; opened by the owner's own click, outside any window                                                                                                    | reuses ADR-0073 non-goals                                         |

### Open questions

1. **Order against `feat/desktop-settings-redesign`.** This PR touches `settings-page.tsx` in one
   place (`ReasoningModeOption`) and its test in ~14 lines; the redesign rewrites both. Land this
   first and give the redesign the 2-minute recipe in "Rebase recipe", or land the redesign first
   and apply the recipe here. Owner's call; the plan is written for "this first".
2. **Tab while the list is open.** APG says Tab commits the focused option and moves on; the macOS
   native menu swallows Tab. The plan follows APG. Reverse it if the owner prefers native feel.
3. **Resolved:** the ADR is 0073 (renumbered in #234 because `main` took 0069–0072).

### Out of scope

- `title` tooltips (25 DOM sites per ADR-0073; `fix/remove-native-tooltips`).
- The lint rule that forbids `<select>` and `title` on intrinsic elements (ADR-0073 decision 5,
  PR #234). This plan leaves the renderer with zero `<select>` so that rule passes when it lands.
- The capture probes and the provider matrix (PR #234's spec). This plan only states how the new
  Select joins them as a positive control.
- The tray icon and menu (`main/tray.ts`), OS permission prompts, `dialog.*`.
- Restyling beyond replacing the native picker; Windows/Linux specifics.

---

## 1. Inventory of native-popup sources in `apps/desktop/src/renderer`

"Open during a live session?" — the main window (`?surface=base`, Settings and the setup wizard) is
re-shown mid-session by `router.showBase()` (rail chevron, tray "Show", Dock click;
`live-session.mdx`, "Back to the base app without ending"), and Settings can replay onboarding
(`onReplayOnboarding`), so Settings and the wizard can both be open while a share runs.

| Source                                                  | File:line (`main` @ `bbddebd`)                                                                                                                                                                                                                                                                                                                                                         | Window                                                                       | Open during live session?                | Leak                                                                                     | Replacement                                                                                  |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Native `<select>` (`ui/select.tsx:9`)                   | `features/settings/settings-page.tsx:208` (language), `:236` (theme), `:309` (audio mode), `:334` (capture display), `:369` (transcription mode), `:418` (reasoning), `:437` (recap reasoning)                                                                                                                                                                                         | main, Settings                                                               | yes (`showBase`)                         | **confirmed live**                                                                       | in-DOM `Select` (step 2)                                                                     |
| Native `<select>`                                       | `features/onboarding/answers-step.tsx:192` (provider), `:302` (local model)                                                                                                                                                                                                                                                                                                            | main, setup mode (960×680)                                                   | yes, on a replay from Settings           | confirmed (same component)                                                               | in-DOM `Select`                                                                              |
| Native `<select>`                                       | `features/onboarding/readiness-stage.tsx:260` (microphone, `disabled` when audio mode is `system`), `:331` (listen to)                                                                                                                                                                                                                                                                 | main, setup mode                                                             | yes, on a replay                         | confirmed (same component)                                                               | in-DOM `Select`                                                                              |
| Native `<select>` (redesign branch)                     | `feat/desktop-settings-redesign`: `general-section.tsx:99,127`, `audio-section.tsx:129,169`, `transcription-section.tsx:49`, `answers-section.tsx:249` (key provider), `:283` (recap); onboarding unchanged                                                                                                                                                                            | main, Settings                                                               | yes                                      | confirmed (same component)                                                               | in-DOM `Select`, no edit needed (API kept)                                                   |
| `title` tooltips on DOM elements                        | 25 sites in 9 files (ADR-0073's count, re-verified: `widget.tsx` 14, `ask-panel.tsx` 4 via `Button`, 1 each in `panel.tsx`, `home-page.tsx:360`, `llm-download-panel.tsx:148`, `source-badges.tsx:64`, `answer-markdown.tsx:35`, `api-key-row.tsx:148`, `share-visibility-indicator.tsx:58`)                                                                                           | rail, panel, main                                                            | yes (rail shortcut hints, panel buttons) | **confirmed live**                                                                       | out of scope: `fix/remove-native-tooltips`                                                   |
| `<datalist>`, `<input type=date/time/month/week/color>` | none                                                                                                                                                                                                                                                                                                                                                                                   | —                                                                            | —                                        | —                                                                                        | keep banned (ADR-0073 decision 1)                                                            |
| Native context menu                                     | none: no `onContextMenu`/`contextmenu` handler in the renderer, no `webContents.on("context-menu")` or `Menu.popup` in `src/main`, no menu IPC channel. Electron shows no context menu unless the app builds one                                                                                                                                                                       | —                                                                            | —                                        | none today                                                                               | never add `Menu.popup` from a renderer surface; an in-DOM menu if one is ever needed         |
| Spellcheck suggestion menu                              | Electron's `spellcheck` defaults to on (no `webPreferences.spellcheck` set); the red underline is painted in-DOM (protected). Suggestions only appear through a context menu, which does not exist                                                                                                                                                                                     | main (`<textarea>` in `note-editor`, `profile-editor`, `conversation-stage`) | yes                                      | none today (inferred)                                                                    | nothing; same rule as context menus                                                          |
| `window.alert/confirm/prompt`                           | none; `profiles/confirm-dialog.tsx`, `history/thread-dialogs.tsx`, `share-visibility/visible-start-dialog.tsx` are in-DOM                                                                                                                                                                                                                                                              | —                                                                            | —                                        | an `alert()` is an OS sheet: inferred leak                                               | keep banned                                                                                  |
| `<input type="file">`, `dialog.showOpenDialog`          | none in renderer or main                                                                                                                                                                                                                                                                                                                                                               | —                                                                            | —                                        | an `NSOpenPanel` is an OS window/sheet: inferred leak                                    | if ever needed, open from main only while no session runs; prefer drag-and-drop              |
| Chromium autofill dropdown                              | Electron has no form-history or password autofill store; its autofill popup widget serves `<datalist>` only. `autoComplete="off"` is set on the two secret fields (`api-key-row.tsx:187`, `sign-in-panel.tsx:211`); the other text inputs (`profile-picker.tsx:162` search, `checklist-tab.tsx:112`, `thread-detail.tsx:177`, `ask-panel.tsx:428`, `TextField` sites) have no datalist | main, panel                                                                  | yes                                      | none (inferred from Electron's autofill scope)                                           | `<datalist>` stays banned; no change                                                         |
| Tray menu + `tray.setToolTip`                           | `main/tray.ts:40-57` (`Menu.buildFromTemplate`, "Show", Language radio, Quit)                                                                                                                                                                                                                                                                                                          | OS menu bar (no window)                                                      | only when the owner clicks it            | inferred leak (electron#45971); the icon itself is in every full-screen share regardless | out of scope (ADR-0073 non-goal); the icon's exposure is a product question, not this plan's |
| Rail microphone/display menus                           | `features/rail-popover/*` in `main/windows/rail-popover-window.ts`                                                                                                                                                                                                                                                                                                                     | protected popover window beside the rail                                     | yes                                      | **confirmed hidden**                                                                     | keep; its `Listbox` is lifted and shared (step 1)                                            |

## 2. Target architecture

### Two in-window patterns, one rule

```
                    protected BrowserWindow (setContentProtection)
   ┌────────────────────────────────────────────────────┐
   │  Settings / setup wizard  (1100×720 / 960×680 min) │
   │   [Theme ▾]                                        │
   │   ┌──────────────┐  in-DOM Select popover          │
   │   │ System       │  (portal, position: fixed)      │
   │   │ Light — n/a  │  fits → hidden with the window  │
   │   │ Dark      ✓  │                                 │
   │   └──────────────┘                                 │
   └────────────────────────────────────────────────────┘

   ┌──────────┐  ┌──────────────────────┐
   │ rail     │  │ rail popover window  │  a 316 px menu cannot fit in a 280 px
   │ 280 px   │  │ (protected, its own  │  rail → second protected window.
   │ [mic ▾]  │  │  BrowserWindow)      │  Same Listbox, different host.
   └──────────┘  └──────────────────────┘
```

**Rule (decision 2).** A popup is drawn in the DOM of the window that owns its trigger when the open
popup can be placed fully inside that window (flipped or clamped, never clipped). It gets a
protected popover window only when it must extend beyond the host's bounds. Today that is only the
rail. The panel (min 360×320, `panel-window.ts:18`) has no select; if one appears there, the
in-DOM popover still applies but with its `max-height` capped to the free space (scrolling), and
the protected-window path is the fallback only if the list is unusable at that height.

Why in-DOM is always enough in the main window: the tallest lists are the microphones (N inputs),
the local models (the runnable catalog) and the displays (1 + N); with 32 px rows and a 320 px cap
the popover is at most ~330 px. A trigger is ≤ 40 px tall in a window ≥ 680 px, so the larger of
the spaces above and below is ≥ 320 px: the cap always fits in one direction. The scroll fallback
exists for the setup window clamped to a small work area (`setup-window-bounds.ts:16`).

Why the pieces that ship today are reused:

- `features/rail-popover/listbox.tsx` already gives: `role="listbox"` with `aria-label`, options
  found by `[role="option"]` and skipped when `aria-disabled`, focus on the selected option (else
  the first) when the list appears, ArrowUp/Down with wrap, Home/End, Enter/Space choosing by
  `click()`. Missing for a select: type-ahead, PageUp/PageDown (optional), and the trigger that
  opens/closes it. It is tested in `rail-popover.test.tsx` ("RailPopover — keyboard", 7 cases).
- Esc is handled by the popover window (`rail-popover.tsx`) at window level; the in-DOM `Select`
  handles Esc on its own popover, so `Listbox` keeps not handling it.

### Files after the migration

```
src/renderer/src/ui/listbox.tsx            lifted Listbox (+ type-ahead, PageUp/Down)
src/renderer/src/ui/listbox.test.tsx       keyboard cases moved/duplicated from rail-popover.test
src/renderer/src/ui/select.tsx             in-DOM Select + SelectOption
src/renderer/src/ui/select.module.css      trigger (today's .select styles), popover, option
src/renderer/src/ui/select.test.tsx        combobox/listbox behaviour, positioning (jsdom-safe)
src/renderer/src/ui/use-popover-position.ts  flip/clamp maths, pure function + hook
src/renderer/src/test/select.ts            selectOption(), expectSelectValue(), openSelect()
src/renderer/src/features/rail-popover/mic-menu.tsx, display-menu.tsx   import from @renderer/ui/listbox
```

## 3. The `Select` API

Source-compatible with every call site read on `main` and on the redesign branch. The call sites
use exactly: `value` (string), `onChange={(event) => … event.target.value …}` (including
`event.target.value as CloudMode`), `aria-label`, `disabled` (readiness microphone), `className`
(readiness `micSelect`; redesign `styles.select`), and `<option value disabled>text</option>`
children, sometimes with `key` and a `""` sentinel value (`PRIMARY_DISPLAY_VALUE`, "System
default", a missing local model). No `optgroup`, `multiple`, `name`, `id`, `onBlur` or `ref`.

```ts
export interface SelectChangeEvent {
  /** Shaped like the native event so `event.target.value` keeps compiling at every call site. */
  target: { value: string };
}

export interface SelectProps {
  value: string;
  onChange: (event: SelectChangeEvent) => void;
  disabled?: boolean;
  className?: string;
  /** One of the two is required: the trigger is the combobox and needs an accessible name. */
  "aria-label"?: string;
  "aria-labelledby"?: string;
  id?: string;
  /** `<option>` elements (mapped to `SelectOption`) or `SelectOption` elements. */
  children: ReactNode;
}

/** The in-DOM option. `<option>` children are converted to this; a custom option component returns it. */
export function SelectOption(props: { value: string; disabled?: boolean; children: ReactNode }): JSX.Element;
export function Select(props: SelectProps): JSX.Element;
```

Rendering:

```
<button type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open}
        aria-controls={listboxId} aria-label=… disabled=… data-value={value}
        className={styles.trigger}>
  {selectedLabel}            ← text of the option whose value === value; "" when none
  <ChevronDown aria-hidden/> ← lucide, replacing today's data-URI chevron
</button>
{open && createPortal(
  <div className={styles.popover} style={position} data-placement="below|above">
    <Listbox id={listboxId} label={ariaLabel} onSelect={choose} onDismiss={close}>
      …SelectOption → <div role="option" aria-selected aria-disabled tabIndex={-1} data-value>
    </Listbox>
  </div>, document.body)}
```

- `<option>` children are mapped with `Children.map`: an element whose `type === "option"`
  becomes `<SelectOption value={props.value} disabled={props.disabled}>{props.children}</SelectOption>`.
  The option labels for the closed trigger come from the same mapping (no DOM query), so the
  listbox is mounted only while open.
- A component that _returns_ `<option>` (today only `ReasoningModeOption` in
  `settings-page.tsx:75-85`, and the same name in the redesign's `answers-section.tsx`) cannot be
  seen through the mapping; it returns `<SelectOption>` instead. One import + one tag per branch.
- `onChange` fires only when the chosen value differs from `value`, mirroring the native select.
- `data-value` on the trigger and on each option is what the test helpers read.

### Keyboard and ARIA (APG "Select-Only Combobox")

Reference: https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/

| Context        | Key                                                 | Behaviour                                                                                                    |
| -------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| closed trigger | Enter, Space, ArrowDown, Alt+ArrowDown              | open; focus the selected option (else the first)                                                             |
| closed trigger | ArrowUp                                             | open; focus the selected option (else the last)                                                              |
| closed trigger | Home / End                                          | open; focus first / last option                                                                              |
| closed trigger | printable character                                 | open; focus the first option whose label starts with it (APG), rather than changing the value silently       |
| open list      | ArrowDown / ArrowUp                                 | move focus; wraps (kept from the shipped `Listbox`; APG and the macOS menu do not wrap — accepted deviation) |
| open list      | Home / End                                          | first / last enabled option                                                                                  |
| open list      | PageUp / PageDown                                   | move 10 (optional, cheap once type-ahead exists)                                                             |
| open list      | printable characters                                | type-ahead: same character cycles matches; a prefix typed within 500 ms narrows                              |
| open list      | Enter, Space                                        | choose the focused option, close, focus the trigger                                                          |
| open list      | Escape                                              | close without changing, focus the trigger                                                                    |
| open list      | Tab / Shift+Tab                                     | choose the focused option, close, let focus move on (APG; open question 2)                                   |
| open list      | click outside, window blur, resize, ancestor scroll | close without changing; focus stays where the click put it                                                   |
| open list      | click an option                                     | choose; a disabled option (`aria-disabled`) is inert for mouse and keys                                      |

ARIA and announcements: the trigger's accessible name is the `aria-label` and its value is its
text (the selected label), so VoiceOver reads "Theme, Dark, pop-up button"; `aria-expanded` flips;
the listbox carries the same `aria-label`; the focused option is announced because DOM focus moves
to it (no `aria-activedescendant`); `aria-selected="true"` marks the current value. Focus returns to
the trigger on every close except Tab and click-outside. Disabled select: the native `disabled`
attribute on the button. Scrolling the focused option into view uses
`scrollIntoView?.({ block: "nearest" })` (optional call: jsdom lacks it).

### Positioning (decision 6)

Pure function `popoverPosition({ trigger: DOMRect, contentHeight, viewport: {width, height}, cap = 320, gap = 4, margin = 8 })`:

1. `below = viewport.height - trigger.bottom - gap - margin`; `above = trigger.top - gap - margin`.
2. `desired = min(contentHeight, cap)`.
3. Placement: below if `desired <= below`; else above if `desired <= above`; else the larger side
   with `maxHeight = that side` (inner `overflow-y: auto`).
4. `left = clamp(trigger.left, margin, viewport.width - width - margin)`; `width = max(trigger.width, contentWidth)` capped to `viewport.width - 2*margin`.

Measured in a `useLayoutEffect` after the portal mounts (the listbox renders invisible for one
frame while measured), re-measured on `resize`; closed on ancestor `scroll` (capture phase, ignoring
scroll events originating inside the popover). `z-index: var(--z-popover)` (a new token in
`base.css`; none of the `--z-*` kind exists today) orders it above the page _inside the window_ —
which is all a z-index ever does.

## 4. Migration, in small commits

One PR, four commits, ordered so the first two touch nothing the settings redesign changes.

1. **`refactor(desktop): lift the rail popover Listbox into ui/`** — move
   `features/rail-popover/listbox.tsx` to `ui/listbox.tsx`; add type-ahead and PageUp/PageDown;
   add an `onDismiss`/`onSelect` pair the rail menus do not use; update the two imports
   (`mic-menu.tsx`, `display-menu.tsx`); move the keyboard cases into `ui/listbox.test.tsx` and
   keep `rail-popover.test.tsx`'s "RailPopover — keyboard" group as integration coverage. No
   behaviour change in the rail menus. Files: `ui/listbox.tsx`, `ui/listbox.test.tsx`,
   `features/rail-popover/{mic-menu,display-menu}.tsx`, `features/rail-popover/listbox.tsx`
   (deleted). Nothing here overlaps the redesign.
2. **`feat(desktop): in-DOM Select behind the native select's API`** — `ui/select.tsx` (`Select`,
   `SelectOption`, `SelectChangeEvent`), `ui/use-popover-position.ts` (+ test of the pure
   function), `ui/select.module.css` (today's trigger styles kept; `.select option` rule and the
   data-URI chevron go; popover and option styles borrowed from `rail-popover.module.css`'s
   `.option` tokens), `ui/select.test.tsx`, `test/select.ts` helpers. The file comment that argues
   for the OS picker is replaced by the mechanism in this plan's summary. Still no call-site edit.
3. **`refactor(desktop): call sites and tests on the in-DOM Select`** — `settings-page.tsx`:
   `ReasoningModeOption` returns `<SelectOption>`; update the `PRIMARY_DISPLAY_VALUE` comment
   (it says "`<select>` values are always strings"; still true of the component). Tests:
   `settings-page.test.tsx` (7 × `selectOptions`, 7 × `toHaveValue`, 1 × `within(select)`),
   `setup-wizard.test.tsx` (6 × `selectOptions`, `toHaveValue`, 2 × `within(select).getAllByRole("option")`
   which must open the list first). No other renderer test touches a select. Mapping:
   - `await user.selectOptions(X, v)` → `await selectOption(user, X, v)`
   - `expect(X).toHaveValue(v)` → `expectSelectValue(X, v)`
   - `within(X).getAllByRole("option")` → `(await openSelect(user, X)).getAllByRole("option")`
   - `getByLabelText(...)` and `getByRole("combobox", { name })` stay as they are (aria-label on the button).
4. **`docs(desktop): the select is drawn inside the window`** — see §6.

`bun run verify` after each commit; `bun run test:desktop` is the fast loop.

### Rebase recipe for `feat/desktop-settings-redesign` (if this lands first)

- `answers-section.tsx`: `import { Select, SelectOption } from "@renderer/ui/select"`;
  `ReasoningModeOption` returns `<SelectOption value={mode} disabled={!available}>…</SelectOption>`.
- `settings-page.test.tsx` (redesign version, lines ~260, 270, 419, 457, 491, 580, 656, 685, 735):
  apply the three-line mapping above; `within(section).queryByRole("combobox")` at ~205 is
  unchanged.
- The seven `Select` usages in `general-section.tsx`, `audio-section.tsx`,
  `transcription-section.tsx`, `answers-section.tsx` compile and render unchanged.

If the redesign lands first, commit 3 applies the same recipe to the section files instead of
`settings-page.tsx`.

## 5. Test plan

**Unit (vitest + testing-library, jsdom).**

- `ui/listbox.test.tsx`: the seven keyboard cases from `rail-popover.test.tsx` plus type-ahead
  (single char cycles, prefix within 500 ms, no match leaves focus), PageUp/PageDown, disabled
  options skipped.
- `ui/use-popover-position.test.ts`: pure-function table — fits below; flips above when below is
  short; caps `maxHeight` to the larger side when neither fits; horizontal clamp at the right edge;
  width never below the trigger's.
- `ui/select.test.tsx`: closed trigger shows the selected label and `aria-expanded=false`; opens on
  click/Enter/Space/ArrowDown/ArrowUp/Home/End/printable; focus lands on the selected option; Enter
  and click fire `onChange` with `{ target: { value } }` and close; choosing the current value fires
  nothing; Esc closes without `onChange` and refocuses the trigger; Tab commits; click outside
  closes; `disabled` select never opens; disabled option inert; `<option>` children and
  `SelectOption` children both render; `aria-controls` points at the listbox; `data-value` on
  trigger and options.
- Feature tests migrate mechanically (step 3); the helpers in `test/select.ts`:

  ```ts
  export async function openSelect(user, combobox) { await user.click(combobox); return within(document.getElementById(combobox.getAttribute("aria-controls")!)!); }
  export async function selectOption(user, combobox, value) { const list = await openSelect(user, combobox); await user.click(list.getByRole("option", { name: … }) /* by data-value */); }
  export function expectSelectValue(combobox, value) { expect(combobox).toHaveAttribute("data-value", value); }
  ```

**Capture probes (PR #234's spec, decision 5).** The spec's negative controls (native tooltip,
native `<select>`, `Menu.popup()`) come from an e2e-only fixture window outside the renderer. This
plan adds the in-DOM Select as the **positive control for the in-window claim**:

- Protected run: open Settings via `showBase`, open the "Theme" Select, capture through the three
  paths (`screencapture -x`, `desktopCapturer`, `getDisplayMedia`). Expected: the marker, the
  window and the open listbox are all absent.
- Render control: the same with "Visible in screen share" on (packaged build) or the dev control
  build. Expected: the open listbox _is_ in the capture — proving the probe can see an in-DOM
  popover at all, so "absent" in the protected run means something.
- Negative control (unchanged from the spec): the fixture's native `<select>` picker open during a
  protected capture. Expected per the live evidence: present. Recorded, not asserted (spec
  decision 6).

Rows are appended to the evidence file with `provider: "probe"` and `client` = path, as the spec
defines.

**Manual check before merge** (recorded in the PR body as "verified live" or "not verified live"):
on macOS 26 with a real share to a second Mac, open each of the 11 selects while sharing; VoiceOver
pass over one Settings select and the wizard's microphone select.

## 6. Docs to update in the shipping PR (CLAUDE.md, "Docs track the code")

| Page                                                                | Change                                                                                                                                                                                                                       |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `desktop/flow/live-session.mdx`, "The microphone and display menus" | Replace "a native menu is not capture-protected" with the rule: popups are drawn inside a protected window; the rail's menus get their own window only because they cannot fit in the rail; Settings' selects are in-DOM.    |
| `desktop/flow/settings.mdx`                                         | Rows 33, 34, 87, 88, 97, 113 keep "Select: …"; add one paragraph after the first table: the select is an in-window list (keyboard: arrows, Home/End, type-ahead, Esc), never the OS picker, so it is hidden with the window. |
| `desktop/flow/onboarding.mdx`                                       | Lines 287, 304, 339, 340 ("a 'Model' select", "'Provider and model' select", "'Microphone' select", "'Listen to' select"): same one-line note once, in the Ready stage section.                                              |
| ADR-0073 (`docs/adr/00NN-no-native-popups-in-the-renderer.md`)      | Status line: Select part implemented in this PR; tooltips pending `fix/remove-native-tooltips`. If #234 has not merged, add the note to #234 instead and link this PR.                                                       |
| `docs/specs/2026-10-21-capture-invisibility-audit-design.md`        | Status banner: decision 4's Select half shipped (PR link); probes still pending.                                                                                                                                             |
| `docs/plans/2026-10-21-native-popups-migration.md`                  | Deleted by the PR that ships step 3.                                                                                                                                                                                         |

No `features/` doc covers the overlay's capture invisibility today; none is added here.

## 7. Risks

| Risk                                                                                    | Mitigation                                                                                                                                                         |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Merge conflict with `feat/desktop-settings-redesign` on `settings-page.tsx` / its test  | Only commit 3 overlaps; the recipe above is mechanical and listed line by line; the API is kept so the seven section selects need nothing                          |
| Accessibility regression vs the native select (type-ahead, SR announcement)             | APG pattern followed and unit-tested; a VoiceOver pass is a merge condition; ADR-0073's reopen clause covers "unusable with assistive technology"                  |
| Popover clipped by the window edge (the only failure of the in-DOM approach)            | Flip + capped `max-height` + scroll, tested as a pure function; the main window's minimum sizes guarantee the 320 px cap fits in one direction                     |
| Portal + `position: fixed` drifts when an ancestor scrolls                              | Close on ancestor scroll and on resize (native menus on macOS close on resize too)                                                                                 |
| A listbox mounted in a portal escapes a Card's `overflow` but also its CSS-module scope | The popover carries its own module classes; tokens come from `:root` (`--ov-*`), as the rail popover already does                                                  |
| The "in-DOM is protected" inference is wrong on some capture path                       | The probe's render control + protected run turn it into a measurement; the live share on 2026-10-21 already showed the rail popover (in-DOM, second window) hidden |
| The lint rule from PR #234 lands before this and flags `ui/select.tsx`                  | Commit 2 removes the only `<select>` in the renderer; coordinate numbering with #234 (open question 3)                                                             |
