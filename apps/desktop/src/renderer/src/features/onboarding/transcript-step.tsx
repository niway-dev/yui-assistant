import { Lock } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import { TRANSCRIPTION_OPTIONS } from "@shared/types";
import { ModelDownloadPanel } from "@renderer/features/models/llm-download-panel";
import type { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { formatModelSize } from "@renderer/features/settings/model-size";
import styles from "./setup-wizard.module.css";

/**
 * The one transcription choice (ADR-0025: one engine, Parakeet). Picked from
 * the catalog rather than hardcoded, so the model name and size the step shows
 * are the same facts Settings shows.
 */
export const LOCAL_TRANSCRIPTION = TRANSCRIPTION_OPTIONS[0]!;

type TranscriptionEngines = ReturnType<typeof useTranscriptionEngines>;

/**
 * One card, no choice to make: transcription happens on this Mac, with
 * Parakeet. The checkpoint is downloaded in-app (ADR-0024) with the same
 * `ModelDownloadPanel` Settings uses, so progress, cancel, disk space and the
 * "engine missing" case read identically in both places. The download runs in
 * main and keeps going when the person moves on or closes the wizard.
 */
export function TranscriptStep({ engines }: { engines: TranscriptionEngines }) {
  const t = useTranslations();
  const model = engines.modelFor(LOCAL_TRANSCRIPTION.mode);

  return (
    <div className={styles.cardStatic} data-testid="setup-transcript-row">
      <div className={styles.transcriptHead}>
        <span className={styles.itemTitle}>{t("transcriptionEngine.parakeet")}</span>
        <span className={styles.itemNote}>
          {`${LOCAL_TRANSCRIPTION.label} · ${formatModelSize(LOCAL_TRANSCRIPTION.bytes)}`}
        </span>
      </div>
      {model === null ? (
        <p className={styles.status} data-status="checking">
          {t("onboarding.transcriptChecking")}
        </p>
      ) : model.onDisk && model.engineReady ? (
        <p className={styles.status} data-status="granted">
          {t("onboarding.transcriptOnDisk")}
        </p>
      ) : (
        <>
          {!model.onDisk && !model.progress && (
            <p className={styles.status} data-status="not-determined">
              {t("onboarding.transcriptNotDownloaded")}
            </p>
          )}
          <ModelDownloadPanel
            model={model}
            pending={engines.pending}
            error={engines.error}
            onDownload={() => engines.download(model.id)}
            onCancel={() => engines.cancel(model.id)}
            showSize={false}
          />
          {!model.onDisk && <p className={styles.note}>{t("onboarding.transcriptBackground")}</p>}
        </>
      )}
    </div>
  );
}

/** The badge next to the step's title. */
export function TranscriptBadge() {
  const t = useTranslations();
  return (
    <span className={styles.badge}>
      <Lock size={12} aria-hidden="true" />
      {t("onboarding.transcriptBadge")}
    </span>
  );
}
