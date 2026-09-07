import { useTranslations } from "@invisible-assistant/i18n";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import styles from "./session-surface.module.css";
import { useSessionCapture } from "./use-session-capture";

/**
 * What the session window renders (spec "Two windows"). A placeholder body on
 * purpose: this task is about the two windows and the routing between them,
 * so the surface shows only what it can honestly show — whether a session is
 * current, and a Close that really ends it. The widget and its panel replace
 * this body in a later task.
 *
 * The one thing that is already real here is capture: mounting this component
 * is what gives the session window the microphone (`useSessionCapture`).
 */
export function SessionSurface() {
  const t = useTranslations();
  const { currentSession } = useSession();
  const capture = useSessionCapture();

  return (
    <section data-testid="session-surface" className={styles.surface}>
      <p role="status" className={styles.status}>
        {currentSession
          ? t("session.activeLabel", { profileSlug: currentSession.profileSlug })
          : t("transcription.stopped")}
      </p>
      <Button
        type="button"
        variant="secondary"
        disabled={!currentSession}
        onClick={() => void capture.stop()}
      >
        {t("session.closeButton")}
      </Button>
    </section>
  );
}
