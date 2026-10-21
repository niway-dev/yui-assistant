import { SUPPORTED_LOCALES, isLocale, useTranslations } from "@invisible-assistant/i18n";
import { CURRENT_SETUP_VERSION, THEME_PREFERENCES, isThemePreference } from "@shared/types";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { useClickThrough } from "@renderer/app/click-through-context";
import { useSettings } from "@renderer/app/settings-store";
import { UpdatesSection } from "@renderer/features/updates/updates-section";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { Select } from "@renderer/ui/select";
import styles from "./settings.module.css";

/** Message keys, mapped explicitly so a new value fails to compile until translated. */
const LOCALE_LABEL = { en: "language.en", es: "language.es" } as const;
const THEME_LABEL = {
  system: "settings.themeSystem",
  light: "settings.themeLight",
  dark: "settings.themeDark",
} as const;

export interface GeneralSectionProps {
  /** Re-triggers the same first-run flow, from Settings (`docs/execution-plan.md` Phase 4). */
  onReplayOnboarding: () => void;
}

/** Settings › General: guided setup, language, theme, click-through, screen-share visibility, updates. */
export function GeneralSection({ onReplayOnboarding }: GeneralSectionProps) {
  const t = useTranslations();
  const { settings, setLocale, setTheme } = useSettings();
  const { captureVisible, canHide, setCaptureVisible } = useCaptureVisibility();
  const { clickThroughEnabled, setClickThroughEnabled } = useClickThrough();

  return (
    <>
      <Card title={t("settings.title")} description={t("settings.description")}>
        {/* NIW2-81: the guided setup is reopened from here, prefilled with
          the saved defaults. Its status reads `setupVersion` — never
          `hasCompletedOnboarding`, which a person who only saw the old
          permission screens (or pressed Skip) also has. */}
        <div className={styles.row} data-testid="setup-status-row">
          <div>
            <div className={styles.label}>{t("settings.setupStatus")}</div>
            <p className={styles.hint}>
              {settings.setupVersion >= CURRENT_SETUP_VERSION
                ? t("settings.setupStatusDone")
                : t("settings.setupStatusNotDone")}
            </p>
            <p className={styles.hint}>{t("settings.redoOnboardingHint")}</p>
          </div>
          <Button type="button" variant="secondary" onClick={onReplayOnboarding}>
            {t("settings.redoOnboarding")}
          </Button>
        </div>

        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("language.label")}</div>
            <p className={styles.hint}>{t("settings.languageHint")}</p>
          </div>
          <Select
            value={settings.locale}
            aria-label={t("language.label")}
            onChange={(event) => {
              const next = event.target.value;
              if (isLocale(next)) void setLocale(next);
            }}
          >
            {SUPPORTED_LOCALES.map((locale) => (
              <option key={locale} value={locale}>
                {t(LOCALE_LABEL[locale])}
              </option>
            ))}
          </Select>
        </div>

        {/* The control stays, and says why it does not do what it looks like
          it does. The overlay is dark by design (doc §1): a translucent
          light surface is unreadable over a video call, which is the one
          case this product exists for. Better a stated constraint than a
          missing control users hunt for — so Light is drawn, disabled, with
          the reason next to it. What the preference still changes is the OS
          chrome the main process sets from it (`settings.ipc.ts`). */}
        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("settings.theme")}</div>
            <p className={styles.hint}>{t("settings.themeDarkOnly")}</p>
          </div>
          <Select
            value={settings.theme}
            aria-label={t("settings.theme")}
            onChange={(event) => {
              const next = event.target.value;
              if (isThemePreference(next)) void setTheme(next);
            }}
          >
            {THEME_PREFERENCES.map((theme) => (
              <option key={theme} value={theme} disabled={theme === "light"}>
                {theme === "light"
                  ? `${t(THEME_LABEL[theme])} — ${t("settings.themeLightUnavailable")}`
                  : t(THEME_LABEL[theme])}
              </option>
            ))}
          </Select>
        </div>

        {/* Manual click-through toggle. The keyboard shortcut that used to
          flip it back was removed (docs/adr/0049-three-global-shortcuts.md);
          the hint says the state is not saved and resets on restart. */}
        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("settings.clickThroughTitle")}</div>
            <p className={styles.hint}>{t("settings.clickThroughHint")}</p>
          </div>
          <input
            type="checkbox"
            checked={clickThroughEnabled}
            aria-label={t("settings.clickThroughTitle")}
            onChange={(event) => void setClickThroughEnabled(event.target.checked)}
          />
        </div>

        {/* "Visible in screen share" (docs/adr/0066-visible-in-screen-share-is-a-product-mode.md):
          never persisted — this always reads off right after launch,
          whatever a previous session left it as (see
          capture-visibility-context.tsx). The checkbox shows what main
          applied, so on a system that cannot hide it is on and disabled. */}
        <div className={styles.row} data-testid="settings-share-visibility">
          <div>
            <div className={styles.labelWithBadge}>
              <span className={styles.label}>{t("settings.shareVisibilityTitle")}</span>
              {captureVisible && (
                <span className={styles.onBadge}>{t("settings.shareVisibilityOn")}</span>
              )}
            </div>
            <p className={styles.hint}>
              {canHide
                ? t("settings.shareVisibilityHint")
                : t("settings.shareVisibilityCannotHide")}
            </p>
          </div>
          <input
            type="checkbox"
            checked={captureVisible}
            disabled={!canHide}
            aria-label={t("settings.shareVisibilityTitle")}
            onChange={(event) => void setCaptureVisible(event.target.checked)}
          />
        </div>
      </Card>
      <UpdatesSection />
    </>
  );
}
