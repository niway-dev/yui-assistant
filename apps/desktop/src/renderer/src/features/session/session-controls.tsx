import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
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
 * describe.
 *
 * It does *not* drive capture. These controls live in the base app, which the
 * window router hides for the length of a session (spec "Window lifecycle"),
 * so the engine would be owned by a window that is not even on screen. The
 * session window owns capture instead — `features/session-surface/
 * use-session-capture.ts`, which starts it the moment a session becomes
 * current, whichever window started it.
 */
export function SessionControls() {
  const t = useTranslations();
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
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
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
