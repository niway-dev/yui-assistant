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
 *    uses for Whisper. **When Download is disabled, the reason is drawn**,
 *    not left to the `title` tooltip: the panel states "Needs 2.3 GB ·
 *    14 GB free" whether or not space is the problem, so a greyed button
 *    beside a satisfied disk line reads as a broken button. Observed doing
 *    exactly that on a machine whose engine was missing and whose disk was
 *    fine.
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
  // `engineMissing` names the command that fixes it, so it is worth reading.
  // The disk reason is deliberately not repeated here: the line below already
  // shows those numbers, and it is marked as the blocker instead.
  const blockedByEngine = !engineReady;
  const disabledReason = blockedByEngine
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
        // A warning when the space is the blocker, plain metadata when it is
        // not — the same sentence has to stop reading as neutral information
        // the moment it is the reason Download does not work.
        <p
          className={insufficientSpace ? styles.warning : styles.meta}
          role={insufficientSpace ? "alert" : undefined}
        >
          {t("models.diskNeeds", {
            needed: formatModelSize(diskCheck.requiredBytes),
            free: formatModelSize(diskCheck.freeBytes),
          })}
        </p>
      )}
      {blockedByEngine && (
        <p className={styles.warning} role="alert">
          {t("models.engineMissing")}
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
