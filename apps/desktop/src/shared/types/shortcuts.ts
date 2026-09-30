import type { MessageKey } from "@invisible-assistant/i18n";

/**
 * Global (system-wide) keyboard shortcuts — `docs/execution-plan.md` Phase 3,
 * `09-reimplementation-reference.md` §8. Shape adapted from Kaipu's
 * `SHORTCUT_ACTIONS` / `ShortcutSettings` / `ShortcutDefinition` /
 * `SHORTCUT_DEFINITIONS` (`kaipu-record-monorepo`'s
 * `src/shared/types/ipc.ts`), reused per `docs/adr/0005-kaipu-reuse-approval.md`.
 *
 * Phase 3 shipped six actions, not the spec's full seven — emergency erase
 * stays dropped per `docs/adr/0009-emergency-erase-dropped-for-now.md`, not
 * bindable, not in `SHORTCUT_ACTIONS`, not in the editor. Phase 7 (`docs/execution-plan.md`
 * / `docs/progress.md`'s own Phase 7 entry) adds the three session/
 * answer-thread actions Phase 3 explicitly deferred:
 *
 * - `captureScreenshot` — the spec's `Cmd+Enter`/`Ctrl+Enter` is documented
 *   as dual-purpose ("starts a session from the home screen, or captures a
 *   manual screenshot during a session"); session-start does not exist yet
 *   (Phase 8/9), so this action is scoped to screenshot-capture only for
 *   now. The exact seam where a future phase should branch on "is a session
 *   active" lives in `apps/desktop/src/main/index.ts`'s `shortcutHandlers`
 *   object, at this same key — see that file's own comment.
 * - `previousAnswer` / `nextAnswer` — jump between completed `ask` bubbles
 *   in the live thread (`src/renderer/src/features/thread/thread-view.tsx`).
 * - `scrollThreadUp` / `scrollThreadDown` — scroll the thread by shortcut,
 *   mirroring `moveWidget*`'s "one action per direction" shape below (a
 *   global shortcut binds one accelerator to one callback; there is no
 *   single "scroll" primitive).
 *
 * Task 13 (spec "Shortcuts") adds the two-surface session flow's remaining
 * pair: `togglePanel` — shows or hides the panel under the session window's
 * widget, a no-op with no session active, since the panel only exists inside
 * the session window — and `showBaseApp` — brings the base app forward
 * during a session without ending it, the keyboard equivalent of the
 * widget's profile chevron.
 *
 * The detached-panel spec's shortcut task retires `toggleVisibility`
 * outright rather than repointing it: nothing hides the widget any more — it
 * is the session's status light, and the app is invisible to screen capture
 * by construction, so hiding it protects nobody and costs the only
 * reference a person has that capture is running. `togglePanel` — something
 * done many times in a call, not an emergency that never happened — takes
 * the short `CommandOrControl+\` chord that retiring `toggleVisibility`
 * frees. `moveOverlay*` becomes `moveWidget*`, same accelerators: with two
 * session windows, "overlay" no longer names one of them, and the widget is
 * the one these actions move. `gatherWindows` brings both session windows to
 * the screen the cursor is on.
 *
 * `askAboutTheCall` (`docs/superpowers/specs/2026-09-07-ask-about-the-call-design.md`,
 * Task 1 of `docs/superpowers/plans/2026-09-07-ask-about-the-call.md`) answers
 * the last question asked of you in the call without typing one — Ask's own
 * `AskRequest.question` accepts `null` for exactly this. This task only
 * registers the action and its default accelerator; wiring `CommandOrControl+Shift+A`
 * to an actual handler in `src/main/index.ts`'s `shortcutHandlers` and
 * substituting the instruction main sends when `question` is `null` are
 * Task 2's job.
 */
export const SHORTCUT_ACTIONS = [
  "moveWidgetUp",
  "moveWidgetDown",
  "moveWidgetLeft",
  "moveWidgetRight",
  "toggleClickThrough",
  "captureScreenshot",
  "previousAnswer",
  "nextAnswer",
  "scrollThreadUp",
  "scrollThreadDown",
  "togglePanel",
  "showBaseApp",
  "gatherWindows",
  "askAboutTheCall",
] as const;
export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number];

