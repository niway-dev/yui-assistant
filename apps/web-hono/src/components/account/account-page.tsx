import { useState, type FormEvent } from "react";
import { Check, Cloud, KeyRound, MailCheck } from "lucide-react";
import { authClient } from "@/lib/auth/auth-client";
import { YuiMascot } from "@/components/landing/yui-mascot";
import { MODE_COPY, PLANS, type AccountMode, type AccountPlan } from "./copy";

const EMAIL_RE = /.+@.+\..+/;
const GENERIC_ERROR = "Something went wrong. Please try again.";

/**
 * Where a successful sign-in lands. `next` is a same-origin path already
 * validated by the route. Signing up for the dashboard applies the plan chosen
 * in the form (`/dashboard/plan?plan=<chosen>`, applied once by the plan
 * route); any other `next` is kept as is, and with no `next` the visitor lands
 * on `/dashboard`.
 */
export function dashboardCallback(mode: AccountMode, plan: AccountPlan, next?: string): string {
  const toDashboard = !next || next === "/dashboard" || next.startsWith("/dashboard/plan");
  if (mode === "signup" && toDashboard) return `/dashboard/plan?plan=${plan}`;
  return next ?? "/dashboard";
}

/** A plan pre-chosen before sign-in travels inside `next` (`/dashboard/plan?plan=license`). */
function planFromNext(next: string | undefined): AccountPlan {
  const match = next?.match(/[?&]plan=(license|cloud)\b/);
  return match ? (match[1] as AccountPlan) : "cloud";
}

function errorMessage(error: { message?: string } | null | undefined): string {
  return error?.message ? error.message : GENERIC_ERROR;
}

/**
 * Account page (sign up / sign in), implementing "Yui Account.dc.html".
 * Passwordless: email magic link, or Apple / Google. Stays on one route;
 * `mode` is owned by the caller so it can live in the URL.
 */
export function AccountPage({
  mode,
  next,
  onModeChange,
}: {
  mode: AccountMode;
  /** Validated same-origin path to land on after signing in. */
  next?: string;
  onModeChange: (mode: AccountMode) => void;
}) {
  const [plan, setPlan] = useState<AccountPlan>(() => planFromNext(next));
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copy = MODE_COPY[mode];
  const signup = mode === "signup";
  const emailValid = EMAIL_RE.test(email.trim());
  const callbackURL = dashboardCallback(mode, plan, next);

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
      });
      if (authError) setError(errorMessage(authError));
      else setSentTo(address);
    } catch {
      setError(GENERIC_ERROR);
    } finally {
      setPending(false);
    }
  };

  const social = async (provider: "apple" | "google") => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const { error: authError } = await authClient.signIn.social({ provider, callbackURL });
      if (authError) setError(errorMessage(authError));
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
        {/* TODO: the landing has no #pricing section yet; the anchor is a no-op until it does. */}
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

          {signup ? (
            <div>
              <div className="y-account-label" id="y-plan-label">
                PLAN
              </div>
              <div className="y-account-plans" role="radiogroup" aria-labelledby="y-plan-label">
                {PLANS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={plan === p.id}
                    className="y-account-plan"
                    onClick={() => setPlan(p.id)}
                  >
                    <span className="y-account-plan-head">
                      {p.id === "license" ? (
                        <KeyRound size={15} className="y-account-icon-violet" aria-hidden="true" />
                      ) : (
                        <Cloud size={15} className="y-account-icon-cyan" aria-hidden="true" />
                      )}
                      {p.name}
                    </span>
                    <span className="y-account-plan-blurb">{p.blurb}</span>
                    <span className="y-account-plan-price">
                      {p.price}
                      <span> / mo</span>
                    </span>
                  </button>
                ))}
              </div>
              <div className="y-account-note">
                Billed yearly. 14 days free, no card until the trial ends.
              </div>
            </div>
          ) : null}

          <div className="y-account-social">
            <button
              type="button"
              className="y-account-social-btn y-account-social-btn--apple"
              onClick={() => void social("apple")}
              disabled={pending}
            >
              <AppleIcon />
              Continue with Apple
            </button>
            <button
              type="button"
              className="y-account-social-btn"
              onClick={() => void social("google")}
              disabled={pending}
            >
              Continue with Google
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
              <div className="y-account-note">
                We’ll email you a link. No password to remember. By continuing you accept the{" "}
                {/* TODO: link Terms and Privacy once those pages exist. */}
                <a href="#">Terms</a> and <a href="#">Privacy</a>.
              </div>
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
