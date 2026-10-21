import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  TRANSCRIPTION_MODES,
  isImplementedTranscriptionMode,
  isTranscriptionMode,
  type TranscriptionMode,
} from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";
import { Card } from "@renderer/ui/card";
import { Select } from "@renderer/ui/select";
import { TranscriptionEngineSection } from "./transcription-engine-section";
import styles from "./settings.module.css";

const TRANSCRIPTION_MODE_LABEL = {
  "local-parakeet": "settings.transcriptionModeLocalParakeet",
  "gemini-live": "settings.transcriptionModeGeminiLive",
} as const satisfies Record<TranscriptionMode, MessageKey>;

/** Settings › Transcription: the transcription mode and the local engine it runs on. */
export function TranscriptionSection() {
  const t = useTranslations();
  const { settings, setTranscriptionMode } = useSettings();

  return (
    <>
      {/* docs/execution-plan.md Phase 8; D14: transcription is one of two
        independent axes (reasoning is the other, in Answers).
        `gemini-live` runs nothing, so it is listed but disabled, as on
        Home (owner decision 2026-10-13); a stored value is refused when
        a session starts and reads `down` if one ever runs. */}
      <Card
        title={t("settings.transcriptionSectionTitle")}
        description={t("settings.transcriptionSectionHint")}
      >
        <div className={styles.row}>
          <div>
            <div className={styles.label}>{t("settings.transcriptionMode")}</div>
            <p className={styles.hint}>{t("settings.transcriptionModeHint")}</p>
          </div>
          <Select
            value={settings.transcriptionMode}
            aria-label={t("settings.transcriptionMode")}
            onChange={(event) => {
              const next = event.target.value;
              if (isTranscriptionMode(next)) void setTranscriptionMode(next);
            }}
          >
            {TRANSCRIPTION_MODES.map((mode) => (
              <option key={mode} value={mode} disabled={!isImplementedTranscriptionMode(mode)}>
                {t(TRANSCRIPTION_MODE_LABEL[mode])}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      <TranscriptionEngineSection />
    </>
  );
}
