import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import styles from "./free-sessions.module.css";
import { useFreeSessions } from "./use-free-sessions";

/** Once per app launch: after closing it, it stays closed until the app restarts. */
let dismissedThisLaunch = false;

/** Test-only: forgets the dismissal so each test starts as a fresh launch. */
export function resetFreeSessionsNoticeForTests(): void {
  dismissedThisLaunch = false;
}

/**
 * The soft-exhaustion notice: after the 8 free sessions Yui still answers
 * until licenses open. Shown once per launch, never over a live call. A hard
 * exhaustion never shows it; its refusals carry the plans link instead.
 */
export function FreeSessionsNotice() {
  const t = useTranslations();
  const view = useFreeSessions();
  const { currentSession, loading } = useSession();
  const [dismissed, setDismissed] = useState(dismissedThisLaunch);

  if (
    dismissed ||
    loading ||
    currentSession !== null ||
    view === null ||
    !view.canSignIn ||
    view.next !== "soft-exhausted"
  ) {
    return null;
  }

  const close = (): void => {
    dismissedThisLaunch = true;
    setDismissed(true);
  };

  return (
    <div className={styles.overlay} role="presentation">
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="free-sessions-notice-text"
        data-testid="free-sessions-notice"
      >
        <p id="free-sessions-notice-text" className={styles.noticeText}>
          {t("freeSessions.notice")}
        </p>
        <div className={styles.gateActions}>
          <Button type="button" variant="secondary" onClick={close}>
            {t("freeSessions.close")}
          </Button>
        </div>
      </div>
    </div>
  );
}
