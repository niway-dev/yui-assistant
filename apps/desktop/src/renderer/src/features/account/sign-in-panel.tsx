import { useState, type ReactNode } from "react";
import { ExternalLink, WifiOff } from "lucide-react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { AccountSignInFailure, AccountSnapshot } from "@shared/types";
import { Button } from "@renderer/ui/button";
import styles from "./sign-in-panel.module.css";
import { formatCountdown, useCountdown } from "./use-countdown";

export interface SignInPanelProps {
  /** Only the signed-out family of states is drawn; a signed-in snapshot renders nothing. */
  snapshot: AccountSnapshot;
}

/**
 * The right-hand side of the welcome screen (design "Onboarding v2", screen W):
 * idle, waiting for the browser, device code, and the failures. It draws the
 * account snapshot main broadcasts and forwards presses to `window.api.account`;
 * the sign-in itself happens in the browser, so this never shows a password or a
 * card field. The "Simulated" badge and the demo outcomes live on the welcome
 * screen around it, not here.
 */
export function SignInPanel({ snapshot }: SignInPanelProps) {
  const t = useTranslations();
  const [actionFailed, setActionFailed] = useState(false);
  const { state } = snapshot;
  const account = window.api.account;

  /** Runs an account call; the new snapshot arrives through `account:changed`, so only a failure is handled here. */
  const run = (call: () => Promise<unknown>): void => {
    setActionFailed(false);
    call().catch(() => setActionFailed(true));
  };
  const startSignIn = (): void => run(() => account.startSignIn());
  const useCode = (): void => run(() => account.useCode());
  const cancel = (): void => run(() => account.cancelSignIn());

  const cancelButton: ReactNode = (
    <Button type="button" variant="ghost" onClick={cancel}>
      {t("onboarding.cloudCancel")}
    </Button>
  );
  const codeLink = (
    <Button type="button" variant="ghost" onClick={useCode}>
      {t("onboarding.cloudUseCode")}
    </Button>
  );

  let content: ReactNode = null;
  if (state.status === "waiting-browser") {
    content = (
      <>
        <div className={styles.head}>
          <span className={styles.spinner} aria-hidden="true" />
          <div className={styles.grow}>
            <h2 className={styles.title}>{t("onboarding.cloudWaitingTitle")}</h2>
            <p className={styles.note}>{t("onboarding.cloudWaitingBody")}</p>
          </div>
          <Countdown expiresAt={state.expiresAt} label={t("onboarding.cloudWaitLeft")} />
        </div>
        <div className={styles.actions}>
          <Button type="button" variant="secondary" onClick={startSignIn}>
            <ExternalLink size={14} aria-hidden="true" />
            {t("welcome.openBrowserAgain")}
          </Button>
        </div>
        <div className={styles.links}>
          {codeLink}
          {cancelButton}
        </div>
      </>
    );
  } else if (state.status === "device-code") {
    content = (
      <DeviceCode code={state.code} url={state.verificationUrl} expiresAt={state.expiresAt}>
        <div className={styles.links}>
          <Button type="button" variant="ghost" onClick={startSignIn}>
            {t("onboarding.cloudBackToBrowser")}
          </Button>
          {cancelButton}
        </div>
      </DeviceCode>
    );
  } else if (state.status === "signed-out") {
    content = signedOut(state.lastFailure);
  }

  function signedOut(failure: AccountSignInFailure | null): ReactNode {
    if (failure === "code-expired") {
      return (
        <>
          <Notice
            tone="off"
            title={t("onboarding.cloudExpiredTitle")}
            body={t("onboarding.cloudExpiredBody")}
          />
          <div className={styles.actions}>
            <Button type="button" variant="primary" onClick={useCode}>
              {t("onboarding.cloudNewCode")}
            </Button>
          </div>
          <div className={styles.links}>{cancelButton}</div>
        </>
      );
    }
    if (failure === "no-response" || failure === "offline") {
      const offline = failure === "offline";
      return (
        <>
          {offline ? (
            <div className={styles.head}>
              <span className={styles.offline}>
                <WifiOff size={16} aria-hidden="true" />
              </span>
              <div className={styles.grow}>
                <h2 className={styles.title}>{t("welcome.offlineTitle")}</h2>
                <p className={styles.note}>{t("welcome.offlineBody")}</p>
              </div>
            </div>
          ) : (
            <Notice
              tone="warn"
              title={t("onboarding.cloudNoResponseTitle")}
              body={t("onboarding.cloudNoResponseBody")}
            />
          )}
          <div className={styles.actions}>
            <Button type="button" variant="primary" onClick={startSignIn}>
              {t("onboarding.cloudTryAgain")}
            </Button>
          </div>
          <div className={styles.links}>{codeLink}</div>
        </>
      );
    }
    return (
      <>
        <h2 className={styles.title}>{t("onboarding.cloudSignIn")}</h2>
        {failure === "cancelled" && (
          <p className={styles.note} role="status">
            {t("onboarding.cloudCancelledBody")}
          </p>
        )}
        <div className={styles.actions}>
          <Button type="button" variant="primary" onClick={startSignIn}>
            <ExternalLink size={14} aria-hidden="true" />
            {t("welcome.continueInBrowser")}
          </Button>
        </div>
        <p className={styles.note}>{t("welcome.signInNote")}</p>
        <div className={styles.divider} aria-hidden="true">
          <span>{t("welcome.or")}</span>
        </div>
        <div className={styles.links}>{codeLink}</div>
      </>
    );
  }

  return (
    <section
      className={styles.panel}
      aria-label={t("onboarding.cloudPanelLabel")}
      data-testid="sign-in-panel"
    >
      {content}
      {actionFailed && (
        <p className={styles.error} role="alert">
          {t("onboarding.cloudActionError")}
        </p>
      )}
    </section>
  );
}

function Notice({ tone, title, body }: { tone: "off" | "warn"; title: string; body: string }) {
  return (
    <div className={styles.head}>
      <span className={styles.dot} data-tone={tone} aria-hidden="true" />
      <div className={styles.grow}>
        <h2 className={styles.title}>{title}</h2>
        <p className={styles.note}>{body}</p>
      </div>
    </div>
  );
}

function Countdown({ expiresAt, label }: { expiresAt: number; label: string }) {
  const left = useCountdown(expiresAt);
  return (
    <span className={styles.clock} role="timer" aria-label={label}>
      {formatCountdown(left)}
    </span>
  );
}

function DeviceCode({
  code,
  url,
  expiresAt,
  children,
}: {
  code: string;
  url: string;
  expiresAt: number;
  children: ReactNode;
}) {
  const t = useTranslations();
  const left = useCountdown(expiresAt);
  const [copied, setCopied] = useState(false);
  const copyLabel: MessageKey = copied ? "onboarding.cloudCodeCopied" : "onboarding.cloudCodeCopy";
  return (
    <>
      <div className={styles.head}>
        <div className={styles.grow}>
          <h2 className={styles.title}>{t("onboarding.cloudCodeTitle")}</h2>
          <p className={styles.note}>{t("onboarding.cloudCodeBody", { url })}</p>
        </div>
        <span className={styles.clock}>
          {t("onboarding.cloudCodeExpires", { time: formatCountdown(left) })}
        </span>
      </div>
      <div className={styles.codeRow}>
        <span className={styles.code} data-testid="device-code">
          {code}
        </span>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(
              () => setCopied(true),
              () => {},
            );
          }}
        >
          {t(copyLabel)}
        </Button>
      </div>
      {children}
    </>
  );
}
