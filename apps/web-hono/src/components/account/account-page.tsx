import { useState, type FormEvent } from "react";
import { Check, Github, MailCheck } from "lucide-react";
import { authClient } from "@/lib/auth/auth-client";
import { YuiMascot } from "@/components/landing/yui-mascot";
import { PRIVACY_PATH, TERMS_PATH } from "@/components/legal/legal-facts";
import { callbackErrorMessage, MODE_COPY, type AccountMode } from "./copy";

const EMAIL_RE = /.+@.+\..+/;
const GENERIC_ERROR = "Something went wrong. Please try again.";

const PROVIDER_LABEL = { apple: "Apple", github: "GitHub", google: "Google" } as const;
type SocialProvider = keyof typeof PROVIDER_LABEL;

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
 * Passwordless: email magic link, or Google / GitHub / Apple. Sign up asks for no
 * plan; both modes land on `next`, or on `/dashboard`, where the plan is
 * picked. Stays on one route; `mode` is owned by the caller so it can live in
 * the URL. A sign-in that failed elsewhere comes back with `callbackError`.
 */
export function AccountPage({
  mode,
  next,
  callbackError,
  onModeChange,
}: {
  mode: AccountMode;
  /** Validated same-origin path to land on after signing in. */
  next?: string;
  /** The `?error=` code better-auth sent back with a failed sign-in. */
  callbackError?: string;
  onModeChange: (mode: AccountMode) => void;
}) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(() =>
    callbackError ? callbackErrorMessage(callbackError) : null,
  );

  const copy = MODE_COPY[mode];
  const signup = mode === "signup";
  const emailValid = EMAIL_RE.test(email.trim());
  const callbackURL = next ?? "/dashboard";
  const onError = errorCallbackURL(mode, next);

  const switchMode = (target: AccountMode) => {
    setSentTo(null);
    setError(null);
    onModeChange(target);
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
    <div className="y-site y-account">
      <div className="y-backdrop" aria-hidden="true" />
      <div className="y-glow" aria-hidden="true" />
      <div className="y-dots" aria-hidden="true" />

      <header className="y-account-top">
        <a className="y-brand" href="/" aria-label="Yui home">
          <YuiMascot size={24} />
          <span aria-hidden="true">Yui</span>
        </a>
        <a className="y-account-toplink" href="/#pricing">
          Pricing
        </a>
      </header>

      <main className="y-account-grid">
        <section className="y-account-intro">
          <div className="y-account-eyebrow">{copy.eyebrow}</div>
          <h1 className="y-account-title">
            {copy.title}
            <span className="y-account-title-italic">{copy.titleItalic}</span>
          </h1>
          <p className="y-account-lead">{copy.lead}</p>
          <ul className="y-account-points">
            {copy.points.map((point) => (
              <li key={point}>
                <Check size={14} aria-hidden="true" />
                {point}
              </li>
            ))}
          </ul>
        </section>

        <section className="y-account-card" aria-label="Account">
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

          <div className="y-account-social">
            <button
              type="button"
              className="y-account-social-btn y-account-social-btn--primary"
              onClick={() => void social("google")}
              disabled={pending}
            >
              <GoogleIcon />
              Continue with Google
            </button>
            <button
              type="button"
              className="y-account-social-btn"
              onClick={() => void social("github")}
              disabled={pending}
            >
              <Github size={16} aria-hidden="true" />
              Continue with GitHub
            </button>
            <button
              type="button"
              className="y-account-social-btn"
              onClick={() => void social("apple")}
              disabled={pending}
            >
              <AppleIcon />
              Continue with Apple
            </button>
          </div>

          <div className="y-account-divider">or with email</div>

          {error ? (
            <p className="y-account-error" role="alert">
              {error}
            </p>
          ) : null}

          {sentTo === null ? (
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
              />
              <button type="submit" className="y-account-submit" disabled={!emailValid || pending}>
                {copy.submitLabel}
              </button>
              <div className="y-account-note">We’ll email you a link. No password to remember.</div>
            </form>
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
            By continuing with Google, GitHub, Apple or email you accept the{" "}
            <a href={TERMS_PATH} target="_blank" rel="noopener">
              Terms of Service
            </a>{" "}
            and the{" "}
            <a href={PRIVACY_PATH} target="_blank" rel="noopener">
              Privacy Policy
            </a>
            .
          </p>
        </section>
      </main>

      <footer className="y-account-foot">
        Yui for macOS · Transcription runs on your Mac in every plan
      </footer>
    </div>
  );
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
