import { useEffect, useState } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import { AUDIO_MODES, type AudioMode } from "@shared/types";
import {
  listAudioInputs,
  onAudioDeviceChange,
  type AudioInput,
} from "@renderer/features/capture/mic-capture";
import { useMicLevel } from "@renderer/features/capture/use-mic-level";
import { Select } from "@renderer/ui/select";
import styles from "./setup-wizard.module.css";

const AUDIO_LABEL: Record<AudioMode, MessageKey> = {
  both: "settings.audioModeBoth",
  microphone: "settings.audioModeMicrophone",
  system: "settings.audioModeSystem",
};
const AUDIO_HINT: Record<AudioMode, MessageKey> = {
  both: "onboarding.audioBothHint",
  microphone: "onboarding.audioMicrophoneHint",
  system: "onboarding.audioSystemHint",
};
/** "Both" first: it is the default and the one most calls need. */
const AUDIO_ORDER: readonly AudioMode[] = [
  "both",
  ...AUDIO_MODES.filter((mode) => mode !== "both"),
];

const METER_BARS = 16;

export { AUDIO_LABEL };

export function AudioStep({
  audioMode,
  microphoneDeviceId,
  onAudioMode,
  onMicrophone,
}: {
  audioMode: AudioMode;
  microphoneDeviceId: string | null;
  onAudioMode: (mode: AudioMode) => void;
  onMicrophone: (deviceId: string | null) => void;
}) {
  const t = useTranslations();
  const [inputs, setInputs] = useState<AudioInput[]>([]);

  useEffect(() => {
    let cancelled = false;
    const refresh = (): void => {
      void listAudioInputs()
        .then((list) => {
          if (!cancelled) setInputs(list);
        })
        .catch(() => {});
    };
    refresh();
    const unsubscribe = onAudioDeviceChange(refresh);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // A saved device that is not plugged in is shown as the system default —
  // the same fallback capture itself makes.
  const listed = inputs.some((input) => input.deviceId === microphoneDeviceId);
  const selected = listed ? microphoneDeviceId : null;
  const wantsMic = audioMode !== "system";
  const { level, status } = useMicLevel(selected, wantsMic);
  const lit = Math.round(level * METER_BARS);

  return (
    <>
      <div className={styles.panel}>
        <div className={styles.audioRow}>
          <span className={styles.channelYou}>{t("onboarding.audioYou")}</span>
          <Select
            className={styles.micSelect}
            aria-label={t("onboarding.audioMicLabel")}
            value={selected ?? ""}
            disabled={!wantsMic}
            onChange={(event) =>
              onMicrophone(event.target.value === "" ? null : event.target.value)
            }
          >
            <option value="">{t("onboarding.audioMicDefault")}</option>
            {inputs.map((input, index) => (
              <option key={input.deviceId} value={input.deviceId}>
                {input.label || `${t("onboarding.audioMicLabel")} ${index + 1}`}
              </option>
            ))}
          </Select>
          <div
            className={styles.meter}
            role="meter"
            aria-label={t("onboarding.audioLevelLabel")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(level * 100)}
            data-testid="setup-mic-meter"
          >
            {Array.from({ length: METER_BARS }, (_, index) => (
              <span key={index} className={styles.bar} data-lit={index < lit} />
            ))}
          </div>
        </div>
        <div className={styles.divider} />
        <div className={styles.audioRow}>
          <span className={styles.channelThem}>{t("onboarding.audioThem")}</span>
          <span className={styles.grow}>{t("onboarding.audioThemBody")}</span>
        </div>
      </div>
      {wantsMic && status === "unavailable" ? (
        <p className={styles.warn} role="alert">
          {t("onboarding.audioMicUnavailable")}
        </p>
      ) : (
        wantsMic && <p className={styles.note}>{t("onboarding.audioMicHint")}</p>
      )}

      <label className={styles.field}>
        <span className={styles.fieldLabel}>{t("onboarding.audioListenLabel")}</span>
        <Select
          aria-label={t("onboarding.audioListenLabel")}
          value={audioMode}
          onChange={(event) => onAudioMode(event.target.value as AudioMode)}
        >
          {AUDIO_ORDER.map((mode) => (
            <option key={mode} value={mode}>
              {t(AUDIO_LABEL[mode])}
            </option>
          ))}
        </Select>
        <span className={styles.note}>{t(AUDIO_HINT[audioMode])}</span>
      </label>
    </>
  );
}
