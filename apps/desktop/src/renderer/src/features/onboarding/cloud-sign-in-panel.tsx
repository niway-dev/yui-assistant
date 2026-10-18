import { useEffect, useState, type ReactNode } from "react";
import { CircleCheck, ExternalLink, WifiOff } from "lucide-react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { AccountSignInFailure, AccountSnapshot, AccountUser } from "@shared/types";
import { Button } from "@renderer/ui/button";
import styles from "./cloud-sign-in-panel.module.css";

export interface CloudSignInPanelProps {
  /** `null` until the first `account.get()` answers. */
  snapshot: AccountSnapshot | null;
  /** The trial-used and offline exits that leave Cloud. */
  onUseLocal: () => void;
  onUseOwnKey: () => void;
}

/** Whole seconds left until `expiresAt` (epoch ms), ticking once a second, never below zero. */
function useSecondsLeft(expiresAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (expiresAt === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  return expiresAt === null ? 0 : Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Two letters for the avatar: the name's initials, else the first two of the email. */
function initials(user: AccountUser): string {
  const words = (user.name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]![0]}${words[1]![0]}`.toUpperCase();
  return (words[0] ?? user.email).slice(0, 2).toUpperCase();
}

/**
 * The Cloud card's sign-in panel (design "Sign-in + billing", Stage 1). It
 * only draws the account snapshot main broadcasts and forwards presses to
 * `window.api.account`; sign-in itself happens in the browser. While the
 * snapshot says `simulated`, it is tagged as such and offers the design's
 * "Demo: confirm" button — there is no real askyui.app behind it yet.
 */
export function CloudSignInPanel({ snapshot, onUseLocal, onUseOwnKey }: CloudSignInPanelProps) {
  const t = useTranslations();
  const [actionFailed, setActionFailed] = useState(false);
  const state = snapshot?.state ?? null;
  const expiresAt =
    state?.status === "waiting-browser" || state?.status === "device-code" ? state.expiresAt : null;
  const secondsLeft = useSecondsLeft(expiresAt);
  const [copied, setCopied] = useState(false);

  /** Runs an account call; the new snapshot arrives through `account:changed`, so only a failure is handled here. */
  const run = (call: () => Promise<unknown>): void => {
    setActionFailed(false);
    call().catch(() => setActionFailed(true));
  };
  const account = window.api.account;

  const signInButton = (label: MessageKey = "onboarding.cloudSignIn"): ReactNode => (
    <Button type="button" variant="primary" onClick={() => run(() => account.startSignIn())}>
      <ExternalLink size={14} aria-hidden="true" />
      {t(label)}
    </Button>
  );
  const demoConfirm: ReactNode = snapshot?.simulated ? (
    <Button type="button" variant="ghost" onClick={() => run(() => account.demo("authorize"))}>
      {t("onboarding.cloudDemoConfirm")}
    </Button>
  ) : null;
  const cancel: ReactNode = (
    <Button type="button" variant="ghost" onClick={() => run(() => account.cancelSignIn())}>
      {t("onboarding.cloudCancel")}
    </Button>
  );

  let content: ReactNode;
  if (state === null) {
    content = <p className={styles.note}>{t("onboarding.checkingStatus")}</p>;
  } else if (state.status === "signed-out") {
    content = signedOut(state.lastFailure);
  } else if (state.status === "waiting-browser") {
    content = (
      <>
        <div className={styles.head}>
          <span className={styles.spinner} aria-hidden="true" />
          <div className={styles.grow}>
            <div className={styles.title}>{t("onboarding.cloudWaitingTitle")}</div>
            <p className={styles.note}>{t("onboarding.cloudWaitingBody")}</p>
          </div>
          <span className={styles.clock} role="timer" aria-label={t("onboarding.cloudWaitLeft")}>
            {clock(secondsLeft)}
          </span>
        </div>
        <div className={styles.actions}>
          <Button type="button" variant="secondary" onClick={() => run(() => account.useCode())}>
            {t("onboarding.cloudUseCode")}
          </Button>
          {demoConfirm}
          {cancel}
        </div>
      </>
    );
  } else if (state.status === "device-code") {
    content = (
      <>
        <div className={styles.head}>
          <div className={styles.grow}>
            <div className={styles.title}>{t("onboarding.cloudCodeTitle")}</div>
            <p className={styles.note}>
              {t("onboarding.cloudCodeBody", { url: state.verificationUrl })}
            </p>
          </div>
          <span className={styles.clock}>
            {t("onboarding.cloudCodeExpires", { time: clock(secondsLeft) })}
          </span>
        </div>
        <div className={styles.codeRow}>
          <span className={styles.code} data-testid="cloud-device-code">
            {state.code}
          </span>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void navigator.clipboard?.writeText(state.code).then(
                () => setCopied(true),
                () => {},
              );
            }}
          >
            {t(copied ? "onboarding.cloudCodeCopied" : "onboarding.cloudCodeCopy")}
          </Button>
        </div>
        <div className={styles.actions}>
          <Button type="button" variant="ghost" onClick={() => run(() => account.startSignIn())}>
            {t("onboarding.cloudBackToBrowser")}
          </Button>
          {demoConfirm}
          {cancel}
        </div>
      </>
    );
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
            onClick={() => run(() => account.openWeb("upgrade-cloud"))}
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
    const cloud = state.entitlements.cloud;
    content = (
      <>
        <div className={styles.head}>
          <span className={styles.avatar}>{initials(state.user)}</span>
          <div className={styles.grow}>
            <div className={styles.title}>{state.user.email}</div>
            <div className={styles.planLine}>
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

  function signedOut(failure: AccountSignInFailure | null): ReactNode {
    if (failure === "code-expired") {
      return (
        <>
          <div className={styles.head}>
            <span className={styles.dot} data-tone="off" aria-hidden="true" />
            <div className={styles.grow}>
              <div className={styles.title}>{t("onboarding.cloudExpiredTitle")}</div>
              <p className={styles.note}>{t("onboarding.cloudExpiredBody")}</p>
            </div>
          </div>
          <div className={styles.actions}>
            <Button type="button" variant="primary" onClick={() => run(() => account.useCode())}>
              {t("onboarding.cloudNewCode")}
            </Button>
            {cancel}
          </div>
        </>
      );
    }
    if (failure === "no-response") {
      return (
        <>
          <div className={styles.head}>
            <span className={styles.dot} data-tone="warn" aria-hidden="true" />
            <div className={styles.grow}>
              <div className={styles.title}>{t("onboarding.cloudNoResponseTitle")}</div>
              <p className={styles.note}>{t("onboarding.cloudNoResponseBody")}</p>
            </div>
          </div>
          <div className={styles.actions}>
            {signInButton("onboarding.cloudTryAgain")}
            <Button type="button" variant="secondary" onClick={() => run(() => account.useCode())}>
              {t("onboarding.cloudUseCode")}
            </Button>
          </div>
        </>
      );
    }
    if (failure === "offline") {
      return (
        <>
          <div className={styles.head}>
            <span className={styles.offline}>
              <WifiOff size={16} aria-hidden="true" />
            </span>
            <div className={styles.grow}>
              <div className={styles.title}>{t("onboarding.cloudOfflineTitle")}</div>
              <p className={styles.note}>{t("onboarding.cloudOfflineBody")}</p>
            </div>
          </div>
          <div className={styles.actions}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => run(() => account.startSignIn())}
            >
              {t("onboarding.cloudTryAgain")}
            </Button>
            <Button type="button" variant="primary" onClick={onUseLocal}>
              {t("onboarding.cloudSwitchLocal")}
            </Button>
          </div>
        </>
      );
    }
    return (
      <>
        <div className={styles.head}>
          <span className={styles.dot} data-tone="off" aria-hidden="true" />
          <div className={styles.grow}>
            <div className={styles.title}>
              {t(
                failure === "cancelled"
                  ? "onboarding.cloudCancelledTitle"
                  : "onboarding.cloudSignedOutTitle",
              )}
            </div>
            <p className={styles.note}>
              {t(
                failure === "cancelled"
                  ? "onboarding.cloudCancelledBody"
                  : "onboarding.cloudSignedOutBody",
              )}
            </p>
          </div>
        </div>
        {signInButton()}
        <p className={styles.note}>{t("onboarding.cloudSignInNote")}</p>
      </>
    );
  }

  return (
    <section
      className={styles.panel}
      aria-label={t("onboarding.cloudPanelLabel")}
      data-testid="cloud-sign-in"
    >
      {content}
      {actionFailed && (
        <p className={styles.error} role="alert">
          {t("onboarding.cloudActionError")}
        </p>
      )}
      {snapshot?.simulated && (
        <span className={styles.simulated} data-testid="cloud-simulated-tag">
          {t("onboarding.cloudSimulatedTag")}
        </span>
      )}
    </section>
  );
}
