import { join } from "node:path";
import { Menu, Tray, nativeImage } from "electron";
import { createAppTranslator } from "@invisible-assistant/i18n/core";
import { SUPPORTED_LOCALES, type Locale } from "@invisible-assistant/i18n";
import type { AppSettings } from "@shared/types";

/** Explicit map, so a new locale fails to compile until its label is added. */
const LOCALE_LABEL_KEY: Record<Locale, "language.en" | "language.es"> = {
  en: "language.en",
  es: "language.es",
};

export interface AppTray {
  /** Rebuild the menu — call it whenever settings change. A no-op while the icon is off the bar. */
  refresh: () => void;
  /**
   * Put the tray icon on the menu bar / notification area, or take it off.
   * Electron's `Tray` has no hide, so "off" destroys it and "on" creates a new
   * one with the current menu. Idempotent.
   */
  setVisible: (visible: boolean) => void;
  destroy: () => void;
}

/**
 * The tray menu is why the main process needs i18n at all: it is native chrome
 * drawn by the OS, so React never sees it. `createAppTranslator` reads the same
 * catalog the renderer uses, without pulling in React.
 *
 * The icon is created visible and is taken off the bar for the whole session
 * (ADR-0079): the menu bar is drawn by the OS, outside every window's content
 * protection, so a tray icon is the one piece of Yui a screen share would
 * always show. The router flips it through the same presence switch as the
 * Dock icon (`appSwitcherPresence` in `src/main/index.ts`).
 */
export function createTray(params: {
  /** "Show" brings the app forward — which window that means is the window router's decision, never the tray's (spec "Window lifecycle"). */
  showApp: () => void;
  getSettings: () => AppSettings;
  onLocaleChange: (locale: Locale) => void;
  onQuit: () => void;
}): AppTray {
  const { showApp, getSettings, onLocaleChange, onQuit } = params;

  // electron-builder unpacks `resources/` next to the built main bundle, so
  // resolve against __dirname rather than the process cwd. On macOS the icon is a
  // template image (black + alpha, `build/tray-source.svg`), so the menu bar tints
  // it for light and dark mode instead of showing a fixed colour.
  const image = nativeImage.createFromPath(join(__dirname, "../../resources/tray.png"));
  if (process.platform === "darwin") image.setTemplateImage(true);
  let tray: Tray | null = null;

  const refresh = (): void => {
    if (tray === null) return;
    const { locale } = getSettings();
    const t = createAppTranslator(locale);

    tray.setToolTip(t("common.appName"));
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: t("tray.show"), click: showApp },
        { type: "separator" },
        {
          label: t("language.label"),
          submenu: SUPPORTED_LOCALES.map((candidate) => ({
            label: t(LOCALE_LABEL_KEY[candidate]),
            type: "radio" as const,
            checked: candidate === locale,
            click: () => onLocaleChange(candidate),
          })),
        },
        { type: "separator" },
        { label: t("tray.quit"), click: onQuit },
      ]),
    );
  };

  const destroy = (): void => {
    tray?.destroy();
    tray = null;
  };

  const setVisible = (visible: boolean): void => {
    if (visible === (tray !== null)) return;
    if (!visible) {
      destroy();
      return;
    }
    tray = new Tray(image);
    refresh();
  };

  setVisible(true);

  return { refresh, setVisible, destroy };
}
