import { useState, type FormEvent } from "react";
import { Github, Mail, MailCheck } from "lucide-react";
import { authClient } from "@/lib/auth/auth-client";
import { desktopAuthPath, desktopDonePath, type DesktopQuery } from "@/lib/auth/desktop-auth";
import { PRIVACY_PATH, TERMS_PATH } from "@/components/legal/legal-facts";
import { AccountShell } from "./account-shell";
import { callbackErrorMessage, DESKTOP_COPY, MODE_COPY, type AccountMode } from "./copy";

const EMAIL_RE = /.+@.+\..+/;
const GENERIC_ERROR = "Something went wrong. Please try again.";

const PROVIDER_LABEL = { apple: "Apple", github: "GitHub", google: "Google" } as const;
type SocialProvider = keyof typeof PROVIDER_LABEL;

/**
 * The social buttons the page shows, in order. Only Google has production credentials; Apple
 * and GitHub stay wired (their buttons, icons and tests) and return by adding them here once
 * their secrets are set on the API Worker.
 */
const ENABLED_SOCIAL_PROVIDERS: readonly SocialProvider[] = ["google"];

function errorMessage(error: { message?: string } | null | undefined): string {
  return error?.message ? error.message : GENERIC_ERROR;
}

/**
 * Where better-auth sends a sign-in that fails after leaving this page: a
 * cancelled Google or Apple consent, or an expired or used magic link. It
 * appends `?error=<code>`; keeping `mode` and `next` lets a retry land where
 * the first attempt meant to.
 */
function errorCallbackURL(mode: AccountMode, next: string | undefined): string {
  const search = new URLSearchParams();
  if (mode === "signup") search.set("mode", "signup");
  if (next) search.set("next", next);
  const query = search.toString();
  return query ? `/login?${query}` : "/login";
}

/**
 * Login page (sign up / sign in), implementing "Web 3 Login.dc.html".
 * Passwordless: email magic link, or Apple / Google. Sign up asks for no
 * plan; both modes land on `next`, or on `/dashboard`, where the plan is
 * picked. Stays on one route; `mode` is owned by the caller so it can live in
 * the URL. A sign-in that failed elsewhere comes back with `callbackError`.
 *
 * With `desktop` (the Yui app opened `/auth/desktop`) it is the same page, one mode, and every
 * sign-in method carries the app's query so the server issues the app's code (ADR-0059): on the
 * sign-in request itself, because the electron plugin reads it there. Success lands on
 * `/auth/desktop/done`; a failure comes back to `/auth/desktop` with the query intact.
 */
