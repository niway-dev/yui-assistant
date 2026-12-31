import { useTranslations } from "@invisible-assistant/i18n";
import { SettingsCard } from "@renderer/features/settings/settings-primitives";
import styles from "./free-sessions.module.css";
import { useFreeSessions } from "./use-free-sessions";

/** Settings › Account: local and account free-session counts and what counts. */
export function FreeSessionsSettings() {
  const t = useTranslations();
  const view = useFreeSessions();
  if (view === null || !view.canSignIn) return null;

  return (
    <SettingsCard>
      <div className={styles.settings} data-testid="account-free-sessions">
        <p className={styles.settingsTitle}>{t("freeSessions.settingsTitle")}</p>
        <p className={styles.settingsRow} data-testid="free-sessions-local-count">
          {t("freeSessions.settingsLocalCount", {
            used: view.local.used,
            included: view.local.included,
          })}
        </p>
        {view.account !== null && (
          <p className={styles.settingsRow} data-testid="free-sessions-account-count">
            {t("freeSessions.settingsAccountCount", {
              used: view.account.used,
              included: view.account.included,
            })}
          </p>
        )}
        <p className={styles.settingsNote}>{t("freeSessions.whatCounts")}</p>
      </div>
    </SettingsCard>
  );
}
