import type { MessageKey } from "@invisible-assistant/i18n";

/**
 * Global (system-wide) keyboard shortcuts. The set is deliberately tiny — the
 * owner uses three, so the rest were removed "until there is a need"
 * (`docs/adr/0049-three-global-shortcuts.md`):
 *
 * - `togglePanel` — `CommandOrControl+\`: hide/show the overlay (the panel
 *   under the session's widget); a no-op with no session active.
 * - `askAboutTheCall` — `CommandOrControl+Return`: "Assist me", a
 *   question-less Ask with the call as context (`AskRequest.question` is
 *   `null`; `docs/specs/2026-09-07-ask-about-the-call-design.md`).
 * - `captureScreenshot` — `CommandOrControl+Shift+Return`: "Assist me" with a
 *   screenshot attached. With no session active it only captures a
 *   screenshot (see `src/main/index.ts`'s `shortcutHandlers`).
 *
 * Emergency erase stays dropped per
 * `docs/adr/0009-emergency-erase-dropped-for-now.md`.
 */
export const SHORTCUT_ACTIONS = ["togglePanel", "askAboutTheCall", "captureScreenshot"] as const;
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
 * `MessageKey` is a type-only import, so this file carries no i18n *runtime*
 * dependency.
 *
 * Both platform defaults are plain data on purpose: this file must never
 * read `process.platform` (the renderer may not have `process`). Resolving
 * *which* accelerator applies is `src/main/shortcuts/default-shortcuts.ts`'s
 * job. Electron's `CommandOrControl` token resolves to Cmd on macOS and Ctrl
 * elsewhere, and `Return` is the canonical Enter key name.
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

export const SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  {
    action: "togglePanel",
    macAccelerator: "CommandOrControl+\\",
    otherAccelerator: "CommandOrControl+\\",
    label: "shortcuts.togglePanel.label",
    description: "shortcuts.togglePanel.description",
  },
  {
    action: "askAboutTheCall",
    macAccelerator: "CommandOrControl+Return",
    otherAccelerator: "CommandOrControl+Return",
    label: "shortcuts.askAboutTheCall.label",
    description: "shortcuts.askAboutTheCall.description",
  },
  {
    action: "captureScreenshot",
    macAccelerator: "CommandOrControl+Shift+Return",
    otherAccelerator: "CommandOrControl+Shift+Return",
    label: "shortcuts.captureScreenshot.label",
    description: "shortcuts.captureScreenshot.description",
  },
];

/**
 * Defaults the app used to ship for the actions that still exist.
 * `settings.json` persists every accelerator, not only the ones a person
 * rebound, so changing a default alone never reaches an existing install: a
 * stored value equal to a retired default is read as "never rebound" and
 * replaced with the current default. (Actions that were removed need no
 * entry: the sanitizer only reads the actions in `SHORTCUT_ACTIONS`.)
 */
export const RETIRED_DEFAULT_SHORTCUTS: Readonly<Partial<Record<ShortcutAction, string>>> = {
  askAboutTheCall: "CommandOrControl+Shift+A",
  captureScreenshot: "CommandOrControl+Return",
};
