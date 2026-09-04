import { useTranslations } from "@invisible-assistant/i18n";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { Meter } from "./meter";
import { useCapture } from "./use-capture";
import styles from "./capture-panel.module.css";

/**
 * The "prove it's live" surface for this phase (`docs/execution-plan.md`
 * Phase 4 / `docs/progress.md`'s own scoping note): there is no session
 * concept yet (Phases 6-9), so this is a manual Start/Stop rather than
 * something a real session lifecycle drives — a deliberate, minimal home in
 * the existing Overlay tab, not a preview of the eventual session UI.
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

      <div className={styles.controls}>
        {isRunning ? (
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
