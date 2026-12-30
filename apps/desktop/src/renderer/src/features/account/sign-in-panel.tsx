import { useState, type FormEvent, type ReactNode } from "react";
import { ExternalLink, WifiOff } from "lucide-react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { AccountSignInFailure, AccountSnapshot } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import styles from "./sign-in-panel.module.css";
import { formatCountdown, useCountdown } from "./use-countdown";

/** The failures that end in "Try again". Offline has its own layout; not-configured has no retry. */
const FAILURE_TEXT = {
  "no-response": {
    title: "onboarding.cloudNoResponseTitle",
    body: "onboarding.cloudNoResponseBody",
  },
  "invalid-code": {
    title: "onboarding.cloudInvalidCodeTitle",
    body: "onboarding.cloudInvalidCodeBody",
  },
  "not-started-here": {
    title: "onboarding.cloudNotStartedTitle",
    body: "onboarding.cloudNotStartedBody",
  },
  unknown: { title: "onboarding.cloudUnknownTitle", body: "onboarding.cloudUnknownBody" },
} as const satisfies Record<
  Exclude<AccountSignInFailure, "offline" | "not-configured">,
  { title: MessageKey; body: MessageKey }
>;

export interface SignInPanelProps {
  /** Only the signed-out family of states is drawn; a signed-in snapshot renders nothing. */
  snapshot: AccountSnapshot;
  /** Overrides the idle primary button's label where a surrounding card names the action. */
  actionLabel?: string;
  /** Hides the idle heading and note where a surrounding card already carries them. */
  hideIntro?: boolean;
}

/**
 * Signing in from Settings › Account (design "Onboarding v2", screen W):
 * idle, waiting for the browser (with the paste-a-code path), and the failures.
 * It draws the account snapshot main broadcasts and forwards presses to
 * `window.api.account`; the sign-in itself happens in the browser, so this never
 * shows a password or a card field, and the renderer never sees or decodes the
 * session token: a pasted code goes to main as typed.
 */
export function SignInPanel({ snapshot, actionLabel, hideIntro = false }: SignInPanelProps) {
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
  const cancel = (): void => run(() => account.cancelSignIn());

  const cancelButton: ReactNode = (
    <Button type="button" variant="ghost" onClick={cancel}>
      {t("onboarding.cloudCancel")}
    </Button>
  );

  let content: ReactNode = null;
  if (state.status === "waiting-browser") {
    content = (
      <Waiting
        expiresAt={state.expiresAt}
        onOpenAgain={startSignIn}
        onCode={(code) => run(() => account.useCode(code))}
        cancelButton={cancelButton}
      />
    );
  } else if (state.status === "signed-out") {
    const failure = state.lastFailure;
    if (failure === "offline") {
      content = (
        <>
          <div className={styles.head}>
            <span className={styles.offline}>
              <WifiOff size={16} aria-hidden="true" />
            </span>
            <div className={styles.grow}>
              <h2 className={styles.title}>{t("welcome.offlineTitle")}</h2>
              <p className={styles.note}>{t("welcome.offlineBody")}</p>
            </div>
          </div>
          <TryAgain onClick={startSignIn} />
        </>
      );
    } else if (failure === "not-configured") {
      // Nothing to retry: this build cannot reach askyui.app at all.
      content = (
        <Notice
          title={t("onboarding.cloudNotConfiguredTitle")}
          body={t("onboarding.cloudNotConfiguredBody")}
        />
      );
    } else if (failure !== null) {
      const text = FAILURE_TEXT[failure];
      content = (
        <>
          <Notice title={t(text.title)} body={t(text.body)} />
          <TryAgain onClick={startSignIn} />
        </>
      );
    } else {
      content = (
        <>
          {!hideIntro && <h2 className={styles.title}>{t("onboarding.cloudSignIn")}</h2>}
          <div className={styles.actions}>
            <Button type="button" variant="primary" onClick={startSignIn}>
              <ExternalLink size={14} aria-hidden="true" />
              {actionLabel ?? t("welcome.continueInBrowser")}
            </Button>
          </div>
          {!hideIntro && <p className={styles.note}>{t("welcome.signInNote")}</p>}
        </>
      );
    }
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

function TryAgain({ onClick }: { onClick: () => void }) {
  const t = useTranslations();
  return (
    <div className={styles.actions}>
      <Button type="button" variant="primary" onClick={onClick}>
        {t("onboarding.cloudTryAgain")}
      </Button>
    </div>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className={styles.head}>
      <span className={styles.dot} data-tone="warn" aria-hidden="true" />
      <div className={styles.grow}>
        <h2 className={styles.title}>{title}</h2>
        <p className={styles.note}>{body}</p>
      </div>
    </div>
  );
}

/** The browser is open: the wait, a way to reopen it, and the paste path for when the `yui://` link never arrives. */
function Waiting({
  expiresAt,
  onOpenAgain,
  onCode,
  cancelButton,
}: {
  expiresAt: number;
  onOpenAgain: () => void;
  onCode: (code: string) => void;
  cancelButton: ReactNode;
}) {
  const t = useTranslations();
  const left = useCountdown(expiresAt);
  const [pasting, setPasting] = useState(false);
  const [code, setCode] = useState("");

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const value = code.trim();
    if (value.length > 0) onCode(value);
  };

  return (
    <>
      <div className={styles.head}>
        <span className={styles.spinner} aria-hidden="true" />
        <div className={styles.grow}>
          <h2 className={styles.title}>{t("onboarding.cloudWaitingTitle")}</h2>
          <p className={styles.note}>{t("onboarding.cloudWaitingBody")}</p>
        </div>
        <span className={styles.clock} role="timer" aria-label={t("onboarding.cloudWaitLeft")}>
          {formatCountdown(left)}
        </span>
      </div>
      <div className={styles.actions}>
        <Button type="button" variant="secondary" onClick={onOpenAgain}>
          <ExternalLink size={14} aria-hidden="true" />
          {t("welcome.openBrowserAgain")}
        </Button>
      </div>
      {pasting && (
        <form className={styles.paste} onSubmit={submit}>
          <p className={styles.note}>{t("welcome.pasteCodeHint")}</p>
          <div className={styles.pasteRow}>
            <TextField
              type="text"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              aria-label={t("welcome.pasteCodeLabel")}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              autoFocus
            />
            <Button type="submit" variant="primary" disabled={code.trim().length === 0}>
              {t("welcome.pasteCodeSubmit")}
            </Button>
          </div>
        </form>
      )}
      <div className={styles.links}>
        {!pasting && (
          <Button type="button" variant="ghost" onClick={() => setPasting(true)}>
            {t("welcome.pasteCodeInstead")}
          </Button>
        )}
        {cancelButton}
      </div>
    </>
  );
}
