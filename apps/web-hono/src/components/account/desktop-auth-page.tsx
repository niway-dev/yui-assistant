import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { authClient } from "@/lib/auth/auth-client";
import {
  decodeDesktopCode,
  desktopCallbackUrl,
  encodeDesktopCode,
  type DesktopQuery,
} from "@/lib/auth/desktop-auth";
import { AccountPage } from "./account-page";
import { AccountShell } from "./account-shell";
import { DESKTOP_COPY, DESKTOP_STRINGS } from "./copy";

/**
 * The code the plugin already issued for this very sign-in, if any. The server sets the
 * `better-auth.yui-desktop` cookie (readable by the page, valid 2 minutes) when a sign-in that
 * carried the app's query succeeds; `getAuthorizationCode()` reads it. A cookie for another
 * `state` belongs to some other attempt and is ignored.
 */
function grantedCode(query: DesktopQuery): string | null {
  const code = authClient.electron.getAuthorizationCode();
  if (!code) return null;
  return decodeDesktopCode(code)?.state === query.state ? code : null;
}

/**
 * `/auth/desktop`: the page the Yui app opens in the browser (ADR-0059).
 *
 * - No valid app query: explains where to start; signs nobody in.
 * - Signed out: the normal sign-in (Google first), carrying the app's query through every method.
 * - Signed in: "Continue as …" asks the server for a code for this Mac; "Switch account" signs the
 *   browser out and returns to the sign-in with the query intact.
 * - Done: opens `yui://auth/callback#token=…` and shows the same value to paste, for a link that
 *   did not reach the app (always the case for a development build).
 */
export function DesktopAuthPage({
  query,
  callbackError,
}: {
  /** The app's query, or `null` when the page was opened without it. */
  query: DesktopQuery | null;
  /** The `?error=` code better-auth sent back with a failed sign-in. */
  callbackError?: string;
}) {
  if (!query) return <InvalidLink />;
  return <DesktopAuthFlow query={query} callbackError={callbackError} />;
}

function InvalidLink() {
  return (
    <AccountShell intro={DESKTOP_COPY.invalid}>
      <p className="y-account-sent-body">{DESKTOP_STRINGS.invalidBody}</p>
      <p className="y-account-note">{DESKTOP_STRINGS.invalidHint}</p>
      <div className="y-account-note">
        <a href="/login">{DESKTOP_STRINGS.login}</a>
      </div>
    </AccountShell>
  );
}

function DesktopAuthFlow({
  query,
  callbackError,
}: {
  query: DesktopQuery;
  callbackError?: string;
}) {
  const { data: session, isPending } = authClient.useSession();
  const [code, setCode] = useState<string | null>(() => grantedCode(query));

  if (code) return <Done code={code} />;

  if (isPending) {
    return (
      <AccountShell intro={DESKTOP_COPY.signin}>
        <p className="y-account-note" role="status">
          {DESKTOP_STRINGS.checking}
        </p>
      </AccountShell>
    );
  }

  if (!session) {
    return <AccountPage mode="signin" desktop={query} callbackError={callbackError} />;
  }

  return <Authorize query={query} email={session.user.email} onCode={setCode} />;
}

function Authorize({
  query,
  email,
  onCode,
}: {
  query: DesktopQuery;
  email: string;
  onCode: (code: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authorize = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const { data, error: authError } = await authClient.electron.transferUser({
        fetchOptions: { query },
      });
      const identifier = data?.electron_authorization_code;
      if (authError || !identifier) {
        setError(DESKTOP_STRINGS.authorizeFailed);
        return;
      }
      // The cookie the server just set is the source; the envelope built here is identical and
      // covers a browser that refused the cookie (for example Safari on http://localhost).
      onCode(grantedCode(query) ?? encodeDesktopCode(identifier, query.state));
    } catch {
      setError(DESKTOP_STRINGS.authorizeFailed);
    } finally {
      setPending(false);
    }
  };

  const switchAccount = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      // Ends the browser's session only. The sign-in state then renders again, query intact.
      await authClient.signOut();
    } catch {
      setError(DESKTOP_STRINGS.authorizeFailed);
    } finally {
      setPending(false);
    }
  };

  return (
    <AccountShell intro={DESKTOP_COPY.authorize}>
      {error ? (
        <p className="y-account-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="y-account-form">
        <button
          type="button"
          className="y-account-submit"
          onClick={() => void authorize()}
          disabled={pending}
        >
          {DESKTOP_STRINGS.continueAs(email)}
        </button>
        <button
          type="button"
          className="y-account-social-btn"
          onClick={() => void switchAccount()}
          disabled={pending}
        >
          {DESKTOP_STRINGS.switchAccount}
        </button>
      </div>
    </AccountShell>
  );
}

function Done({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // The plugin's helper: polls for the cookie, clears it, then opens `yui://auth/callback`.
    // Without the cookie (a browser that refused it) the same link is opened directly.
    if (authClient.electron.getAuthorizationCode()) {
      const id = authClient.ensureElectronRedirect();
      return () => clearInterval(id);
    }
    window.location.replace(desktopCallbackUrl(code));
    return undefined;
  }, [code]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // Clipboard blocked: the code is selectable text, so nothing is lost.
    }
  };

  return (
    <AccountShell intro={DESKTOP_COPY.done}>
      <div className="y-account-sent" role="status">
        <div className="y-account-sent-title">
          <Check size={16} aria-hidden="true" />
          {DESKTOP_STRINGS.doneTitle}
        </div>
        <div className="y-account-sent-body">{DESKTOP_STRINGS.codeHint}</div>
        <div className="y-account-sent-body">
          <span data-testid="desktop-code" aria-label={DESKTOP_STRINGS.codeLabel}>
            {code}
          </span>
        </div>
        <div className="y-account-sent-actions">
          <button type="button" onClick={() => void copy()}>
            {copied ? DESKTOP_STRINGS.copied : DESKTOP_STRINGS.copy}
          </button>
        </div>
      </div>
      <div className="y-account-note">
        <a href="/dashboard">{DESKTOP_STRINGS.dashboard}</a>
      </div>
    </AccountShell>
  );
}
