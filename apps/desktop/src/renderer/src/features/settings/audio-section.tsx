import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  AUDIO_MODES,
  PERMISSION_KINDS,
  isAudioMode,
  type CaptureDisplayOption,
  type PermissionStatus,
} from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";
import { PERMISSION_STATUS_LABEL_KEY } from "@renderer/features/onboarding/permission-status-label";
import { Card } from "@renderer/ui/card";
import { Select } from "@renderer/ui/select";
import styles from "./settings.module.css";

/** Message keys, mapped explicitly so a new value fails to compile until translated. */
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

export interface AudioSectionProps {
  /** The OS permission status the page read on mount; `null` while it is still being read. */
  permissionStatus: PermissionStatus | null;
}

/** Settings › Audio and screen: what is captured, from which display, and what macOS allows. */
export function AudioSection({ permissionStatus }: AudioSectionProps) {
  const t = useTranslations();
  const { settings, setAudioMode, setCaptureDisplayId } = useSettings();
  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  useEffect(() => {
    void window.api.capture.listDisplays().then(setDisplays);
  }, []);

  return (
    <>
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
          set; see the Phase 4 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status) for the explicit note. */}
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
      </Card>
    </>
  );
}