export function isShortcutAction(value: unknown): value is ShortcutAction {
  return typeof value === "string" && (SHORTCUT_ACTIONS as readonly string[]).includes(value);
}

/** Electron accelerator string per action (e.g. "CommandOrControl+M"). */
export type ShortcutSettings = Record<ShortcutAction, string>;

/**
 * The single source of truth for every shortcut: its per-platform default
 * accelerator plus the copy the editor UI shows. `label`/`description` are
 * `@invisible-assistant/i18n` message keys, never literal English — per
 * ADR-0004, every string a user sees goes through the message catalog.
 * `MessageKey` is a type-only import (erased at build time, like the
 * existing `Locale` import in `settings.ts`), so this file still carries no
 * i18n *runtime* dependency — only the exact same compile-time guarantee a
 * component's own `t("...")` call gets, applied to a field instead.
 *
 * Both platform defaults are plain data on purpose: this file must never
 * read `process.platform` (the renderer may not even have `process`
 * available — sandboxed, no Node). Resolving *which* accelerator applies on
 * the running machine is `src/main/shortcuts/default-shortcuts.ts`'s job, in
 * the main process, the one place that safely has `process.platform`.
 */
export interface ShortcutDefinition {
  action: ShortcutAction;
  /** Accelerator used on macOS when the user hasn't rebound the action. */
  macAccelerator: string;
  /** Accelerator used on Windows/Linux when the user hasn't rebound the action. */
  otherAccelerator: string;
  /** i18n message key for the editor row's title. */
  label: MessageKey;
  /** i18n message key for the editor row's one-line explanation. */
  description: MessageKey;
}

/**
 * The documented default set (`09-reimplementation-reference.md` §8, scoped
 * per ADR-0009): move is four discrete actions because
 * `globalShortcut.register` binds one accelerator to one callback — there is
 * no single "arrow key" primitive. Toggle click-through uses
 * `CommandOrControl+…`: Electron's own cross-platform accelerator token
 * resolves to Cmd on macOS and Ctrl on Windows/Linux from a single string,
 * so both platform columns are identical for that action — unlike the move
 * actions, which use a literally different chord per platform
 * (`Command+Alt` vs `Control`). On macOS they were `Alt` alone until the
 * owner asked for them back: a global `Option+Arrow` steals word-by-word
 * cursor movement from every text field on the system.
 *
 * Phase 7's five additions all use `CommandOrControl+…` too, for the same
 * reason — `09` §8's own table gives one accelerator per action, not a
 * per-platform pair, for all five. Electron's key-code names (confirmed
 * directly against `v44.1.1`'s own `docs/tutorial/keyboard-shortcuts.md`,
 * never assumed): `Return` is the canonical Enter key name (`Enter` is a
 * documented alias); `[` and `]` are literal, valid key codes; `Up`/`Down`
 * are the same arrow-key tokens `moveWidgetUp`/`moveWidgetDown` already use
 * above.
 *
 * `togglePanel` now uses `CommandOrControl+\` on both platforms — the
 * accelerator retiring `toggleVisibility` freed (see the module doc above).
 * `gatherWindows` follows the same per-platform-modifier shape as the move
 * actions, since `G` alone is not a token that reads as "bring the windows
 * here" without a modifier.
 */
