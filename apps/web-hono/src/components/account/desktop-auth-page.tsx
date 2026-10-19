import { useState } from "react";
import { authClient } from "@/lib/auth/auth-client";
import type { DesktopQuery } from "@/lib/auth/desktop-auth";
import { AccountPage } from "./account-page";
import { AccountShell } from "./account-shell";
import { DESKTOP_COPY, DESKTOP_STRINGS } from "./copy";

/**
 * `/auth/desktop`: the page the Yui app opens in the browser (ADR-0059).
 *
 * - No valid app query: explains where to start; signs nobody in.
 * - Signed out: the normal sign-in (Google first), carrying the app's query through every method.
 * - Signed in: "Continue as …" asks the server for a code for this Mac; "Switch account" signs the
 *   browser out and returns to the sign-in with the query intact.
 * - Every way of finishing (Continue, Google, Apple, the emailed link) ends on
 *   `/auth/desktop/done`, which hands the code to the app (`DesktopDonePage`).
 */
export function DesktopAuthPage({
  query,
  callbackError,
  onAuthorized,
}: {
  /** The app's query, or `null` when the page was opened without it. */
  query: DesktopQuery | null;
  /** The `?error=` code better-auth sent back with a failed sign-in. */
  callbackError?: string;
  /** Goes to `/auth/desktop/done` once the server has issued the code for a signed-in browser. */
  onAuthorized: () => void;
}) {
  if (!query) return <InvalidLink />;
  return (
    <DesktopAuthFlow query={query} callbackError={callbackError} onAuthorized={onAuthorized} />
  );
}

/** What `/auth/desktop*` shows when the app's query is missing or malformed. Signs nobody in. */
export function InvalidLink() {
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
  onAuthorized,
}: {
  query: DesktopQuery;
  callbackError?: string;
  onAuthorized: () => void;
}) {
  const { data: session, isPending } = authClient.useSession();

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

  return <Authorize query={query} email={session.user.email} onAuthorized={onAuthorized} />;
}

function Authorize({
  query,
  email,
  onAuthorized,
}: {
  query: DesktopQuery;
  email: string;
  onAuthorized: () => void;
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
      if (authError || !data?.electron_authorization_code) {
        setError(DESKTOP_STRINGS.authorizeFailed);
        return;
      }
      // The server set the readable cookie with this response. The done page reads it; this page
      // never rebuilds the value itself, so there is one source for what the app receives.
      onAuthorized();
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
