import type { AccountSnapshot, AccountWebTarget } from "@shared/types";

/**
 * The port the rest of main talks to for the Yui account
 * (docs/adr/0051-desktop-account-via-browser-sign-in.md §3,
 * docs/adr/0059-desktop-sign-in-uses-better-auth-electron.md).
 *
 * `YuiAccountAdapter` is the only implementation. The IPC layer and the
 * renderer know nothing about how it signs in; tests fake this interface.
 * The session token never appears on it: callers only ever get a snapshot.
 */
export interface AccountService {
  get(): AccountSnapshot;
  /** Opens the browser on askyui.app and waits for the deep link or a pasted code. */
  startSignIn(): Promise<AccountSnapshot>;
  /**
   * Signs in with the code the browser page shows (the paste path). Never
   * rejects for a bad code: signed out, it ends as `signed-out` with
   * `lastFailure`; already signed in, the snapshot stays as it was.
   */
  useCode(value: string): Promise<AccountSnapshot>;
  /** Handles the value of `yui://auth/callback#token=<value>`. */
  handleCallback(value: string): Promise<AccountSnapshot>;
  cancelSignIn(): AccountSnapshot;
  signOut(): Promise<AccountSnapshot>;
  /**
   * Re-reads the session and plan from the server. A no-op when signed out or
   * when the last read was less than `minIntervalMs` ago. Offline keeps the last
   * good snapshot; only a rejected session signs the person out.
   */
  refresh(options?: { minIntervalMs?: number }): Promise<void>;
  /** Opens an askyui.app page; money only ever moves there. */
  openWeb(target: AccountWebTarget): void;
  /** Calls `listener` on every snapshot change. Returns the unsubscribe function. */
  onChange(listener: (snapshot: AccountSnapshot) => void): () => void;
}

/** Every web target, as a `Record` so a new target fails to compile until listed here. */
const WEB_TARGETS: Record<AccountWebTarget, true> = {
  "upgrade-cloud": true,
  manage: true,
};

export function isAccountWebTarget(value: unknown): value is AccountWebTarget {
  return typeof value === "string" && Object.hasOwn(WEB_TARGETS, value);
}

/** The askyui.app path each target opens (`apps/web/src/routes/dashboard/`). */
export const WEB_TARGET_PATHS: Record<AccountWebTarget, string> = {
  "upgrade-cloud": "/dashboard/plan",
  manage: "/dashboard/billing",
};
