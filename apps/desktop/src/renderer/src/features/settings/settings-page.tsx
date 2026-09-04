import { useEffect, useState } from "react";
import { SUPPORTED_LOCALES, isLocale, useTranslations } from "@invisible-assistant/i18n";
import {
  AUDIO_MODES,
  PERMISSION_KINDS,
  THEME_PREFERENCES,
  isAudioMode,
  isThemePreference,
  type CaptureDisplayOption,
  type PermissionStatus,
} from "@shared/types";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { useClickThrough } from "@renderer/app/click-through-context";
import { useSettings } from "@renderer/app/settings-context";
import { PERMISSION_STATUS_LABEL_KEY } from "@renderer/features/onboarding/permission-status-label";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { Select } from "@renderer/ui/select";
import { ShortcutsSection } from "./shortcuts-section";
import styles from "./settings.module.css";

/** Message keys, mapped explicitly so a new value fails to compile until translated. */
const LOCALE_LABEL = { en: "language.en", es: "language.es" } as const;
const THEME_LABEL = {
  system: "settings.themeSystem",
  light: "settings.themeLight",
  dark: "settings.themeDark",
} as const;
const AUDIO_MODE_LABEL = {
  system: "settings.audioModeSystem",
  microphone: "settings.audioModeMicrophone",
  both: "settings.audioModeBoth",
} as const;
const PERMISSION_LABEL = {
  microphone: "permissions.microphone",
  screen: "permissions.screen",
} as const;

/** `""` stands for "primary display" (`captureDisplayId: null`) — `<select>` values are always strings, so `null` needs a real sentinel rather than being unrepresentable. */
const PRIMARY_DISPLAY_VALUE = "";

export interface SettingsPageProps {
  /** Re-triggers the same first-run flow, from Settings (`docs/execution-plan.md` Phase 4). */
  onReplayOnboarding: () => void;
}

export function SettingsPage({ onReplayOnboarding }: SettingsPageProps) {
  const t = useTranslations();
  const { settings, setLocale, setTheme, setAudioMode, setCaptureDisplayId } = useSettings();
  const { captureVisible, setCaptureVisible } = useCaptureVisibility();
  const { clickThroughEnabled, setClickThroughEnabled } = useClickThrough();
  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  const [permissionStatus, setPermissionStatus] = useState<PermissionStatus | null>(null);

  useEffect(() => {
    void window.api.capture.listDisplays().then(setDisplays);
    void window.api.permissions.check().then(setPermissionStatus);
  }, []);

  return (
    <>
      <Card title={t("settings.title")} description={t("settings.description")}>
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

        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("settings.theme")}</div>
            <p className={styles.hint}>{t("settings.themeHint")}</p>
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
              <option key={theme} value={theme}>
                {t(THEME_LABEL[theme])}
              </option>
            ))}
          </Select>
        </div>

        {/* docs/execution-plan.md Phase 3: manual, direct toggle alongside the
          bindable "toggleClickThrough" shortcut in the Shortcuts section
          below — this checkbox is the mouse-driven path, the shortcut is the
          keyboard-driven (and, while click-through is on, the *only*
          reachable — see the hint) one. */}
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

        {/* docs/adr/0008-debug-capture-visibility-toggle.md: never persisted —
          this always reads false right after launch, whatever a previous
          session left it as (see capture-visibility-context.tsx). */}
        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("settings.debugVisibilityTitle")}</div>
            <p className={styles.hint}>{t("settings.debugVisibilityHint")}</p>
          </div>
          <input
            type="checkbox"
            checked={captureVisible}
            aria-label={t("settings.debugVisibilityTitle")}
            onChange={(event) => void setCaptureVisible(event.target.checked)}
          />
        </div>
      </Card>

      <Card title={t("capture.title")} description={t("settings.audioModeHint")}>
        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("settings.audioMode")}</div>
            <p className={styles.hint}>{t("settings.audioModeHint")}</p>
          </div>
          <Select
            value={settings.audioMode}
            aria-label={t("settings.audioMode")}
            onChange={(event) => {
              const next = event.target.value;
              if (isAudioMode(next)) void setAudioMode(next);
            }}
          >
            {AUDIO_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(AUDIO_MODE_LABEL[mode])}
              </option>
            ))}
          </Select>
        </div>

        {/* 09-reimplementation-reference.md §3: chosen here, never prompted
          for at session start — there is no session-start flow yet (Phases
          6-9), so this is already the only place this preference is ever
          set; see docs/progress.md's Phase 4 entry for the explicit note. */}
        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("settings.captureDisplay")}</div>
            <p className={styles.hint}>{t("settings.captureDisplayHint")}</p>
          </div>
          <Select
            value={settings.captureDisplayId ?? PRIMARY_DISPLAY_VALUE}
            aria-label={t("settings.captureDisplay")}
            onChange={(event) => {
              const next = event.target.value;
              void setCaptureDisplayId(next === PRIMARY_DISPLAY_VALUE ? null : next);
            }}
          >
            <option value={PRIMARY_DISPLAY_VALUE}>{t("settings.captureDisplayPrimary")}</option>
            {displays.map((display) => (
              <option key={display.id} value={display.id}>
                {display.label}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      <Card
        title={t("settings.permissionsSectionTitle")}
        description={t("settings.permissionsSectionHint")}
      >
        {PERMISSION_KINDS.map((kind) => (
          <div className={styles.row} key={kind}>
            <div className={styles.label}>{t(PERMISSION_LABEL[kind])}</div>
            <span className={styles.accelerator}>
              {permissionStatus ? t(PERMISSION_STATUS_LABEL_KEY[permissionStatus[kind]]) : "…"}
            </span>
          </div>
        ))}
        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("settings.redoOnboarding")}</div>
            <p className={styles.hint}>{t("settings.redoOnboardingHint")}</p>
          </div>
          <Button type="button" variant="secondary" onClick={onReplayOnboarding}>
            {t("settings.redoOnboarding")}
          </Button>
        </div>
      </Card>

      <ShortcutsSection />
    </>
  );
}
