import { useCallback, useEffect, useState } from "react";
import { AudioLines, Lock, Users } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import { transcriptionOptionFor, type DiarizationModelState } from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";
import { Button } from "@renderer/ui/button";
import { ModelDownloadPanel } from "@renderer/features/models/llm-download-panel";
import { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { describeCoverage, type CoverageKeys } from "./language-coverage";
import { formatModelSize } from "./model-size";
import styles from "./transcription-engine-section.module.css";
import { SettingsRow, StatusPill, Switch } from "./settings-primitives";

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

/**
 * Speaker separation (ADR-0096): a local preference with its own small
 * download. The two ONNX weights (CAM++ embeddings and Pyannote
 * segmentation, ~29.8 MB combined) are downloaded in-app and verified in
 * main; Stage A live clustering only needs them, so Download stays available
 * even when the optional Stage B offline binary is missing.
 *
 * States, from `diarization.modelStatus()`:
 * - loading (`state === null`): "Checking…" — unknown is not "missing";
 * - installed: green "On this Mac · ready";
 * - downloading (`state.progress`): progress bar and Cancel;
 * - missing: amber "On this Mac · not downloaded", Download / Retry and any
 *   error. The switch writes `speakerDiarizationEnabled` (default `true`)
 *   through Settings and stays independent of whether the weights are on disk.
 */
export function SpeakerSeparationRow() {
  const t = useTranslations();
  const { settings, setSpeakerDiarizationEnabled } = useSettings();
  const [state, setState] = useState<DiarizationModelState | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    setState(await window.api.diarization.modelStatus());
  }, []);

  useEffect(() => {
    let active = true;
    void window.api.diarization.modelStatus().then((next) => {
      if (active) setState(next);
    });
    const unsubscribe = window.api.diarization.onModelProgress((progress) => {
      setState((current) => (current ? { ...current, progress } : current));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const download = (): void => {
    setError(null);
    setPending(true);
    void (async () => {
      try {
        const outcome = await window.api.diarization.downloadModel();
        if (outcome.status === "checksum-failed") setError("checksum-failed");
        else if (outcome.status === "failed") setError(outcome.message);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        setPending(false);
        await refresh();
      }
    })();
  };

  const cancel = (): void => {
    void (async () => {
      await window.api.diarization.cancelModelDownload();
      await refresh();
    })();
  };

  const pill =
    state === null ? (
      <StatusPill>{t("transcriptionEngine.checking")}</StatusPill>
    ) : state.installed ? (
      <StatusPill tone="ok">
        <Lock size={11} aria-hidden="true" />
        {t("transcriptionEngine.ready")}
      </StatusPill>
    ) : state.progress ? (
      <StatusPill>{t("transcriptionEngine.downloading")}</StatusPill>
    ) : (
      <StatusPill tone="warn">{t("transcriptionEngine.notDownloaded")}</StatusPill>
    );

  const progress = state?.progress ?? null;
  const percent = progress
    ? Math.min(100, Math.round((progress.receivedBytes / progress.totalBytes) * 100))
    : 0;

  return (
    <SettingsRow
      data-testid="speaker-separation-section"
      leading={
        <span className={styles.tile} aria-hidden="true">
          <Users size={15} />
        </span>
      }
      title={t("speakers.settingsTitle")}
      description={
        <>
          <div>{t("speakers.settingsDescription")}</div>
          {/* Apache-2.0 and MIT attribution for the voice models (THIRD_PARTY_NOTICES.md). */}
          <div className={styles.meta} data-testid="speaker-separation-credit">
            {t("speakers.settingsCredit")}
          </div>
          {state && !state.installed && (
            <div className={styles.panel}>
              {progress ? (
                <>
                  <div className={styles.meta}>
                    {t("models.downloading", {
                      received: formatModelSize(progress.receivedBytes),
                      total: formatModelSize(progress.totalBytes),
                    })}
                  </div>
                  <div
                    role="progressbar"
                    aria-label={t("speakers.settingsTitle")}
                    aria-valuemin={0}
                    aria-valuemax={progress.totalBytes}
                    aria-valuenow={progress.receivedBytes}
                    style={{
                      height: 6,
                      marginTop: 6,
                      overflow: "hidden",
                      borderRadius: "var(--radius-pill)",
                      background: "var(--ov-quiet)",
                    }}
                  >
                    <div
                      style={{
                        width: `${percent}%`,
                        height: "100%",
                        borderRadius: "var(--radius-pill)",
                        background: "var(--foreground)",
                      }}
                    />
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <Button variant="secondary" onClick={cancel}>
                      {t("models.cancel")}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  {error && (
                    <p role="alert" style={{ margin: 0, color: "var(--status-danger)" }}>
                      {error === "checksum-failed" ? t("models.checksumFailed") : error}
                    </p>
                  )}
                  <div style={{ marginTop: 8 }}>
                    <Button variant="primary" disabled={pending} onClick={download}>
                      {error ? t("models.retry") : t("models.download")}
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      }
      control={
        <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
          {pill}
          <Switch
            checked={settings.speakerDiarizationEnabled}
            onCheckedChange={(checked) => {
              void setSpeakerDiarizationEnabled(checked);
            }}
            label={t("speakers.settingsToggleLabel")}
          />
        </span>
      }
    />
  );
}
