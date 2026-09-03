import type { MessageKey } from "@invisible-assistant/i18n";

/**
 * Global (system-wide) keyboard shortcuts — `docs/execution-plan.md` Phase 3,
 * `09-reimplementation-reference.md` §8. Shape adapted from Kaipu's
 * `SHORTCUT_ACTIONS` / `ShortcutSettings` / `ShortcutDefinition` /
 * `SHORTCUT_DEFINITIONS` (`kaipu-record-monorepo`'s
 * `src/shared/types/ipc.ts`), reused per `docs/adr/0005-kaipu-reuse-approval.md`.
 *
 * Six actions, not the spec's full seven: per
 * `docs/adr/0009-emergency-erase-dropped-for-now.md`, emergency erase is
 * dropped entirely (not bindable, not in `SHORTCUT_ACTIONS`, not in the
 * editor). The three session/answer-thread actions (Ask/capture screen,
 * previous/next answer, scroll thread) are absent too — those features don't
 * exist yet (Phases 6-8); see `docs/progress.md`'s Phase 3 entry.
 */
export const SHORTCUT_ACTIONS = [
  "moveOverlayUp",
  "moveOverlayDown",
  "moveOverlayLeft",
  "moveOverlayRight",
  "toggleVisibility",
  "toggleClickThrough",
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
];
