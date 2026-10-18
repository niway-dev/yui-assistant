import type { AccountDemoOutcome, AccountSnapshot, AccountWebTarget } from "@shared/types";

/**
 * The port the rest of main talks to for the Yui account
 * (docs/adr/0051-desktop-account-via-browser-sign-in.md).
 *
 * Today only `SimulatedAccountAdapter` implements it. The real adapter (PKCE
 * sign-in in the browser, a `yui://auth/callback` deep link, the device-code
 * fallback) needs server endpoints that do not exist yet, and will keep its
 * session in the macOS Keychain via `safeStorage`. It will implement this same
 * interface, so the IPC layer and the renderer do not change.
 */
export interface AccountService {
  /** `true` when no account is really contacted; mirrored into every snapshot. */
  readonly simulated: boolean;
  get(): AccountSnapshot;
  /** Opens the browser on askyui.app and waits for the result. */
  startSignIn(): AccountSnapshot;
  /** Switches to (or refreshes) the device-code fallback. */
  useCode(): AccountSnapshot;
  cancelSignIn(): AccountSnapshot;
  signOut(): AccountSnapshot;
  /** Opens a askyui.app page; money only ever moves there. */
  openWeb(target: AccountWebTarget): void;
  /** Forces an outcome. Only a simulated service offers it. */
  demo?(outcome: AccountDemoOutcome): AccountSnapshot;
  /** Calls `listener` on every snapshot change. Returns the unsubscribe function. */
  onChange(listener: (snapshot: AccountSnapshot) => void): () => void;
}

/** Every web target, as a `Record` so a new target fails to compile until listed here. */
const WEB_TARGETS: Record<AccountWebTarget, true> = {
  "upgrade-cloud": true,
  "upgrade-pro": true,
  "top-up": true,
  manage: true,
};
const DEMO_OUTCOMES: Record<AccountDemoOutcome, true> = {
  authorize: true,
  "authorize-trial-used": true,
  "cancel-on-web": true,
  "no-response": true,
  offline: true,
  "use-one-question": true,
  "use-up-trial": true,
};

export function isAccountWebTarget(value: unknown): value is AccountWebTarget {
  return typeof value === "string" && Object.hasOwn(WEB_TARGETS, value);
}

export function isAccountDemoOutcome(value: unknown): value is AccountDemoOutcome {
  return typeof value === "string" && Object.hasOwn(DEMO_OUTCOMES, value);
}
