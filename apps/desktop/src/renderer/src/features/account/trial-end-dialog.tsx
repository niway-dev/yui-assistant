import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import styles from "./trial-end-dialog.module.css";
import { useAccount } from "./use-account";

/** Once per app launch: after "Decide later" (or any choice) it stays closed until the app restarts. */
let dismissedThisLaunch = false;

/** Test-only: forgets the dismissal so each test starts as a fresh launch. */
export function resetTrialEndDialogForTests(): void {
  dismissedThisLaunch = false;
}

export interface TrialEndDialogProps {
  /** "Switch to Local": the Settings page where a local model is chosen. */
  onSwitchLocal: () => void;
  /** "Use my own key": the Settings page where provider keys are added. */
  onUseOwnKey: () => void;
}

/**
 * The 30 free questions are used up and no subscription is active
 * (business/local-cloud-byoc-and-free-trial). Three exits, none of them
 * blocking: keep Cloud on askyui.app, switch to a local model, or use an own key.
 *
 * Never shown while a call is live: the call keeps running on Cloud until the
 * person ends it, and this modal waits for that. Transcription never depends on
 * this choice, so none of the exits touches it.
 */
export function TrialEndDialog({ onSwitchLocal, onUseOwnKey }: TrialEndDialogProps) {
  const t = useTranslations();
  const snapshot = useAccount();
  const { currentSession, loading } = useSession();
  const [dismissed, setDismissed] = useState(dismissedThisLaunch);

  const trialUsed =
    snapshot?.state.status === "signed-in" &&
    snapshot.state.entitlements.cloud.status === "trial-used";
  if (!trialUsed || dismissed || loading || currentSession !== null) return null;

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
        aria-labelledby="trial-end-title"
      >
        <h3 id="trial-end-title" className={styles.title}>
          {t("account.trialEnd.title")}
        </h3>
        <p className={styles.body}>{t("account.trialEnd.body")}</p>
        <div className={styles.options}>
          <button
            type="button"
            className={styles.option}
            onClick={() => {
              void window.api.account.openWeb("upgrade-cloud");
              close();
            }}
          >
            <span className={styles.optionTitle}>{t("account.trialEnd.keepCloudTitle")}</span>
            <span className={styles.optionBody}>{t("account.trialEnd.keepCloudBody")}</span>
            <span className={styles.optionAction}>{t("account.trialEnd.keepCloudAction")}</span>
          </button>
          <button
            type="button"
            className={styles.option}
            onClick={() => {
              close();
              onSwitchLocal();
            }}
          >
            <span className={styles.optionTitle}>{t("account.trialEnd.localTitle")}</span>
            <span className={styles.optionBody}>{t("account.trialEnd.localBody")}</span>
            <span className={styles.optionAction}>{t("account.trialEnd.localAction")}</span>
          </button>
          <button
            type="button"
            className={styles.option}
            onClick={() => {
              close();
              onUseOwnKey();
            }}
          >
            <span className={styles.optionTitle}>{t("account.trialEnd.keyTitle")}</span>
            <span className={styles.optionBody}>{t("account.trialEnd.keyBody")}</span>
            <span className={styles.optionAction}>{t("account.trialEnd.keyAction")}</span>
          </button>
        </div>
        <div className={styles.footer}>
          <span className={styles.footnote}>{t("account.trialEnd.footnote")}</span>
          <Button variant="ghost" onClick={close}>
            {t("account.trialEnd.later")}
          </Button>
        </div>
      </div>
    </div>
  );
}
