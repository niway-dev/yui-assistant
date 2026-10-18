/**
 * The main window's two layouts: the normal app ("app", stored bounds and the
 * Home minimum size) and the setup wizard ("setup", a fixed, centred size).
 */
export const MAIN_WINDOW_MODES = ["setup", "app"] as const;
export type MainWindowMode = (typeof MAIN_WINDOW_MODES)[number];

export function isMainWindowMode(value: unknown): value is MainWindowMode {
  return typeof value === "string" && (MAIN_WINDOW_MODES as readonly string[]).includes(value);
}
