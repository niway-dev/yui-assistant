import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  TRANSCRIPTION_MODES,
  isImplementedTranscriptionMode,
  isTranscriptionMode,
  type TranscriptionMode,
} from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";
import { Select } from "@renderer/ui/select";
import { SpeakerSeparationRow, TranscriptionEngineRow } from "./transcription-engine-section";
import { SettingsCard, SettingsFootnote, SettingsRow } from "./settings-primitives";
import styles from "./transcription-section.module.css";

const TRANSCRIPTION_MODE_LABEL = {
  "local-parakeet": "settings.transcriptionModeLocalParakeet",
  "gemini-live": "settings.transcriptionModeGeminiLive",
} as const satisfies Record<TranscriptionMode, MessageKey>;

/**
 * Settings › Transcription: the one local engine and its state.
 *
 * docs/execution-plan.md Phase 8; D14: transcription is one of two
 * independent axes (reasoning is the other, in Answers). The design drops the
 * mode choice ("there is nothing to choose"), and for a normal install that
 * holds: `local-parakeet` is the only mode that runs.
 *
 * The one exception is a stored `gemini-live`. Settings validation accepts
 * every `TRANSCRIPTION_MODES` value, and a stored `gemini-live` is refused
 * when a session starts (it reads `down` if one ever runs), so without a
 * control that person could not leave it. The mode row therefore appears
 * only while the stored mode is one that does not run, with the same select
 * as before (`gemini-live` still listed, disabled). Once `local-parakeet` is
 * stored the row disappears and the page matches the design.
 */
export function TranscriptionSection() {
  const t = useTranslations();
  const { settings, setTranscriptionMode } = useSettings();
  const needsWayOut = !isImplementedTranscriptionMode(settings.transcriptionMode);

  return (
    <>
      <SettingsCard data-testid="settings-transcription-card">
        {needsWayOut && (
          <SettingsRow
            data-testid="settings-transcription-mode"
            title={t("settings.transcriptionMode")}
            description={t("settings.transcriptionModeNotBuilt")}
            control={
              <Select
                className={styles.select}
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
            }
          />
        )}
        {/* No "Spoken language" row, though the design has one: there is no
          such setting. Parakeet detects the language itself and exposes no
          language argument (`detectsLanguage`), so there is nothing to store. */}
        <TranscriptionEngineRow />
        <SpeakerSeparationRow />
      </SettingsCard>
      <SettingsFootnote>{t("settings.transcriptionFootnote")}</SettingsFootnote>
    </>
  );
}
