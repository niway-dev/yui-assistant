import { useTranslations } from "@invisible-assistant/i18n";
import { isRunnable, type LlmModelState } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { formatModelSize } from "../settings/model-size";
import styles from "./llm-download-panel.module.css";

export interface LlmDownloadPanelProps {
  model: LlmModelState;
  /** Whether `download()` is currently in flight for this model — distinct from `model.progress`, which is `null` until the first byte lands. */
  pending: boolean;
  /** `"checksum-failed"` (translated here) or the exact message main reported — `null` if the last attempt did not fail. */
  error: string | null;
  onDownload: () => void;
  onCancel: () => void;
  /** `false` when the caller already renders the catalog size itself (Settings' `LanguageModelRow`) — Home has nowhere else to show it, so it defaults to `true`. */
  showSize?: boolean;
}

/**
 * The Home/Settings-shared download affordance for one not-installed
 * language model (roadmap §1). Two states this panel actually draws,
 * neither of which is "select it and hope":
 *
 * 1. Weights missing (`!onDisk`) — size, "Needs X GB · Y GB free"
 *    (`model.diskCheck`), and Download/Cancel/Retry, following the
 *    same on-disk/downloading/failed shape `model-section.tsx` already
 *    uses for Whisper.
 * 2. Weights present but the engine missing (`onDisk && !engineReady`,
 *    ADR-0012 Stage 2 — in-app engine install is out of scope) — just the
 *    one honest sentence; there is nothing to download here.
 *
 * Callers check `isRunnable(model.entry) && !model.ready` before rendering
 * this at all — it returns `null` for anything else as a defensive guard,
 * not a state this component itself decides to draw.
 */
export function LlmDownloadPanel({
  model,
  pending,
  error,
  onDownload,
  onCancel,
  showSize = true,
}: LlmDownloadPanelProps) {
  const t = useTranslations();
  const { entry, onDisk, engineReady, progress, diskCheck } = model;

  if (!isRunnable(entry)) return null;

  if (onDisk && !engineReady) {
    return (
      <div className={styles.panel}>
        <p className={styles.warning} role="alert">
          {t("models.engineMissing")}
        </p>
      </div>
    );
  }

  if (onDisk) return null;

  const insufficientSpace = diskCheck !== null && !diskCheck.fits;
  const disabledReason = !engineReady
    ? t("models.engineMissing")
    : insufficientSpace
      ? t("models.diskNeeds", {
          needed: formatModelSize(diskCheck!.requiredBytes),
          free: formatModelSize(diskCheck!.freeBytes),
        })
      : null;

  return (
    <div className={styles.panel}>
      {showSize && <p className={styles.meta}>{formatModelSize(entry.bytes)}</p>}
      {diskCheck && (
        <p className={styles.meta}>
          {t("models.diskNeeds", {
            needed: formatModelSize(diskCheck.requiredBytes),
            free: formatModelSize(diskCheck.freeBytes),
          })}
        </p>
      )}
      {progress ? (
        <>
          <p className={styles.status}>
            {t("models.downloading", {
              received: formatModelSize(progress.receivedBytes),
              total: formatModelSize(progress.totalBytes),
            })}
          </p>
          <div className={styles.actions}>
            <Button variant="secondary" onClick={onCancel}>
              {t("models.cancel")}
            </Button>
          </div>
        </>
      ) : (
        <>
          {error && (
            <p className={styles.warning} role="alert">
              {error === "checksum-failed" ? t("models.checksumFailed") : error}
            </p>
          )}
          <div className={styles.actions}>
            <Button
              variant="primary"
              disabled={pending || disabledReason !== null}
              title={disabledReason ?? undefined}
              onClick={onDownload}
            >
              {error ? t("models.retry") : t("models.download")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