export const SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  {
    action: "moveWidgetUp",
    macAccelerator: "Command+Alt+Up",
    otherAccelerator: "Control+Up",
    label: "shortcuts.moveWidgetUp.label",
    description: "shortcuts.moveWidgetUp.description",
  },
  {
    action: "moveWidgetDown",
    macAccelerator: "Command+Alt+Down",
    otherAccelerator: "Control+Down",
    label: "shortcuts.moveWidgetDown.label",
    description: "shortcuts.moveWidgetDown.description",
  },
  {
    action: "moveWidgetLeft",
    macAccelerator: "Command+Alt+Left",
    otherAccelerator: "Control+Left",
    label: "shortcuts.moveWidgetLeft.label",
    description: "shortcuts.moveWidgetLeft.description",
  },
  {
    action: "moveWidgetRight",
    macAccelerator: "Command+Alt+Right",
    otherAccelerator: "Control+Right",
    label: "shortcuts.moveWidgetRight.label",
    description: "shortcuts.moveWidgetRight.description",
  },
  {
    action: "toggleClickThrough",
    macAccelerator: "CommandOrControl+M",
    otherAccelerator: "CommandOrControl+M",
    label: "shortcuts.toggleClickThrough.label",
    description: "shortcuts.toggleClickThrough.description",
  },
  {
    action: "captureScreenshot",
    macAccelerator: "CommandOrControl+Return",
    otherAccelerator: "CommandOrControl+Return",
    label: "shortcuts.captureScreenshot.label",
    description: "shortcuts.captureScreenshot.description",
  },
  {
    action: "previousAnswer",
    macAccelerator: "CommandOrControl+[",
    otherAccelerator: "CommandOrControl+[",
    label: "shortcuts.previousAnswer.label",
    description: "shortcuts.previousAnswer.description",
  },
  {
    action: "nextAnswer",
    macAccelerator: "CommandOrControl+]",
    otherAccelerator: "CommandOrControl+]",
    label: "shortcuts.nextAnswer.label",
    description: "shortcuts.nextAnswer.description",
  },
  {
    action: "scrollThreadUp",
    macAccelerator: "CommandOrControl+Shift+Up",
    otherAccelerator: "CommandOrControl+Shift+Up",
    label: "shortcuts.scrollThreadUp.label",
    description: "shortcuts.scrollThreadUp.description",
  },
  {
    action: "scrollThreadDown",
    macAccelerator: "CommandOrControl+Shift+Down",
    otherAccelerator: "CommandOrControl+Shift+Down",
    label: "shortcuts.scrollThreadDown.label",
    description: "shortcuts.scrollThreadDown.description",
  },
  {
    action: "togglePanel",
    // The spec's own `CommandOrControl+\`, now that `toggleVisibility` — the
    // action that held it since Phase 3 — is retired rather than
    // repointed: `globalShortcut.register` gives an accelerator to whichever
    // action registers first and fails the other, which is why this action
    // shipped on `CommandOrControl+Shift+\` instead (see the module doc
    // above). Hiding the panel is something done many times in a call; the
    // short chord belongs to the frequent action, not the retired one.
    // `defaults-are-unique` below is what stops a collision like that
    // recurring.
    macAccelerator: "CommandOrControl+\\",
    otherAccelerator: "CommandOrControl+\\",
    label: "shortcuts.togglePanel.label",
    description: "shortcuts.togglePanel.description",
  },
  {
    action: "showBaseApp",
    macAccelerator: "CommandOrControl+Shift+H",
    otherAccelerator: "CommandOrControl+Shift+H",
    label: "shortcuts.showBaseApp.label",
    description: "shortcuts.showBaseApp.description",
  },
  {
    action: "gatherWindows",
    macAccelerator: "Alt+Shift+G",
    otherAccelerator: "Control+Shift+G",
    label: "shortcuts.gatherWindows.label",
    description: "shortcuts.gatherWindows.description",
  },
  {
    action: "askAboutTheCall",
    macAccelerator: "CommandOrControl+Shift+A",
    otherAccelerator: "CommandOrControl+Shift+A",
    label: "shortcuts.askAboutTheCall.label",
    description: "shortcuts.askAboutTheCall.description",
  },
];

/**
 * macOS move-action defaults the app used to ship. `settings.json` persists
 * every accelerator, not only the ones a person rebound, so changing a default
 * alone never reaches an existing install: a stored value equal to a retired
 * default is read as "never rebound" and replaced with the current default.
 */
export const RETIRED_DEFAULT_SHORTCUTS: Readonly<Partial<Record<ShortcutAction, string>>> = {
  moveWidgetUp: "Alt+Up",
  moveWidgetDown: "Alt+Down",
  moveWidgetLeft: "Alt+Left",
  moveWidgetRight: "Alt+Right",
};
