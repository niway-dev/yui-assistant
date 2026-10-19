/** Copy for the login page (English only; the landing's locale catalog does not cover it yet). */

export type AccountMode = "signup" | "signin";

export interface ModeCopy {
  eyebrow: string;
  title: string;
  titleItalic: string;
  lead: string;
  points: string[];
  submitLabel: string;
}

/**
 * Follows "Web 3 Login.dc.html". Sign up asks for no plan: the account comes
 * first and the plan is chosen afterwards. The design's sign-up copy still
 * names a 14-day trial and a License plan, both superseded by ADR-0053, so
 * those lines say what the landing's pricing says instead.
 */
export const MODE_COPY: Record<AccountMode, ModeCopy> = {
  signup: {
    eyebrow: "CREATE YOUR ACCOUNT",
    title: "One account.",
    titleItalic: "Every call after.",
    lead: "Your account holds your Macs and billing. Local and your own AI are free; Yui Cloud starts with 30 free questions. Everything Yui hears stays on your Mac — the account never sees a transcript.",
    points: [
      "No card to start",
      "Pick how Yui answers after signing in",
      "Google, GitHub, Apple or a magic link — no password",
    ],
    submitLabel: "Create account",
  },
  signin: {
    eyebrow: "WELCOME BACK",
    title: "Sign in to",
    titleItalic: "your account.",
    lead: "Manage your plan, activate a new Mac or update billing. Your Macs stay signed in; this is only for the account.",
    points: [
      "Google, GitHub, Apple or a magic link — no password",
      "Sessions on this site expire after 30 days",
      "Your Macs never need to sign in again",
    ],
    submitLabel: "Send sign-in link",
  },
};

/**
 * Messages for the `?error=` code better-auth appends when it sends a failed
 * sign-in back to `/login` (a cancelled Google or Apple consent, an expired or
 * used magic link). The code comes from the URL, so it is only ever a lookup
 * key: an unknown code gets the generic message and is never shown.
 */
const CALLBACK_ERRORS: Record<string, string> = {
  access_denied: "Sign-in was cancelled. Try again, or use another option.",
  // Better Auth 1.7 sends INVALID_TOKEN for an expired, already-used and unknown magic link alike
  // (it no longer sends EXPIRED_TOKEN), so this one message has to cover all three.
  INVALID_TOKEN:
    "That sign-in link has expired, was already used or isn’t valid. Send yourself a new one.",
  // A provider sign-in that would join an existing account, refused because the provider or the
  // account does not vouch for the email (better-auth's linking rules, ADR-0058).
  account_not_linked:
    "We couldn’t connect that sign-in to your Yui account. Use the method you signed up with.",
  unable_to_link_account:
    "We couldn’t connect that sign-in to your Yui account. Use the method you signed up with.",
  account_already_linked_to_different_user:
    "That account is already connected to a different Yui account.",
  email_does_not_match: "That account uses a different email address. Try another option.",
  // The OAuth round trip expired, or was started in another browser or tab (better-auth 1.7.11's
  // state error codes).
  state_invalid: "That sign-in expired. Please try again.",
  state_mismatch: "That sign-in expired. Please try again.",
  state_not_found: "That sign-in expired. Please try again.",
  state_security_mismatch: "That sign-in expired. Please try again.",
};

export const CALLBACK_ERROR_FALLBACK = "Sign-in didn’t finish. Please try again.";

export function callbackErrorMessage(code: string): string {
  return Object.hasOwn(CALLBACK_ERRORS, code) ? CALLBACK_ERRORS[code]! : CALLBACK_ERROR_FALLBACK;
}
