/**
 * The Yui account as the desktop sees it (business docs:
 * `business/desktop-sign-in-and-entitlements.mdx`). Sign-in always happens
 * in the browser on askyui.app; the desktop never shows a password or a card
 * field. The account is optional (ADR-0093): launching, Home, Settings,
 * History and export work without one, while free sessions (ADR-0095) gate
 * asking Yui after the 3 local sessions and offer sign-in for 5 more.
 *
 * Everything here is real data from the server (ADR-0059). The session token
 * that proves it never appears in this file: main keeps it, the renderer only
 * ever sees a snapshot.
 */

/** Why the last sign-in attempt ended without an account. */
export type AccountSignInFailure =
  /** The browser never came back before the wait ran out. */
  | "no-response"
  /** askyui.app could not be reached when the code was exchanged. */
  | "offline"
  /** The pasted code (or the link) was rejected: expired, already used, or not a code at all. */
  | "invalid-code"
  /** The code belongs to a sign-in this run of the app never started (an old link, another launch). */
  | "not-started-here"
  /** This build does not know the web address to sign in at (`MAIN_VITE_WEB_URL` was unset when it was built). */
  | "not-configured"
  /** The exchange failed in a way none of the above explains. */
  | "unknown";

export interface AccountUser {
  email: string;
  name: string | null;
}

/** The plan the person picked on askyui.app (`GET /api/v1/account`). */
export interface AccountPlan {
  kind: "license" | "cloud";
  status: "trial" | "active" | "canceled";
  /** Epoch ms the web trial ends, `null` until it starts. */
  trialEndsAt: number | null;
}

/** The Cloud question trial / monthly allowance, counted per question. */
export type CloudEntitlement =
  /**
   * What the app can say today: the server stores the plan but does not count
   * questions yet (ADR-0053; the gateway is not built). No number exists, so
   * none is shown or invented.
   */
  | { status: "untracked" }
  /**
   * Counted statuses. Nothing in main produces these until the gateway counts
   * questions; the UI for them is kept (designed, tested) for that day.
   */
  | {
      status: "none" | "trial" | "trial-used" | "active";
      questionsLeft: number;
      /** 30 on the trial, the monthly allowance on a subscription. */
      questionsIncluded: number;
      /** Epoch ms of the next renewal, `null` outside a subscription. */
      renewsAt: number | null;
    };

export interface AccountEntitlements {
  /** `null` when the person has not picked a plan on askyui.app yet, or it could not be read. */
  plan: AccountPlan | null;
  cloud: CloudEntitlement;
}

export type AccountState =
  | { status: "signed-out"; lastFailure: AccountSignInFailure | null }
  /** The browser was opened on askyui.app; main waits for the deep link or a pasted code. Epoch ms. */
  | { status: "waiting-browser"; expiresAt: number }
  | { status: "signed-in"; user: AccountUser; entitlements: AccountEntitlements };

export interface AccountSnapshot {
  state: AccountState;
  /**
   * `false` when this Mac cannot encrypt the session (Electron `safeStorage` is
   * unavailable): it is kept in memory only and lost on quit. The UI says so.
   */
  canKeepSignIn: boolean;
}

/** Pages on askyui.app the desktop can open; money only ever moves there. */
export type AccountWebTarget = "upgrade-cloud" | "manage";
