/**
 * The Yui account as the desktop sees it (business docs:
 * `business/desktop-sign-in-and-entitlements.mdx`). Sign-in always happens
 * in the browser on askyui.app; the desktop never shows a password or a card
 * field. One account covers the Cloud trial, the Cloud subscription and the
 * Pro licence. Local and own-key modes never need an account.
 *
 * Until the server side ships, main runs a simulated adapter and every
 * snapshot says so (`simulated: true`), so the UI can label it.
 */

/** Why the last sign-in attempt ended without an account. */
export type AccountSignInFailure =
  /** The person pressed "Not me" or cancelled on the web. */
  | "cancelled"
  /** The device code lived its 10 minutes without being entered. */
  | "code-expired"
  /** The browser never came back before the wait ran out. */
  | "no-response"
  /** askyui.app could not be reached. */
  | "offline";

export interface AccountUser {
  email: string;
  name: string | null;
}

export type CloudEntitlementStatus =
  /** Never started a trial. */
  | "none"
  /** The 30 free questions, no card. */
  | "trial"
  /** The free questions are used up and no subscription is active. */
  | "trial-used"
  /** Paying Cloud subscription. */
  | "active";

export interface AccountEntitlements {
  cloud: {
    status: CloudEntitlementStatus;
    questionsLeft: number;
    /** 30 on the trial, the monthly allowance on a subscription. */
    questionsIncluded: number;
    /** Epoch ms of the next renewal, `null` outside a subscription. */
    renewsAt: number | null;
  };
  /** The one-time Pro licence (thread memory across calls). */
  pro: boolean;
}

export type AccountState =
  | { status: "signed-out"; lastFailure: AccountSignInFailure | null }
  /** The browser was opened on askyui.app; main waits for the deep link. Epoch ms. */
  | { status: "waiting-browser"; expiresAt: number }
  /** Fallback when the deep link fails: the person types `code` at `verificationUrl`. Epoch ms. */
  | { status: "device-code"; code: string; verificationUrl: string; expiresAt: number }
  | { status: "signed-in"; user: AccountUser; entitlements: AccountEntitlements };

export interface AccountSnapshot {
  state: AccountState;
  /** `true` while main runs the simulated adapter: no network call is made. */
  simulated: boolean;
}

/** Pages on askyui.app the desktop can open; money only ever moves there. */
export type AccountWebTarget = "upgrade-cloud" | "upgrade-pro" | "top-up" | "manage";

/** Outcomes the simulated adapter can be told to produce (the design's "Demo:" buttons). */
export type AccountDemoOutcome =
  | "authorize"
  | "authorize-trial-used"
  | "cancel-on-web"
  | "no-response"
  | "offline"
  | "use-one-question"
  | "use-up-trial";
