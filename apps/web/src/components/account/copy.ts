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
 * first and the plan is chosen afterwards. The design's sign-up copy names a
 * 14-day trial, which nothing implements, so the lead says what the landing's
 * pricing says instead: 3 free sessions without an account, 5 more with one,
 * then free until licenses open (ADR-0095).
 */
export const MODE_COPY: Record<AccountMode, ModeCopy> = {
  signup: {
    eyebrow: "CREATE YOUR ACCOUNT",
    title: "One account.",
    titleItalic: "Every call after.",
    lead: "Your account holds your Macs and billing. Yui gives you 3 free sessions without an account, then 5 more when you sign in; after that, Yui stays free until licenses open. Everything Yui hears stays on your Mac — the account never sees a transcript.",
    points: [
      "No card to start",
      "Pick how Yui answers after signing in",
      "Google or a link by email — no password",
    ],
    submitLabel: "Create account",
  },
  signin: {
    eyebrow: "WELCOME BACK",
    title: "Sign in to",
    titleItalic: "your account.",
    lead: "Manage your plan, activate a new Mac or update billing. Your Macs stay signed in; this is only for the account.",
    points: [
      "Google or a link by email — no password",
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

/** The left-hand column of an account page: eyebrow, two-part title, lead and short points. */
export interface IntroCopy {
  eyebrow: string;
  title: string;
  titleItalic: string;
  lead: string;
  points: readonly string[];
}

/**
 * Copy for `/auth/desktop`, the page the Yui app opens in the browser (ADR-0059). Same shape as
 * `MODE_COPY` so the same page layout renders it.
 */
export const DESKTOP_COPY = {
  signin: {
    eyebrow: "SIGN IN TO YUI FOR MAC",
    title: "Connect your",
    titleItalic: "Mac.",
    lead: "Sign in here, then Yui on your Mac picks it up. Everything Yui hears stays on your Mac; the account never sees a transcript.",
    points: [
      "Google or a link by email — no password",
      "Your Mac gets a session of its own; this browser stays as it is",
      "Sign the Mac out any time from the app",
    ],
    submitLabel: "Send sign-in link",
  },
  authorize: {
    eyebrow: "SIGN IN TO YUI FOR MAC",
    title: "Let this Mac",
    titleItalic: "sign in.",
    lead: "You’re already signed in on the web. Continue to sign in Yui on the Mac that opened this page.",
    points: [
      "Your Mac gets a session of its own; this browser stays as it is",
      "Sign the Mac out any time from the app",
    ],
  },
  finishing: {
    eyebrow: "ONE MOMENT",
    title: "Finishing",
    titleItalic: "sign-in.",
    lead: "Yui on your Mac is about to pick this up.",
    points: [],
  },
  done: {
    eyebrow: "ALL SET",
    title: "You’re signed in",
    titleItalic: "on your Mac.",
    lead: "Yui should open on its own. Nothing more to do here.",
    points: [],
  },
  missing: {
    eyebrow: "YUI FOR MAC",
    title: "No sign-in code",
    titleItalic: "here.",
    lead: "This page hands a sign-in to the Yui app, and there is nothing to hand over. Start again from the app.",
    points: [],
  },
  invalid: {
    eyebrow: "YUI FOR MAC",
    title: "Open this page from",
    titleItalic: "the Yui app.",
    lead: "This page signs in the Yui app on your Mac, so it needs the details the app adds to the link. This link doesn’t have them.",
    points: [],
  },
} as const satisfies Record<string, IntroCopy & { submitLabel?: string }>;

export const DESKTOP_STRINGS = {
  invalidBody: "Open this page from the Yui app on your Mac.",
  invalidHint: "In the app, choose “Continue in your browser” on the welcome screen.",
  checking: "Checking your session…",
  continueAs: (email: string) => `Continue as ${email}`,
  switchAccount: "Switch account",
  authorizeFailed: "We couldn’t sign in your Mac. Please try again.",
  finishing: "Finishing sign-in…",
  returning: "Returning to Yui…",
  fallbackHint: "Yui didn’t open? Use one of these.",
  openYui: "Open Yui",
  copyCode: "Copy code",
  copied: "Copied",
  pasteHint:
    "Paste the code in the Yui app. If pasting fails, start again from the app: each sign-in code works once.",
  missingBody: "No sign-in code here — start again from the Yui app.",
  dashboard: "Go to your dashboard",
  login: "Go to sign in",
} as const;
