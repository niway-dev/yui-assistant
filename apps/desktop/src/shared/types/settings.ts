import type { Locale } from "@invisible-assistant/i18n";
import type { ShortcutSettings } from "./shortcuts";

/** Theme preference. "system" follows the OS; the renderer resolves it to light/dark. */
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

/** Everything the app persists between launches. Kept deliberately small. */
export interface AppSettings {
  locale: Locale;
  theme: ThemePreference;
  /**
   * User-rebindable global shortcuts. Changed only through the dedicated
   * `shortcuts:*` IPC surface (`src/main/ipc/shortcuts.ipc.ts`) — never
   * through the generic `settings:update`, which would persist a rebinding
   * without re-registering it with `globalShortcut`. See
   * `src/main/shortcuts/global-shortcuts.ts`.
   */
  shortcuts: ShortcutSettings;
}
