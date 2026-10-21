import { Eye, Ghost } from "lucide-react";
import { SUPPORTED_LOCALES, isLocale, useTranslations } from "@invisible-assistant/i18n";
import { CURRENT_SETUP_VERSION, THEME_PREFERENCES, isThemePreference } from "@shared/types";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { useClickThrough } from "@renderer/app/click-through-context";
import { useSettings } from "@renderer/app/settings-store";
import { UpdatesSection } from "@renderer/features/updates/updates-section";
import { Button } from "@renderer/ui/button";
import { Select } from "@renderer/ui/select";
import styles from "./general-section.module.css";
import { SettingsCard, SettingsRow, StatusPill, Switch } from "./settings-primitives";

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

/** Settings › General: screen-share visibility first, then language, theme, click-through, guided setup and updates. */
export function GeneralSection({ onReplayOnboarding }: GeneralSectionProps) {
  const t = useTranslations();
  const { settings, setLocale, setTheme } = useSettings();
  const { captureVisible, canHide, setCaptureVisible } = useCaptureVisibility();
  const { clickThroughEnabled, setClickThroughEnabled } = useClickThrough();
  const ShareIcon = captureVisible ? Eye : Ghost;

  return (
    <>
      {/* "Visible in screen share" (docs/adr/0066-visible-in-screen-share-is-a-product-mode.md):
        never persisted — this always reads off right after launch,
        whatever a previous session left it as (see
        capture-visibility-context.tsx). The switch shows what main
        applied, so on a system that cannot hide it is on and disabled.
        The two preview tiles are status, not controls: the selected one
        follows the switch. */}
      <div
        className={styles.shareCard}
        data-visible={captureVisible}
        data-testid="settings-share-visibility"
      >
        <div className={styles.shareHeader}>
          <span className={styles.shareTile} aria-hidden="true">
            <ShareIcon size={16} />
          </span>
          <div className={styles.shareText}>
            <div className={styles.shareTitle}>
              {t("settings.shareVisibilityTitle")}
              {captureVisible && (
                <StatusPill tone="accent">{t("settings.shareVisibilityOn")}</StatusPill>
              )}
            </div>
            <p className={styles.shareWhy}>
              {canHide
                ? captureVisible
                  ? t("settings.shareVisibilityWhyOn")
                  : t("settings.shareVisibilityWhyOff")
                : t("settings.shareVisibilityCannotHide")}
            </p>
          </div>
          <Switch
            checked={captureVisible}
            disabled={!canHide}
            label={t("settings.shareVisibilityTitle")}
            onCheckedChange={(next) => void setCaptureVisible(next)}
          />
        </div>
        <div className={styles.previews}>
          <div
            className={`${styles.preview} ${styles.previewHidden}`}
            data-testid="share-preview-hidden"
            data-selected={!captureVisible}
          >
            <div className={styles.previewTitle}>{t("settings.shareHiddenPreviewTitle")}</div>
            <div className={styles.previewDetail}>{t("settings.shareHiddenPreviewDetail")}</div>
          </div>
          <div
            className={`${styles.preview} ${styles.previewVisible}`}
            data-testid="share-preview-visible"
            data-selected={captureVisible}
          >
            <div className={styles.previewTitle}>{t("settings.shareVisiblePreviewTitle")}</div>
            <div className={styles.previewDetail}>{t("settings.shareVisiblePreviewDetail")}</div>
          </div>
        </div>
      </div>

      <SettingsCard>
        <SettingsRow
          title={t("language.label")}
          description={t("settings.languageHint")}
          control={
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
          }
        />

        {/* The control stays, and says why it does not do what it looks like
          it does. The overlay is dark by design (doc §1): a translucent
          light surface is unreadable over a video call, which is the one
          case this product exists for. Better a stated constraint than a
          missing control users hunt for — so Light is drawn, disabled, with
          the reason next to it. What the preference still changes is the OS
          chrome the main process sets from it (`settings.ipc.ts`). */}
        <SettingsRow
          title={t("settings.theme")}
          description={t("settings.themeDarkOnly")}
          control={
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
          }
        />

        {/* Manual click-through toggle. The keyboard shortcut that used to
          flip it back was removed (docs/adr/0049-three-global-shortcuts.md);
          the hint says the state is not saved and resets on restart. */}
        <SettingsRow
          title={t("settings.clickThroughTitle")}
          description={t("settings.clickThroughHint")}
          control={
            <Switch
              checked={clickThroughEnabled}
              label={t("settings.clickThroughTitle")}
              onCheckedChange={(next) => void setClickThroughEnabled(next)}
            />
          }
        />

        {/* NIW2-81: the guided setup is reopened from here, prefilled with
          the saved defaults. Its status reads `setupVersion` — never
          `hasCompletedOnboarding`, which a person who only saw the old
          permission screens (or pressed Skip) also has. */}
        <SettingsRow
          data-testid="setup-status-row"
          title={t("settings.setupStatus")}
          description={
            <>
              <div>
                {settings.setupVersion >= CURRENT_SETUP_VERSION
                  ? t("settings.setupStatusDone")
                  : t("settings.setupStatusNotDone")}
              </div>
              <div>{t("settings.redoOnboardingHint")}</div>
            </>
          }
          control={
            <Button type="button" variant="secondary" onClick={onReplayOnboarding}>
              {t("settings.redoOnboarding")}
            </Button>
          }
        />
      </SettingsCard>
      <UpdatesSection />
    </>
  );
}
