import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { SignInPanel } from "@renderer/features/account/sign-in-panel";
import { useAccount } from "@renderer/features/account/use-account";
import { Button } from "@renderer/ui/button";
import styles from "./free-sessions.module.css";
import { useFreeSessions } from "./use-free-sessions";

/** Once per app launch: once the home card is closed it stays closed until restart. */
let cardDismissedThisLaunch = false;

/** Test-only: forgets the home card's dismissal so each test starts as a fresh launch. */
export function resetHomeFreeSessionsCardForTests(): void {
  cardDismissedThisLaunch = false;
}

/**
 * Home's quiet free-sessions line and, once after the third local session,
 * the card offering 5 more by signing in. Nothing is drawn for a build with no
 * web origin, which is never gated.
 */
export function HomeFreeSessions() {
  const t = useTranslations();
  const view = useFreeSessions();
  const account = useAccount();
  const [cardDismissed, setCardDismissed] = useState(cardDismissedThisLaunch);

  if (view === null || !view.canSignIn) return null;

  const localSpent = view.local.used >= view.local.included;
  const onAccount = localSpent && view.account !== null;
  const signedIn = account?.state.status === "signed-in";
  // Signed in but the account's count is not read yet: asking still works, so
  // "0 of 3 left" would be wrong. Say nothing until the count arrives.
  // Until the account is read it may be signed in, so wait for that too.
  if (localSpent && view.account === null && (account === null || signedIn)) return null;
  const left = onAccount
    ? Math.max(0, view.account!.included - view.account!.used)
    : Math.max(0, view.local.included - view.local.used);
  const line = onAccount
    ? t("freeSessions.homeLeftAccount", { left })
    : t("freeSessions.homeLeftLocal", { left });
  const showCard =
    localSpent &&
    view.account === null &&
    !cardDismissed &&
    account !== null &&
    // Every non-signed-in state: the card holds the waiting view (paste a
    // code, open again, cancel) once sign-in starts.
    account.state.status !== "signed-in";

  return (
    <div className={styles.homeBlock}>
      <p className={styles.homeLine} data-testid="home-free-sessions">
        {line}
      </p>
      {showCard && (
        <section
          className={styles.card}
          aria-labelledby="free-sessions-card-title"
          data-testid="free-sessions-card"
        >
          <div className={styles.cardHeader}>
            <h2 id="free-sessions-card-title" className={styles.cardTitle}>
              {t("freeSessions.cardTitle")}
            </h2>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                cardDismissedThisLaunch = true;
                setCardDismissed(true);
              }}
            >
              {t("freeSessions.close")}
            </Button>
          </div>
          <p className={styles.body}>{t("freeSessions.gateBody")}</p>
          <SignInPanel snapshot={account} hideIntro actionLabel={t("freeSessions.signInAction")} />
        </section>
      )}
    </div>
  );
}
