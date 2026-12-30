import { useEffect } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { SignInPanel } from "@renderer/features/account/sign-in-panel";
import { useAccount } from "@renderer/features/account/use-account";
import { Button } from "@renderer/ui/button";
import { closeFreeSessionsGate, useFreeSessionsGate } from "./gate-store";
import { FreeSessionsRefusal } from "./free-sessions-refusal";
import styles from "./free-sessions.module.css";

/**
 * The free-sessions gate, drawn over the window whose action was refused. It
 * reuses `SignInPanel` for the browser wait, paste-a-code path and failures,
 * and closes itself when the account becomes signed in. It never resends the
 * refused question.
 */
export function FreeSessionsGate() {
  const t = useTranslations();
  const code = useFreeSessionsGate();
  const account = useAccount();
  const signedIn = account?.state.status === "signed-in";

  useEffect(() => {
    if (code !== null && signedIn) closeFreeSessionsGate();
  }, [code, signedIn]);

  if (code === null || signedIn) return null;

  if (code === "sign-in-required") {
    if (!account) return null;
    return (
      <div className={styles.overlay} role="presentation">
        <div
          className={styles.dialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby="free-sessions-gate-title"
          data-testid="free-sessions-gate"
        >
          <h3 id="free-sessions-gate-title" className={styles.title}>
            {t("freeSessions.cardTitle")}
          </h3>
          <p className={styles.body}>{t("freeSessions.gateBody")}</p>
          <SignInPanel snapshot={account} hideIntro actionLabel={t("freeSessions.signInAction")} />
          <div className={styles.gateActions}>
            <Button type="button" variant="ghost" onClick={closeFreeSessionsGate}>
              {t("freeSessions.notNow")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.overlay} role="presentation">
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("freeSessions.trialExhausted")}
        data-testid="free-sessions-gate"
      >
        <FreeSessionsRefusal code={code} />
        <div className={styles.gateActions}>
          <Button type="button" variant="ghost" onClick={closeFreeSessionsGate}>
            {t("freeSessions.notNow")}
          </Button>
        </div>
      </div>
    </div>
  );
}