export function AccountPage({
  mode,
  next,
  callbackError,
  desktop,
  onModeChange,
}: {
  mode: AccountMode;
  /** Validated same-origin path to land on after signing in. */
  next?: string;
  /** The `?error=` code better-auth sent back with a failed sign-in. */
  callbackError?: string;
  /** The Yui app's query, when this page was opened by the app. */
  desktop?: DesktopQuery;
  onModeChange?: (mode: AccountMode) => void;
}) {
  const [email, setEmail] = useState("");
  // Google is the main way in; the email form opens on request.
  const [emailOpen, setEmailOpen] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(() =>
    callbackError ? callbackErrorMessage(callbackError) : null,
  );

  const copy = desktop ? DESKTOP_COPY.signin : MODE_COPY[mode];
  const signup = mode === "signup";
  const emailValid = EMAIL_RE.test(email.trim());
  // A successful desktop sign-in lands on the done page (never on `/dashboard`), which hands the
  // code to the app. The query rides along only so that page can tell whose code it is reading.
  const callbackURL = desktop ? desktopDonePath(desktop) : (next ?? "/dashboard");
  // A failed desktop sign-in comes back to the desktop page, not `/login`, so a retry keeps the app's query.
  const onError = desktop ? desktopAuthPath(desktop) : errorCallbackURL(mode, next);
  const desktopFetchOptions = desktop ? { fetchOptions: { query: desktop } } : {};

  const switchMode = (target: AccountMode) => {
    setSentTo(null);
    setError(null);
    onModeChange?.(target);
  };

  const sendLink = async (event: FormEvent) => {
    event.preventDefault();
    if (!emailValid || pending) return;
    const address = email.trim();
    setPending(true);
    setError(null);
    try {
      const { error: authError } = await authClient.signIn.magicLink({
        email: address,
        callbackURL,
        errorCallbackURL: onError,
        ...desktopFetchOptions,
      });
      if (authError) setError(errorMessage(authError));
      else setSentTo(address);
    } catch {
      setError(GENERIC_ERROR);
    } finally {
      setPending(false);
    }
  };

  const social = async (provider: SocialProvider) => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const { error: authError } = await authClient.signIn.social({
        provider,
        callbackURL,
        errorCallbackURL: onError,
        ...desktopFetchOptions,
      });
      if (authError?.code === "PROVIDER_NOT_FOUND") {
        // The server has no credentials for this provider (see .env.example).
        setError(
          `Sign-in with ${PROVIDER_LABEL[provider]} isn’t set up yet. Use your email instead.`,
        );
      } else if (authError) setError(errorMessage(authError));
    } catch {
      setError(GENERIC_ERROR);
    } finally {
      setPending(false);
    }
  };

  return (
    <AccountShell intro={copy}>
      {desktop ? null : (
        <div className="y-account-tabs" role="group" aria-label="Account mode">
          <button
            type="button"
            aria-pressed={signup}
            className="y-account-tab"
            onClick={() => switchMode("signup")}
          >
            Create account
          </button>
          <button
            type="button"
            aria-pressed={!signup}
            className="y-account-tab"
            onClick={() => switchMode("signin")}
          >
            Sign in
          </button>
        </div>
      )}

      <div className="y-account-social">
        {ENABLED_SOCIAL_PROVIDERS.map((provider) => (
          <button
            key={provider}
            type="button"
            className={
              provider === "google"
                ? "y-account-social-btn y-account-social-btn--primary"
                : "y-account-social-btn"
            }
            onClick={() => void social(provider)}
            disabled={pending}
          >
            <ProviderIcon provider={provider} />
            Continue with {PROVIDER_LABEL[provider]}
          </button>
        ))}
        {emailOpen ? null : (
          <button
            type="button"
            className="y-account-social-btn"
            onClick={() => setEmailOpen(true)}
            disabled={pending}
          >
            <Mail size={16} aria-hidden="true" />
            Continue with email
          </button>
        )}
      </div>

      {error ? (
        <p className="y-account-error" role="alert">
          {error}
        </p>
      ) : null}

      {!emailOpen ? null : sentTo === null ? (
        <>
          <div className="y-account-divider">or with email</div>
          <form className="y-account-form" onSubmit={sendLink} noValidate>
            <input
              type="email"
              name="email"
              autoComplete="email"
              aria-label="Email address"
              placeholder="you@company.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="y-account-input"
              autoFocus
            />
            <button type="submit" className="y-account-submit" disabled={!emailValid || pending}>
              {copy.submitLabel}
            </button>
            <div className="y-account-note">We’ll email you a link. No password to remember.</div>
          </form>
        </>
      ) : (
        <div className="y-account-sent" role="status">
          <div className="y-account-sent-title">
            <MailCheck size={16} aria-hidden="true" />
            Check your inbox
          </div>
          <div className="y-account-sent-body">
            We sent a sign-in link to <span>{sentTo}</span>. It works for 15 minutes, on this
            device.
          </div>
          <div className="y-account-sent-actions">
            <button
              type="button"
              onClick={() => {
                setSentTo(null);
                setEmail("");
              }}
            >
              Use another email
            </button>
          </div>
        </div>
      )}

      {/* Covers every method on the card, so it stays visible after a link is sent. The
          documents open in a new tab so the form keeps what was typed. */}
      <p className="y-account-note y-account-legal">
        By continuing with Google or email you accept the{" "}
        <a href={TERMS_PATH} target="_blank" rel="noopener">
          Terms of Service
        </a>{" "}
        and the{" "}
        <a href={PRIVACY_PATH} target="_blank" rel="noopener">
          Privacy Policy
        </a>
        .
      </p>
    </AccountShell>
  );
}

function ProviderIcon({ provider }: { provider: SocialProvider }) {
  if (provider === "google") return <GoogleIcon />;
  if (provider === "apple") return <AppleIcon />;
  return <Github size={16} aria-hidden="true" />;
}

function AppleIcon() {
  // lucide-react has no brand icons; the Apple mark is inlined.
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.37 1.43c0 1.14-.46 2.22-1.2 3-.78.84-2.05 1.5-3.1 1.41-.13-1.1.4-2.24 1.13-3 .8-.85 2.16-1.47 3.17-1.41ZM20.5 17.1c-.55 1.27-.82 1.84-1.53 2.96-1 1.56-2.4 3.5-4.13 3.51-1.54.02-1.94-1-4.03-.99-2.09 0-2.53 1.01-4.07 1-1.73-.02-3.05-1.77-4.05-3.33C-.12 16.2-.4 11.1 1.3 8.5c1.2-1.84 3.1-2.92 4.88-2.92 1.81 0 2.95 1 4.45 1 1.45 0 2.33-1 4.43-1 1.58 0 3.26.86 4.46 2.35-3.92 2.15-3.28 7.74.98 9.17Z" />
    </svg>
  );
}

function GoogleIcon() {
  // lucide-react has no brand icons; the standard four-colour Google "G" is inlined.
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65Z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19Z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"
      />
    </svg>
  );
}
