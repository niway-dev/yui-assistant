import { useState } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { AccountEntitlements, AccountUser, CloudEntitlementStatus } from "@shared/types";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { AccountDemoRow } from "./account-demo-row";
import styles from "./account-settings.module.css";
import { useAccount } from "./use-account";

const PLAN_LABEL = {
  none: "account.planNone",
  trial: "account.planTrial",
  "trial-used": "account.planTrialUsed",
  active: "account.planCloud",
} as const satisfies Record<CloudEntitlementStatus, MessageKey>;

/** Two letters for the avatar: first and last word of the name, else the start of the email. */
export function initialsOf(user: AccountUser): string {
  const words = (user.name ?? "").split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return user.email.slice(0, 2).toUpperCase();
}

/**
 * Settings › Account (business/desktop-sign-in-and-entitlements). Sign-in and
 * every payment happen on askyui.app: this page never shows a password or a card
 * field. Everything here is driven by main's snapshot; while that snapshot is
 * `simulated`, the page says so and offers the demo outcomes.
 */
export function AccountSettings() {
  const t = useTranslations();
  const snapshot = useAccount();
  // Signing out lands on the welcome screen (ADR-0054), which owns every
  // signed-out state, so a signed-out snapshot never reaches this page.
  if (snapshot === null || snapshot.state.status !== "signed-in") return null;
  const { state } = snapshot;

  return (
    <Card title={t("account.title")}>
      <div className={styles.stack} data-testid="account-settings">
        {snapshot.simulated && <p className={styles.simulated}>{t("account.simulated")}</p>}
        <SignedIn user={state.user} entitlements={state.entitlements} />
        {snapshot.simulated && <AccountDemoRow />}
      </div>
    </Card>
  );
}

function SignedIn({
  user,
  entitlements,
}: {
  user: AccountUser;
  entitlements: AccountEntitlements;
}) {
  const t = useTranslations();
  const [confirming, setConfirming] = useState(false);
  const { cloud } = entitlements;
  const percent =
    cloud.questionsIncluded > 0
      ? Math.round(
          (Math.min(cloud.questionsLeft, cloud.questionsIncluded) / cloud.questionsIncluded) * 100,
        )
      : 0;
  const usageKey =
    cloud.status === "active"
      ? "account.usageActive"
      : cloud.status === "trial-used"
        ? "account.usageTrialUsed"
        : "account.usageTrial";
  const showUsage = cloud.status !== "none";
  const needsUpgrade = cloud.status === "trial-used" || cloud.status === "none";

  return (
    <>
      <div className={styles.identity}>
        <div className={styles.avatar} aria-hidden="true">
          {initialsOf(user)}
        </div>
        <div className={styles.who}>
          <div className={styles.name}>{user.name ?? user.email}</div>
          {user.name !== null && <div className={styles.email}>{user.email}</div>}
        </div>
        <span className={styles.plan}>{t(PLAN_LABEL[cloud.status])}</span>
        {entitlements.pro && <span className={styles.plan}>{t("account.planPro")}</span>}
      </div>

      {showUsage && (
        <div className={styles.usage}>
          <div className={styles.usageLine}>
            {t(usageKey, { left: cloud.questionsLeft, total: cloud.questionsIncluded })}
          </div>
          <div
            className={styles.bar}
            role="progressbar"
            aria-label={t("account.usageBar")}
            aria-valuemin={0}
            aria-valuemax={cloud.questionsIncluded}
            aria-valuenow={cloud.questionsLeft}
          >
            <div className={styles.barFill} style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}

      <div className={styles.actions}>
        {needsUpgrade ? (
          <Button
            variant="primary"
            onClick={() => void window.api.account.openWeb("upgrade-cloud")}
          >
            {t("account.continueCloud")}
          </Button>
        ) : (
          <Button variant="primary" onClick={() => void window.api.account.openWeb("top-up")}>
            {t("account.getMore")}
          </Button>
        )}
        <Button variant="secondary" onClick={() => void window.api.account.openWeb("manage")}>
          {t("account.manage")}
        </Button>
      </div>
      <p className={styles.note}>{t("account.billingNote")}</p>

      <div className={styles.footer}>
        <Button variant="ghost" onClick={() => setConfirming(true)}>
          {t("account.signOut")}
        </Button>
      </div>
      <p className={styles.note}>{t("account.webNote")}</p>

      {confirming && (
        <ConfirmDialog
          title={t("account.signOutTitle")}
          description={t("account.signOutBody")}
          confirmLabel={t("account.signOut")}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void window.api.account.signOut();
          }}
        />
      )}
    </>
  );
}
