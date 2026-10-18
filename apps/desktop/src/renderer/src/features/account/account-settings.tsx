import { useState } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type {
  AccountDemoOutcome,
  AccountEntitlements,
  AccountSignInFailure,
  AccountSnapshot,
  AccountUser,
  CloudEntitlementStatus,
} from "@shared/types";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import styles from "./account-settings.module.css";
import { formatCountdown, useCountdown } from "./use-countdown";
import { useAccount } from "./use-account";

const PLAN_LABEL = {
  none: "account.planNone",
  trial: "account.planTrial",
  "trial-used": "account.planTrialUsed",
  active: "account.planCloud",
} as const satisfies Record<CloudEntitlementStatus, MessageKey>;

const DEMO_OUTCOMES = [
  ["authorize", "account.demoAuthorize"],
  ["authorize-trial-used", "account.demoAuthorizeTrialUsed"],
  ["cancel-on-web", "account.demoCancelOnWeb"],
  ["no-response", "account.demoNoResponse"],
  ["offline", "account.demoOffline"],
  ["use-one-question", "account.demoUseOneQuestion"],
  ["use-up-trial", "account.demoUseUpTrial"],
] as const satisfies ReadonlyArray<readonly [AccountDemoOutcome, MessageKey]>;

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
  if (snapshot === null) return null;
  const { state } = snapshot;

  return (
    <Card title={t("account.title")}>
      <div className={styles.stack} data-testid="account-settings">
        {snapshot.simulated && <p className={styles.simulated}>{t("account.simulated")}</p>}
        {state.status === "signed-in" ? (
          <SignedIn user={state.user} entitlements={state.entitlements} />
        ) : (
          <SignedOut state={state} />
        )}
        {snapshot.simulated && <DemoRow />}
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

type SignedOutState = Exclude<AccountSnapshot["state"], { status: "signed-in" }>;

function SignedOut({ state }: { state: SignedOutState }) {
  const t = useTranslations();
  const api = window.api.account;

  if (state.status === "waiting-browser") {
    return <Waiting expiresAt={state.expiresAt} />;
  }
  if (state.status === "device-code") {
    return <DeviceCode code={state.code} url={state.verificationUrl} expiresAt={state.expiresAt} />;
  }
  return (
    <>
      <div>
        <div className={styles.name}>{t("account.signedOutTitle")}</div>
        <p className={styles.note}>{t("account.signedOutBody")}</p>
      </div>
      {state.lastFailure !== null && <Failure failure={state.lastFailure} />}
      <div className={styles.actions}>
        {state.lastFailure === "code-expired" ? (
          <Button variant="primary" onClick={() => void api.useCode()}>
            {t("account.getNewCode")}
          </Button>
        ) : (
          <Button variant="primary" onClick={() => void api.startSignIn()}>
            {state.lastFailure === "no-response" || state.lastFailure === "offline"
              ? t("account.tryAgain")
              : t("account.signIn")}
          </Button>
        )}
        {state.lastFailure === "no-response" && (
          <Button variant="secondary" onClick={() => void api.useCode()}>
            {t("account.useCode")}
          </Button>
        )}
      </div>
    </>
  );
}

function Failure({ failure }: { failure: AccountSignInFailure }) {
  const t = useTranslations();
  const copy: Record<AccountSignInFailure, { title: MessageKey | null; body: MessageKey }> = {
    cancelled: { title: null, body: "account.cancelledBody" },
    "code-expired": { title: "account.codeExpiredTitle", body: "account.codeExpiredBody" },
    "no-response": { title: "account.noResponseTitle", body: "account.noResponseBody" },
    offline: { title: "account.offlineTitle", body: "account.offlineBody" },
  };
  const { title, body } = copy[failure];
  return (
    <div className={styles.failure} role="status">
      {title !== null && <div className={styles.failureTitle}>{t(title)}</div>}
      <div>{t(body)}</div>
    </div>
  );
}

function Waiting({ expiresAt }: { expiresAt: number }) {
  const t = useTranslations();
  const left = useCountdown(expiresAt);
  const api = window.api.account;
  return (
    <>
      <div className={styles.pending} role="status">
        <div>
          <div className={styles.name}>{t("account.waitingTitle")}</div>
          <p className={styles.note}>{t("account.waitingBody")}</p>
        </div>
        <span className={styles.clock}>
          {t("account.expiresIn", { time: formatCountdown(left) })}
        </span>
      </div>
      <div className={styles.actions}>
        <Button variant="secondary" onClick={() => void api.useCode()}>
          {t("account.useCode")}
        </Button>
        <Button variant="ghost" onClick={() => void api.cancelSignIn()}>
          {t("account.cancel")}
        </Button>
      </div>
    </>
  );
}

function DeviceCode({ code, url, expiresAt }: { code: string; url: string; expiresAt: number }) {
  const t = useTranslations();
  const left = useCountdown(expiresAt);
  const [copied, setCopied] = useState(false);
  const api = window.api.account;
  return (
    <>
      <div className={styles.pending}>
        <div>
          <div className={styles.name}>{t("account.codeTitle")}</div>
          <p className={styles.note}>{t("account.codeGoTo", { url })}</p>
        </div>
        <span className={styles.clock}>
          {t("account.codeExpiresIn", { time: formatCountdown(left) })}
        </span>
      </div>
      <div className={styles.codeRow}>
        <div className={styles.code} data-testid="device-code">
          {code}
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(code);
            setCopied(true);
          }}
        >
          {copied ? t("account.codeCopied") : t("account.copyCode")}
        </Button>
      </div>
      <div className={styles.actions}>
        <Button variant="secondary" onClick={() => void api.startSignIn()}>
          {t("account.backToBrowser")}
        </Button>
        <Button variant="ghost" onClick={() => void api.cancelSignIn()}>
          {t("account.cancel")}
        </Button>
      </div>
    </>
  );
}

/** Dev-only row, mounted only while the account is simulated: walks the states with no server. */
function DemoRow() {
  const t = useTranslations();
  return (
    <div className={styles.demo} data-testid="account-demo">
      <div className={styles.demoTitle}>{t("account.demoTitle")}</div>
      <p className={styles.note}>{t("account.demoHint")}</p>
      <div className={styles.demoButtons}>
        {DEMO_OUTCOMES.map(([outcome, label]) => (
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
