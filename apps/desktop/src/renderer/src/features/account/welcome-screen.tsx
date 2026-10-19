import { useEffect } from "react";
import { Lock } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { AccountSnapshot } from "@shared/types";
import { YuiFace } from "@renderer/ui/yui-face";
import { AccountDemoRow, SIGNED_OUT_DEMO_OUTCOMES } from "./account-demo-row";
import { SignInPanel } from "./sign-in-panel";
import styles from "./welcome-screen.module.css";

/**
 * Welcome + sign-in (design "App 3 Onboarding v2", screen W; ADR-0054 §1). A
 * full-window screen that comes before the setup wizard, and before Home for
 * someone who signed out: every mode needs an account, so nothing else is
 * reachable until `snapshot` says signed in. It is not a stage of the wizard.
 *
 * While the snapshot is `simulated` it says so and offers the demo outcomes —
 * there is no askyui.app behind it yet, so without them nobody could get past it.
 * Nothing starts here: the transcription download begins when the wizard mounts.
 */
export function WelcomeScreen({ snapshot }: { snapshot: AccountSnapshot }) {
  const t = useTranslations();

  // The same fixed layout as the wizard. There is deliberately no cleanup: the
  // wizard that follows keeps the setup size, and `App` restores the app layout
  // when Home follows instead, so a hand-over never bounces the window.
  useEffect(() => {
    void window.api.mainWindow.setMode("setup");
  }, []);

  return (
    <main className={styles.screen} aria-label={t("welcome.label")} data-testid="welcome-screen">
      <section className={styles.intro}>
        <span className={styles.mascotTile}>
          <YuiFace size={44} state="idle" />
        </span>
        <h1 className={styles.title}>{t("onboarding.railHello")}</h1>
        <p className={styles.subtitle}>{t("welcome.subtitle")}</p>
        <div className={styles.privacy}>
          <Lock size={16} aria-hidden="true" />
          <p>
            <strong>{t("welcome.privacyTitle")}</strong> {t("welcome.privacyBody")}
          </p>
        </div>
        <p className={styles.small}>{t("welcome.transcriptionNote")}</p>
      </section>
      <section className={styles.signIn}>
        <div className={styles.card}>
          {snapshot.simulated && (
            <p className={styles.simulated} data-testid="welcome-simulated-tag">
              {t("account.simulated")}
            </p>
          )}
          <SignInPanel snapshot={snapshot} />
          {snapshot.simulated && <AccountDemoRow outcomes={SIGNED_OUT_DEMO_OUTCOMES} />}
        </div>
      </section>
    </main>
  );
}
