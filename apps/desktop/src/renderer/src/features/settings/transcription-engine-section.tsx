import { useTranslations } from "@invisible-assistant/i18n";
import { transcriptionOptionFor, transcriptionOptionsByAvailability } from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";
import { ModelDownloadPanel } from "@renderer/features/models/llm-download-panel";
import { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { Card } from "@renderer/ui/card";
import { describeCoverage, type CoverageKeys } from "./language-coverage";
import { formatModelSize } from "./model-size";
import styles from "./catalog-row.module.css";

/** This section's wording for the phrase `describeCoverage` builds. */
const ENGINE_COVERAGE_KEYS: CoverageKeys = {
  all: "transcriptionEngine.allLanguages",
  list: "transcriptionEngine.languages",
  count: "transcriptionEngine.languageCount",
};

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
 * with the download for its model right under it (ADR-0024: weights are
 * downloaded in-app). When the engine binary itself is missing, the panel
 * says so instead of offering a download that could not help.
 *
 * Never a claim that one engine is better. Both notes are catalog facts:
 * language coverage, and that one is faster *on this machine*, which is a
 * measurement this repository actually holds
 * (`docs/learning/2026-09-22-streaming-stt-spike.md`).
 */
const ENGINE_LABELS = {
  "local-parakeet": "transcriptionEngine.parakeet",
} as const;

export function TranscriptionEngineSection() {
  const t = useTranslations();
  const { settings, setTranscriptionMode } = useSettings();
  const {
    installed: engineInstalled,
    modelFor,
    pending: downloadPending,
    error: downloadError,
    download,
    cancel,
  } = useTranscriptionEngines();

  const selected = transcriptionOptionFor(settings.transcriptionMode, undefined);

  return (
    <div data-testid="transcription-engine-section">
      <Card title={t("transcriptionEngine.title")} description={t("transcriptionEngine.hint")}>
        <p className={styles.nextSession}>
          {t("transcriptionEngine.nextSession", {
            engine: selected
              ? t("transcriptionEngine.localModel", {
                  engine: t(ENGINE_LABELS[selected.mode as keyof typeof ENGINE_LABELS]),
                })
              : settings.transcriptionMode,
          })}
        </p>
        <div role="radiogroup" aria-label={t("transcriptionEngine.title")}>
          {/* Same order as Home's own list: an engine that cannot run here
              still appears, saying so, but never first (ADR-0018). */}
          {transcriptionOptionsByAvailability(engineInstalled).map((option) => {
            // "Local model (Parakeet)" — the checkpoint is a detail, shown in
            // the meta line below rather than in the name of the choice.
            const label = t("transcriptionEngine.localModel", {
              engine: t(ENGINE_LABELS[option.mode as keyof typeof ENGINE_LABELS]),
            });
            // `null` while the list loads: unknown is not "missing", and
            // greying out a working engine for a moment reads as a bug.
            const installed = engineInstalled(option.mode);
            const model = modelFor(option.mode);
            return (
              <div className={styles.row} key={option.value}>
                <div className={styles.content}>
                  <input
                    type="radio"
                    name="transcription-engine"
                    className={styles.select}
                    checked={selected?.value === option.value}
                    disabled={installed === false}
                    onChange={() => void setTranscriptionMode(option.mode)}
                    aria-label={t("transcriptionEngine.select", { engine: label })}
                  />
                  <div>
                    <div className={styles.label}>{label}</div>
                    {/* Catalog facts, in the same order Home states them. */}
                    <p className={styles.meta}>
                      {`${option.label} · ${formatModelSize(option.bytes)} · ${describeCoverage(option, t, ENGINE_COVERAGE_KEYS)}`}
                    </p>
                    {installed === false && (
                      <p className={styles.unverified}>{t("transcriptionEngine.notInstalled")}</p>
                    )}
                    {installed === false && model && (
                      <ModelDownloadPanel
                        model={model}
                        pending={downloadPending}
                        error={downloadError}
                        onDownload={() => download(model.id)}
                        onCancel={() => cancel(model.id)}
                        showSize={false}
                      />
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
