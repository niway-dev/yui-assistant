import { useTranslations } from "@invisible-assistant/i18n";
import { useAccount } from "@renderer/features/account/use-account";
import type { FreeSessionsRefusal as RefusalCode } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { openFreeSessionsGate } from "./gate-store";
import styles from "./free-sessions.module.css";

/**
 * The localized refusal for a free-sessions code, plus its next move: sign in
 * gets the gate, a spent hard trial opens the plans page. Chosen by code, never
 * by matching the text main produced.
 */
export function FreeSessionsRefusal({ code }: { code: RefusalCode }) {
  const t = useTranslations();
  // A refused row outlives the sign-in that answers it, so once signed in it
  // only says what happened.
  const signedIn = useAccount()?.state.status === "signed-in";
  if (code === "sign-in-required") {
    return (
      <div className={styles.refusal} data-testid="free-sessions-refusal" data-code={code}>
        <p className={styles.refusalText}>{t("freeSessions.cardTitle")}</p>
        {!signedIn && (
          <>
            <p className={styles.refusalText}>{t("freeSessions.gateBody")}</p>
            <Button type="button" variant="secondary" onClick={() => openFreeSessionsGate(code)}>
              {t("freeSessions.signInAction")}
            </Button>
          </>
        )}
      </div>
    );
  }
  return (
    <div className={styles.refusal} data-testid="free-sessions-refusal" data-code={code}>
      <p className={styles.refusalText}>{t("freeSessions.trialExhausted")}</p>
      <Button
        type="button"
        variant="secondary"
        onClick={() => void window.api.account.openWeb("upgrade-cloud")}
      >
        {t("account.seePlans")}
      </Button>
    </div>
  );
}
