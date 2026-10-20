import { useTranslations } from "@invisible-assistant/i18n";
import { Button } from "@renderer/ui/button";
import { useUpdateStatus } from "./use-update-status";
import styles from "./updates.module.css";

/**
 * Home's notice that a downloaded build is waiting (ADR-0061). Home only shows
 * between sessions, so Restart is safe here; main still refuses it during one.
 * Ignoring it is fine too: the build installs when Yui quits.
 */
export function UpdateReadyBanner() {
  const t = useTranslations();
  const status = useUpdateStatus();
  if (status.state !== "ready") return null;
  return (
    <div className={styles.banner} role="status">
      <span>{t("updates.readyBanner", { version: status.version })}</span>
      <Button variant="secondary" onClick={() => void window.api.updates.install()}>
        {t("updates.restart")}
      </Button>
    </div>
  );
}
