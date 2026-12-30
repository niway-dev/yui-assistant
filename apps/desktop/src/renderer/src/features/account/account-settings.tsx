import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { AccountEntitlements, AccountPlan, AccountSnapshot, AccountUser } from "@shared/types";
import { FreeSessionsSettings } from "@renderer/features/free-sessions/free-sessions-settings";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { Button } from "@renderer/ui/button";
import {
  SettingsCard,
  SettingsFootnote,
  StatusPill,
} from "@renderer/features/settings/settings-primitives";
import styles from "./account-settings.module.css";
import { SignInPanel } from "./sign-in-panel";
import { useAccount } from "./use-account";

/** The plan the person picked on askyui.app, as a badge; `null` when they have not picked one. */
function planLabelKey(plan: AccountPlan | null): MessageKey {
  if (plan === null) return "account.planNone";
  const canceled = plan.status === "canceled";
  if (plan.kind === "license") {
    return canceled ? "account.planLicenseCanceled" : "account.planLicense";
  }
  if (canceled) return "account.planCloudCanceled";
  return plan.status === "trial" ? "account.planTrial" : "account.planCloud";
}

/** Two letters for the avatar: first and last word of the name, else the start of the email. */
export function initialsOf(user: AccountUser): string {
  const words = (user.name ?? "").split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return user.email.slice(0, 2).toUpperCase();
}

/**
 * Settings › Account (business/desktop-sign-in-and-entitlements), the only place
 * to sign in: the account is optional (ADR-0093), so nothing else asks for one.
 * Signed out, it draws the sign-in panel; signed in, the plan. Sign-in and
 * every payment happen on askyui.app: this page never shows a password or a card
 * field. Everything here is driven by main's snapshot: the email and plan are
 * real, and the Cloud trial says "not tracked yet" because no server counts
 * questions yet (ADR-0053), so no number is shown.
 */
export function AccountSettings() {
  const t = useTranslations();
  const snapshot = useAccount();
  if (snapshot === null) return null;
  const { state } = snapshot;

  return (
    <div className={styles.stack} data-testid="account-settings">
      {state.status === "signed-in" ? (
        <SignedIn user={state.user} entitlements={state.entitlements} />
      ) : (
        <SignedOut snapshot={snapshot} />
      )}
      <FreeSessionsSettings />
      {!snapshot.canKeepSignIn && (
        <p className={styles.warning} role="note" data-testid="account-cannot-keep-sign-in">
          {t("account.cannotKeepSignIn")}
        </p>
      )}
    </div>
  );
}

function SignedOut({ snapshot }: { snapshot: AccountSnapshot }) {
  const t = useTranslations();
  return (
    <>
      <SettingsCard>
        <div className={styles.panel}>
          <SignInPanel snapshot={snapshot} />
        </div>
      </SettingsCard>
      <SettingsFootnote>{t("account.optionalNote")}</SettingsFootnote>
    </>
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
  const { plan, cloud } = entitlements;
  // A paying or still-trialling Cloud account has nothing to upgrade to; everyone else is pointed at the plans.
  const showUpgrade = cloud.status !== "trial" && cloud.status !== "active";

  return (
    <>
      <SettingsCard>
        <div className={styles.panel}>
          <div className={styles.identity}>
            <div className={styles.avatar} aria-hidden="true">
              {initialsOf(user)}
            </div>
            <div className={styles.who}>
              <div className={styles.name}>{user.name ?? user.email}</div>
              {user.name !== null && <div className={styles.email}>{user.email}</div>}
            </div>
            <StatusPill>{t(planLabelKey(plan))}</StatusPill>
          </div>

          {cloud.status === "untracked" ? (
            <div className={styles.usage}>
              <div className={styles.usageLine} data-testid="account-usage-untracked">
                {t("account.usageUntracked")}
              </div>
            </div>
          ) : (
            cloud.status !== "none" && <CountedUsage cloud={cloud} />
          )}

          <div className={styles.actions}>
            {showUpgrade && (
              <Button
                variant="primary"
                onClick={() => void window.api.account.openWeb("upgrade-cloud")}
              >
                {t(cloud.status === "untracked" ? "account.seePlans" : "account.continueCloud")}
                <ArrowUpRight size={13} aria-hidden="true" />
              </Button>
            )}
            <Button variant="secondary" onClick={() => void window.api.account.openWeb("manage")}>
              {t("account.manage")}
              <ArrowUpRight size={13} aria-hidden="true" />
            </Button>
            <span className={styles.spacer} />
            <Button variant="ghost" onClick={() => setConfirming(true)}>
              {t("account.signOut")}
            </Button>
          </div>
        </div>
      </SettingsCard>
      <SettingsFootnote>{t("account.webNote")}</SettingsFootnote>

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

/** The counted Cloud allowance. Nothing produces it until the gateway counts questions (ADR-0053). */
function CountedUsage({
  cloud,
}: {
  cloud: Exclude<AccountEntitlements["cloud"], { status: "untracked" }>;
}) {
  const t = useTranslations();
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
  return (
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
  );
}
