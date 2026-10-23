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
  /** Rebuild the menu — call it whenever settings change. */
  refresh: () => void;
  destroy: () => void;
}

/**
 * The tray menu is why the main process needs i18n at all: it is native chrome
 * drawn by the OS, so React never sees it. `createAppTranslator` reads the same
 * catalog the renderer uses, without pulling in React.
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
  const tray = new Tray(image);

  const refresh = (): void => {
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

  refresh();

  return { refresh, destroy: () => tray.destroy() };
}
