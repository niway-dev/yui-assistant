/**
 * Free sessions before a license (ADR-0095): the pure access policy and the
 * ledger shape shared by the desktop app and the API. No Node, no clock, no
 * randomness: the caller supplies the ledger, the account snapshot, the
 * session and, when an account is charged, the claim id.
 */

export const LOCAL_FREE_SESSIONS = 3;
export const ACCOUNT_FREE_SESSIONS = 5;

export type FreeSessionsRefusal = "sign-in-required" | "trial-exhausted";
export type TrialEnforcement = "soft" | "hard";

export interface AccountTrial {
  included: typeof ACCOUNT_FREE_SESSIONS;
  claimIds: string[];
  enforcement: TrialEnforcement;
}

/**
 * Reads the `trial` field of `GET /api/v1/account` and the body of
 * `POST /api/v1/account/trial/claims`. An unrecognized shape is `null`, never
 * a half-parsed trial: the policy then treats the trial as unread rather than
 * inventing a count or an enforcement.
 */
export function parseAccountTrial(value: unknown): AccountTrial | null {
  if (typeof value !== "object" || value === null) return null;
  const trial = value as Record<string, unknown>;
  if (trial.included !== ACCOUNT_FREE_SESSIONS) return null;
  if (!Array.isArray(trial.claimIds)) return null;
  const claimIds: string[] = [];
  const seen = new Set<string>();
  for (const claimId of trial.claimIds) {
    if (typeof claimId !== "string" || claimId.length === 0) return null;
    if (!seen.has(claimId)) {
      seen.add(claimId);
      claimIds.push(claimId);
    }
  }
  if (trial.enforcement !== "soft" && trial.enforcement !== "hard") return null;
  return { included: ACCOUNT_FREE_SESSIONS, claimIds, enforcement: trial.enforcement };
}

export type LedgerEntry =
  | { sessionId: string; to: "local" }
  | {
      sessionId: string;
      to: "account";
      origin: string;
      accountId: string;
      claimId: string;
      sent: boolean;
    };

export interface FreeSessionsLedger {
  version: 1;
  introducedAt: number;
  entries: LedgerEntry[];
}

/** The pool a session is charged to when it first delivers a result. */
export type ChargeTarget = { to: "local" } | { to: "account"; origin: string; accountId: string };

/**
 * The signed-in account as far as the policy knows it. `accountId` and `trial`
 * are `null` until the app has read them; `account` itself is `null` when
 * signed out.
 */
export interface FreeSessionsAccount {
  origin: string;
  accountId: string | null;
  trial: AccountTrial | null;
}

export interface AccessInput {
  sessionId: string;
  sessionStartedAt: number;
  ledger: FreeSessionsLedger;
  account: FreeSessionsAccount | null;
  canSignIn: boolean;
  hasLicense: boolean;
}

export type AccessDecision =
  | { allowed: true; charge: ChargeTarget | null; exhausted: boolean }
  | { allowed: false; refusal: FreeSessionsRefusal };

/**
 * Decides whether Yui may be asked in a session and which pool it spends, in the order
 * ADR-0095 fixes: no way to sign in, a session older than the ledger, a
 * session already charged, a license, the 3 local sessions, sign-in, an
 * unread account, the remaining account trial, and finally the server's
 * enforcement when the trial is spent.
 */
export function decideAccess(input: AccessInput): AccessDecision {
  const { sessionId, sessionStartedAt, ledger, account, canSignIn, hasLicense } = input;
  const allow = (charge: ChargeTarget | null = null, exhausted = false): AccessDecision => ({
    allowed: true,
    charge,
    exhausted,
  });

  if (!canSignIn) return allow();
  if (sessionStartedAt < ledger.introducedAt) return allow();
  if (ledger.entries.some((entry) => entry.sessionId === sessionId)) return allow();
  if (hasLicense) return allow();

  const localCount = ledger.entries.filter((entry) => entry.to === "local").length;
  if (localCount < LOCAL_FREE_SESSIONS) return allow({ to: "local" });

  if (account === null) return { allowed: false, refusal: "sign-in-required" };

  if (account.accountId === null || account.trial === null) {
    return allow(
      account.accountId === null
        ? null
        : { to: "account", origin: account.origin, accountId: account.accountId },
    );
  }

  const target: ChargeTarget = {
    to: "account",
    origin: account.origin,
    accountId: account.accountId,
  };
  const claimed = new Set([
    ...account.trial.claimIds,
    ...unsentClaimIds(ledger, account.origin, account.accountId),
  ]);
  if (claimed.size < ACCOUNT_FREE_SESSIONS) return allow(target);

  return account.trial.enforcement === "soft"
    ? allow(null, true)
    : { allowed: false, refusal: "trial-exhausted" };
}

/**
 * Adds one ledger entry for `sessionId`. Charging the same session again does
 * nothing: the first charge is kept and the input ledger is returned.
 */
export function charge(
  ledger: FreeSessionsLedger,
  target: ChargeTarget,
  sessionId: string,
  claimId: string,
): FreeSessionsLedger {
  if (ledger.entries.some((entry) => entry.sessionId === sessionId)) return ledger;
  const entry: LedgerEntry =
    target.to === "local"
      ? { sessionId, to: "local" }
      : {
          sessionId,
          to: "account",
          origin: target.origin,
          accountId: target.accountId,
          claimId,
          sent: false,
        };
  return { ...ledger, entries: [...ledger.entries, entry] };
}

function unsentClaimIds(ledger: FreeSessionsLedger, origin: string, accountId: string): string[] {
  return ledger.entries
    .filter(
      (entry): entry is Extract<LedgerEntry, { to: "account" }> =>
        entry.to === "account" &&
        entry.origin === origin &&
        entry.accountId === accountId &&
        !entry.sent,
    )
    .map((entry) => entry.claimId);
}
