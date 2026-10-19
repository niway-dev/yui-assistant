import type { ReactNode } from "react";
import { CircleCheck, ExternalLink } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { AccountSnapshot, AccountUser } from "@shared/types";
import { Button } from "@renderer/ui/button";
import styles from "./cloud-account-status.module.css";

export interface CloudAccountStatusProps {
  /** `null` until the first `account.get()` answers. */
  snapshot: AccountSnapshot | null;
  /** The trial-used exits that leave Cloud. */
  onUseLocal: () => void;
  onUseOwnKey: () => void;
}

/** Two letters for the avatar: the name's initials, else the first two of the email. */
function initials(user: AccountUser): string {
  const words = (user.name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]![0]}${words[1]![0]}`.toUpperCase();
  return (words[0] ?? user.email).slice(0, 2).toUpperCase();
}

/**
 * What the Cloud card says about the account (design "Onboarding v2", Stage 1).
 * Signing in happens before the wizard (the welcome screen, ADR-0054), so this
 * is read-only: it draws the snapshot main broadcasts, and the one thing it can
 * do is leave Cloud when the free trial is already used.
 */
export function CloudAccountStatus({ snapshot, onUseLocal, onUseOwnKey }: CloudAccountStatusProps) {
  const t = useTranslations();
  const state = snapshot?.state ?? null;

  let content: ReactNode;
  if (state === null || state.status !== "signed-in") {
    // The welcome screen gates the window, so only the wizard's own first read
    // can land here, for a frame.
    content = <p className={styles.note}>{t("onboarding.checkingStatus")}</p>;
  } else if (state.entitlements.cloud.status === "trial-used") {
    content = (
      <>
        <div className={styles.head}>
          <span className={styles.avatar}>{initials(state.user)}</span>
          <div className={styles.grow}>
            <div className={styles.title}>
              {t("onboarding.cloudSignedInAs", { email: state.user.email })}
            </div>
            <p className={styles.note}>{t("onboarding.cloudTrialUsedBody")}</p>
          </div>
        </div>
        <div className={styles.actions}>
          <Button
            type="button"
            variant="primary"
            onClick={() => void window.api.account.openWeb("upgrade-cloud")}
          >
            <ExternalLink size={14} aria-hidden="true" />
            {t("onboarding.cloudTrialUsedKeep")}
          </Button>
          <Button type="button" variant="secondary" onClick={onUseLocal}>
            {t("onboarding.cloudUseLocal")}
          </Button>
          <Button type="button" variant="secondary" onClick={onUseOwnKey}>
            {t("onboarding.cloudUseOwnKey")}
          </Button>
        </div>
      </>
    );
  } else {
    const { cloud } = state.entitlements;
    content = (
      <>
        <div className={styles.head}>
          <span className={styles.avatar}>{initials(state.user)}</span>
          <div className={styles.grow}>
            <div className={styles.title}>{state.user.email}</div>
            <div className={styles.planLine}>
              {cloud.status === "untracked" ? (
                // Nothing counts Cloud questions yet (ADR-0053): say so instead of showing a number.
                <span data-testid="cloud-trial-untracked">
                  {t("onboarding.cloudTrialUntracked")}
                </span>
              ) : (
                <>
                  <span className={styles.badge}>
                    {t(
                      cloud.status === "active"
                        ? "onboarding.cloudPlanActive"
                        : "onboarding.cloudPlanTrial",
                    )}
                  </span>
                  <span>
                    {t("onboarding.cloudQuestionsLeft", {
                      left: cloud.questionsLeft,
                      included: cloud.questionsIncluded,
                    })}
                  </span>
                </>
              )}
            </div>
          </div>
          <span className={styles.ok}>
            <CircleCheck size={16} aria-label={t("onboarding.cloudSignedIn")} />
          </span>
        </div>
        <p className={styles.note}>{t("onboarding.cloudPrivacy")}</p>
      </>
    );
  }

  return (
    <section
      className={styles.panel}
      aria-label={t("onboarding.cloudPanelLabel")}
      data-testid="cloud-account-status"
    >
      {content}
    </section>
  );
}
