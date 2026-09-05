import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { useSettings } from "@renderer/app/settings-context";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { useTranscriptionState } from "@renderer/features/transcription/use-transcription-state";
import { Button } from "@renderer/ui/button";
import { Select } from "@renderer/ui/select";
import styles from "./session-controls.module.css";
import { useSession } from "./session-context";

/**
 * This build's explicit "start/close a session" trigger
 * (`docs/execution-plan.md` Phase 9) — an ordinary UI action, alongside the
 * existing capture controls, exactly the shape the task's own scope notes
 * describe. Since Phase 11 it is also what drives capture (spec §7): Start
 * runs the session IPC and then hands the capture engine the session id plus
 * the engine run id main assigned for it, and Close stops capture *before*
 * closing, so no audio is submitted against a run main has already
 * invalidated.
 */
export function SessionControls() {
  const t = useTranslations();
  const { settings } = useSettings();
  const { profiles } = useProfiles();
  const { currentSession, loading, lastDigestStatus, start, close, error } = useSession();
  const engine = useTranscriptionState();
  const [profileSlug, setProfileSlug] = useState("");
  const [busy, setBusy] = useState(false);

  const effectiveSlug = profileSlug || profiles[0]?.slug || "";
  /** Queued plus the one being transcribed — every segment closing would discard (spec §7). */
  const processing = engine.queueDepth + (engine.inFlight ? 1 : 0);

  const handleStart = async (): Promise<void> => {
    if (!effectiveSlug || busy) return;
    setBusy(true);
    try {
      await start(effectiveSlug);
      // Both re-read from main rather than assumed: `start` swallows a failed
      // session start into its own error state, and the engine run id is
      // main's to assign.
      const current = await window.api.session.getCurrent();
      const engineState = await window.api.transcription.getState();
      if (!current) return;

      // A standalone run (the Capture card's own Start) already owns the
      // engine, and `start()` returns early while one is live — it would go on
      // running with `session: null`, dropping every segment while the card
      // reads "Managed by the session". Restart it: a fresh run also means
      // fresh VAD state and sequences for this session.
      const snapshot = captureEngine.getSnapshot();
      if (snapshot.isRunning || snapshot.isStarting) captureEngine.stop();

      await captureEngine.start({
        audioMode: settings.audioMode,
        captureDisplayId: settings.captureDisplayId,
        // Main assigns the run id synchronously, so a null one here means the
        // engine already failed (runtime missing, spawn failure) — spec §7's
        // "Runtime missing" row: the session stays open and capture keeps
        // running with honest meters, it simply submits nothing.
        session: engineState.engineRunId
          ? { sessionId: current.sessionId, engineRunId: engineState.engineRunId }
          : null,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      captureEngine.stop();
      await close();
    } finally {
      setBusy(false);
    }
  };

  if (loading) return null;

  return (
    <section className={styles.controls} data-testid="session-controls">
      {currentSession ? (
        <>
          <div className={styles.row}>
            <span className={styles.status} data-testid="session-active-label">
              {t("session.activeLabel", { profileSlug: currentSession.profileSlug })}
            </span>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void handleClose()}
            >
              {processing > 0
                ? t("session.closePending", { count: processing })
                : t("session.closeButton")}
            </Button>
          </div>
          {/* Spec §7's "what closing loses": closing discards this work, and
              the warning belongs next to the button that does it. */}
          {processing > 0 && <p className={styles.digestStatus}>{t("session.closeWarning")}</p>}
        </>
      ) : (
        <div className={styles.row}>
          <Select
            aria-label={t("session.profileLabel")}
            value={effectiveSlug}
            onChange={(event) => setProfileSlug(event.target.value)}
            disabled={profiles.length === 0}
          >
            {profiles.map((profile) => (
              <option key={profile.slug} value={profile.slug}>
                {profile.name}
              </option>
            ))}
          </Select>
          <Button
            type="button"
            variant="primary"
            disabled={busy || !effectiveSlug}
            onClick={() => void handleStart()}
          >
            {t("session.startButton")}
          </Button>
        </div>
      )}

      {lastDigestStatus && (
        <p className={styles.digestStatus} data-testid="digest-status">
          {lastDigestStatus.state === "started" && t("session.digestStarted")}
          {lastDigestStatus.state === "complete" && t("session.digestComplete")}
          {lastDigestStatus.state === "refused" && t("session.digestRefused")}
          {lastDigestStatus.state === "error" && t("session.digestError")}
          {lastDigestStatus.state === "skipped" && null}
        </p>
      )}

      {error && <p className={styles.error}>{error}</p>}
    </section>
  );
}
