import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { Button } from "@renderer/ui/button";
import { Select } from "@renderer/ui/select";
import styles from "./session-controls.module.css";
import { useSession } from "./use-session";

/**
 * This build's explicit "start/close a session" trigger
 * (`docs/execution-plan.md` Phase 9) — an ordinary UI action, alongside the
 * existing capture controls, exactly the shape the task's own scope notes
 * describe. There is still no real live-capture-driven session lifecycle
 * (no VAD, no audio wiring); starting a session here creates a real,
 * closeable per-session folder (D26) via the same `SessionManager` a future
 * live pipeline would eventually call into instead of this button.
 */
export function SessionControls() {
  const t = useTranslations();
  const { profiles } = useProfiles();
  const { currentSession, loading, lastDigestStatus, start, close, error } = useSession();
  const [profileSlug, setProfileSlug] = useState("");
  const [busy, setBusy] = useState(false);

  const effectiveSlug = profileSlug || profiles[0]?.slug || "";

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
            {t("session.closeButton")}
          </Button>
        </div>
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
