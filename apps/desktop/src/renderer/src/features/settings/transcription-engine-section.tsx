import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { TranscriptionEngineOption, TranscriptionMode } from "@shared/types";
import { useSettings } from "@renderer/app/settings-context";
import { Card } from "@renderer/ui/card";
import styles from "./catalog-row.module.css";

/**
 * Which local engine a *new* session starts with (ADR-0017) — the default
 * Home inherits and may override for one session, exactly the relationship
 * `LanguageModelSection` has with Home's Answers control.
 *
 * Unlike the model sections next to it, this one is never disabled during a
 * session: the running session captured its engine at `start()` and cannot be
 * changed underneath, so editing the default mid-call is harmless and the
 * "new sessions" wording already says when it applies.
 *
 * An engine that is not installed is shown and disabled rather than hidden,
 * with the command that installs it — the app cannot fetch a binary itself
 * (ADR-0012 Stage 2), so the honest thing is to name the gap.
 *
 * Never a claim that one engine is better. Both notes are catalog facts:
 * language coverage, and that one is faster *on this machine*, which is a
 * measurement this repository actually holds
 * (`docs/learning/2026-09-22-streaming-stt-spike.md`).
 */
const ENGINE_LABELS: Record<"local-whisper" | "local-parakeet", "whisper" | "parakeet"> = {
  "local-whisper": "whisper",
  "local-parakeet": "parakeet",
};

export function TranscriptionEngineSection() {
  const t = useTranslations();
  const { settings, setTranscriptionMode } = useSettings();
  const [engines, setEngines] = useState<TranscriptionEngineOption[]>([]);

  useEffect(() => {
    void window.api.transcription.engines().then(setEngines);
  }, []);

  const selected: keyof typeof ENGINE_LABELS =
    settings.transcriptionMode === "local-parakeet" ? "local-parakeet" : "local-whisper";

  return (
    <div data-testid="transcription-engine-section">
      <Card title={t("transcriptionEngine.title")} description={t("transcriptionEngine.hint")}>
        <p className={styles.nextSession}>
          {t("transcriptionEngine.nextSession", {
            engine: t(`transcriptionEngine.${ENGINE_LABELS[selected]}`),
          })}
        </p>
        <div role="radiogroup" aria-label={t("transcriptionEngine.title")}>
          {(Object.keys(ENGINE_LABELS) as Array<keyof typeof ENGINE_LABELS>).map((mode) => {
            const label = t(`transcriptionEngine.${ENGINE_LABELS[mode]}`);
            // `undefined` while the list loads: unknown is not "missing", and
            // greying out a working engine for a moment reads as a bug.
            const installed = engines.find((engine) => engine.mode === mode)?.installed;
            return (
              <div className={styles.row} key={mode}>
                <div className={styles.content}>
                  <input
                    type="radio"
                    name="transcription-engine"
                    className={styles.select}
                    checked={selected === mode}
                    disabled={installed === false}
                    onChange={() => void setTranscriptionMode(mode as TranscriptionMode)}
                    aria-label={t("transcriptionEngine.select", { engine: label })}
                  />
                  <div>
                    <div className={styles.label}>{label}</div>
                    <p className={styles.meta}>
                      {t(
                        mode === "local-parakeet"
                          ? "transcriptionEngine.parakeetNote"
                          : "transcriptionEngine.whisperNote",
                      )}
                    </p>
                    {installed === false && (
                      <p className={styles.unverified}>{t("transcriptionEngine.notInstalled")}</p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
