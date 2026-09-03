import { SHORTCUT_DEFINITIONS, type ShortcutSettings } from "@shared/types";

/**
 * Resolves `SHORTCUT_DEFINITIONS`' plain per-platform data into the
 * `ShortcutSettings` this repository's `SettingsStore` actually persists and
 * falls back to.
 *
 * Takes `platform` as a parameter rather than reading `process.platform`
 * itself, mirroring `shouldEnableContentProtection`'s `isPackaged` parameter
 * and `platformOverlayActions(platform)` (`src/main/overlay/`) — so this,
 * the one piece of logic that decides "which accelerator is the default,"
 * stays unit-testable without a live Electron process. `bootstrap()`
 * (`src/main/index.ts`) is the one place allowed to read `process.platform`
 * and pass it in.
 */
export function resolveDefaultShortcuts(platform: NodeJS.Platform): ShortcutSettings {
  const isMac = platform === "darwin";
  return Object.fromEntries(
    SHORTCUT_DEFINITIONS.map((definition) => [
      definition.action,
      isMac ? definition.macAccelerator : definition.otherAccelerator,
    ]),
  ) as ShortcutSettings;
}
