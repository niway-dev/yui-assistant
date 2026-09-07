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
 *   mirroring `moveOverlay*`'s "one action per direction" shape below (a
 *   global shortcut binds one accelerator to one callback; there is no
 *   single "scroll" primitive).
 *
 * Task 13 (spec "Shortcuts") adds the two-surface session flow's remaining
 * pair: `togglePanel` — shows or hides the panel under the session window's
 * widget, a no-op with no session active, since the panel only exists inside
 * the session window — and `showBaseApp` — brings the base app forward
 * during a session without ending it, the keyboard equivalent of the
 * widget's profile chevron.
 */
export const SHORTCUT_ACTIONS = [
  "moveOverlayUp",
  "moveOverlayDown",
  "moveOverlayLeft",
  "moveOverlayRight",
  "toggleVisibility",
  "toggleClickThrough",
  "captureScreenshot",
  "previousAnswer",
  "nextAnswer",
  "scrollThreadUp",
  "scrollThreadDown",
  "togglePanel",
  "showBaseApp",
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
 * no single "arrow key" primitive. Toggle visibility and toggle
 * click-through use `CommandOrControl+…`: Electron's own cross-platform
 * accelerator token resolves to Cmd on macOS and Ctrl on Windows/Linux from a
 * single string, so both platform columns are identical for those two
 * actions — unlike the move actions, which use a literally different
 * modifier per platform (`Alt` vs `Control`).
 *
 * Phase 7's five additions all use `CommandOrControl+…` too, for the same
 * reason — `09` §8's own table gives one accelerator per action, not a
 * per-platform pair, for all five. Electron's key-code names (confirmed
 * directly against `v44.1.1`'s own `docs/tutorial/keyboard-shortcuts.md`,
 * never assumed): `Return` is the canonical Enter key name (`Enter` is a
 * documented alias); `[` and `]` are literal, valid key codes; `Up`/`Down`
 * are the same arrow-key tokens `moveOverlayUp`/`moveOverlayDown` already
 * use above.
 */
export const SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  {
    action: "moveOverlayUp",
    macAccelerator: "Alt+Up",
    otherAccelerator: "Control+Up",
    label: "shortcuts.moveOverlayUp.label",
    description: "shortcuts.moveOverlayUp.description",
  },
  {
    action: "moveOverlayDown",
    macAccelerator: "Alt+Down",
    otherAccelerator: "Control+Down",
    label: "shortcuts.moveOverlayDown.label",
    description: "shortcuts.moveOverlayDown.description",
  },
  {
    action: "moveOverlayLeft",
    macAccelerator: "Alt+Left",
    otherAccelerator: "Control+Left",
    label: "shortcuts.moveOverlayLeft.label",
    description: "shortcuts.moveOverlayLeft.description",
  },
  {
    action: "moveOverlayRight",
    macAccelerator: "Alt+Right",
    otherAccelerator: "Control+Right",
    label: "shortcuts.moveOverlayRight.label",
    description: "shortcuts.moveOverlayRight.description",
  },
  {
    action: "toggleVisibility",
    macAccelerator: "CommandOrControl+\\",
    otherAccelerator: "CommandOrControl+\\",
    label: "shortcuts.toggleVisibility.label",
    description: "shortcuts.toggleVisibility.description",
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
    // NOT the spec's own `CommandOrControl+\`: `toggleVisibility` has held
    // that accelerator since Phase 3, and two actions cannot share one —
    // `globalShortcut.register` gives it to whichever registers first and
    // fails the other, which left this action silently dead on defaults.
    // Shift keeps the mnemonic (the panel is the visibility toggle's
    // neighbour) and matches how `scrollThread*` already vary an existing
    // binding. `defaults-are-unique` below is what stops this recurring.
    macAccelerator: "CommandOrControl+Shift+\\",
    otherAccelerator: "CommandOrControl+Shift+\\",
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
];
