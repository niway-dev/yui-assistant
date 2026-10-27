import { AudioLines, Lock } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import { transcriptionOptionFor } from "@shared/types";
import { ModelDownloadPanel } from "@renderer/features/models/llm-download-panel";
import { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { describeCoverage, type CoverageKeys } from "./language-coverage";
import { formatModelSize } from "./model-size";
import styles from "./transcription-engine-section.module.css";
import { SettingsRow, StatusPill } from "./settings-primitives";

/** This section's wording for the phrase `describeCoverage` builds. */
const ENGINE_COVERAGE_KEYS: CoverageKeys = {
  all: "transcriptionEngine.allLanguages",
  list: "transcriptionEngine.languages",
  count: "transcriptionEngine.languageCount",
};

/**
 * The one local transcription engine, as a row of the Transcription card
 * (ADR-0025: Parakeet is the only engine, so there is nothing to choose and
 * no radio). It states real facts only: the checkpoint id, its size and its
 * language coverage come from the shared catalog, and the pill reads the
 * engine's state from the same hook Home uses, so the two never disagree.
 *
 * States, from `useTranscriptionEngines`:
 * - list still loading (`installed === null`): "Checking…" — unknown is not
 *   "missing";
 * - installed: green "On this Mac · ready";
 * - downloading (`model.progress`): "On this Mac · downloading", with the
 *   shared panel's progress and Cancel;
 * - weights missing: "not downloaded", with the panel's Download / Retry and
 *   any download error (ADR-0024: weights are downloaded in-app);
 * - engine binary missing: "Engine missing", and the panel says so rather
 *   than offering a download that could not help.
 *
 * Never a claim that one engine is better; with one engine there is nothing
 * to compare.
 *
 * The row is also the one used to leave the stored `gemini-live` value (see
 * `TranscriptionSection`), so it never disables itself on that account.
 */
export function TranscriptionEngineRow() {
  const t = useTranslations();
  const {
    installed: engineInstalled,
    modelFor,
    pending: downloadPending,
    error: downloadError,
    download,
    cancel,
  } = useTranscriptionEngines();

  // The catalog's only engine, whatever mode is stored.
  const parakeet = transcriptionOptionFor("local-parakeet", undefined);
  if (!parakeet) return null;

  const installed = engineInstalled(parakeet.mode);
  const model = modelFor(parakeet.mode);

  const pill =
    installed === null ? (
      <StatusPill>{t("transcriptionEngine.checking")}</StatusPill>
    ) : installed ? (
      <StatusPill tone="ok">
        <Lock size={11} aria-hidden="true" />
        {t("transcriptionEngine.ready")}
      </StatusPill>
    ) : model?.progress ? (
      <StatusPill>{t("transcriptionEngine.downloading")}</StatusPill>
    ) : model && !model.engineReady ? (
      <StatusPill tone="warn">{t("transcriptionEngine.engineMissing")}</StatusPill>
    ) : (
      <StatusPill tone="warn">{t("transcriptionEngine.notDownloaded")}</StatusPill>
    );

  return (
    <SettingsRow
      data-testid="transcription-engine-section"
      leading={
        <span className={styles.tile} aria-hidden="true">
          <AudioLines size={15} />
        </span>
      }
      title={t("transcriptionEngine.parakeet")}
      description={
        <>
          <div className={styles.meta}>
            {/* Catalog facts, in the same order Home states them. */}
            {`${parakeet.label} · ${formatModelSize(parakeet.bytes)} · ${describeCoverage(parakeet, t, ENGINE_COVERAGE_KEYS)}`}
          </div>
          {/* CC-BY-4.0 attribution for NVIDIA's weights (THIRD_PARTY_NOTICES.md). */}
          <div className={styles.meta} data-testid="parakeet-credit">
            {t("transcriptionEngine.credit")}
          </div>
          {installed === false && model && (
            <div className={styles.panel}>
              <ModelDownloadPanel
                model={model}
                pending={downloadPending}
                error={downloadError}
                onDownload={() => download(model.id)}
                onCancel={() => cancel(model.id)}
                showSize={false}
              />
            </div>
          )}
        </>
      }
      control={pill}
    />
  );
}
