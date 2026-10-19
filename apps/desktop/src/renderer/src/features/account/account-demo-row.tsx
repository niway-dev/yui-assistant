import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { AccountDemoOutcome } from "@shared/types";
import { Button } from "@renderer/ui/button";
import styles from "./account-demo-row.module.css";

const DEMO_OUTCOMES = [
  ["authorize", "account.demoAuthorize"],
  ["authorize-trial-used", "account.demoAuthorizeTrialUsed"],
  ["cancel-on-web", "account.demoCancelOnWeb"],
  ["no-response", "account.demoNoResponse"],
  ["offline", "account.demoOffline"],
  ["use-one-question", "account.demoUseOneQuestion"],
  ["use-up-trial", "account.demoUseUpTrial"],
] as const satisfies ReadonlyArray<readonly [AccountDemoOutcome, MessageKey]>;

/** The outcomes that matter before anyone is signed in: the welcome screen offers only these. */
export const SIGNED_OUT_DEMO_OUTCOMES: readonly AccountDemoOutcome[] = [
  "authorize",
  "authorize-trial-used",
  "cancel-on-web",
  "no-response",
  "offline",
];

/**
 * Dev-only row, mounted only while the account is simulated: walks the states
 * with no server. Shared by Settings › Account (every outcome) and the welcome
 * screen (the sign-in ones), because without it nobody can get past a
 * sign-in that has no server behind it yet.
 */
export function AccountDemoRow({ outcomes }: { outcomes?: readonly AccountDemoOutcome[] }) {
  const t = useTranslations();
  const shown = DEMO_OUTCOMES.filter(
    ([outcome]) => outcomes === undefined || outcomes.includes(outcome),
  );
  return (
    <div className={styles.demo} data-testid="account-demo">
      <div className={styles.title}>{t("account.demoTitle")}</div>
      <p className={styles.note}>{t("account.demoHint")}</p>
      <div className={styles.buttons}>
        {shown.map(([outcome, label]) => (
          <Button
            key={outcome}
            variant="ghost"
            onClick={() => void window.api.account.demo(outcome)}
          >
            {t(label)}
          </Button>
        ))}
      </div>
    </div>
  );
}
