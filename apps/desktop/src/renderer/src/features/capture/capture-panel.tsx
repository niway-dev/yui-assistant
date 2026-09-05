import { useTranslations } from "@invisible-assistant/i18n";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { Meter } from "./meter";
import { useCapture } from "./use-capture";
import styles from "./capture-panel.module.css";

/**
 * The "prove it's live" surface (`docs/execution-plan.md` Phase 4): a manual
 * Start/Stop for watching the meters without a session, kept deliberately as
 * a testing surface rather than a preview of the session UI.
 *
 * Since Phase 11 the session owns capture (spec §7/§8), so while one is
 * active these controls are `inert` and say so: this card must not be able to
 * stop the session's capture or start a second run against it. The meters
 * keep reporting the session's own capture, honestly, throughout.
 *
 * Renders directly from `useCapture()`'s published state; the acquisition
 * pipeline, level metering and `captureState` computation all live outside
 * this component (`use-capture.ts` and the pure modules it calls) — this
 * component only ever reads throttled state, never touches a `MediaStream`
 * or `AnalyserNode` itself.
 */
export function CapturePanel() {
  const t = useTranslations();
  const { captureState, micLevel, systemLevel, isRunning, isStarting, errors, start, stop } =
    useCapture();
  const { currentSession } = useSession();
  const sessionActive = currentSession !== null;

  return (
    <Card title={t("capture.title")} description={t("capture.description")}>
      <div className={styles.meters}>
        <Meter label="MIC" state={captureState.mic} level={micLevel} />
        <Meter label="SYS" state={captureState.system} level={systemLevel} />
      </div>

      {errors.mic && <p className={styles.error}>{t("capture.micError", { error: errors.mic })}</p>}
      {errors.system && (
        <p className={styles.error}>{t("capture.systemError", { error: errors.system })}</p>
      )}

      <div className={styles.controls} inert={sessionActive || undefined}>
        {sessionActive ? (
          <p className={styles.hint}>{t("capture.managedBySession")}</p>
        ) : isRunning ? (
          <Button type="button" variant="secondary" onClick={stop}>
            {t("capture.stop")}
          </Button>
        ) : (
          <Button
            type="button"
            variant="primary"
            disabled={isStarting}
            onClick={() => void start()}
          >
            {isStarting ? t("capture.starting") : t("capture.start")}
          </Button>
        )}
      </div>
    </Card>
  );
}
