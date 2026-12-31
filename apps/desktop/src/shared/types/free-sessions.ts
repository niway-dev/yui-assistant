/**
 * Free sessions before a license (ADR-0095). Main owns the ledger and the
 * account trial; the renderer only sees counts and the state the next Ask,
 * recap or History action would meet. No claim id, account id or token ever
 * crosses this contract.
 */
import type {
  AccountTrial,
  FreeSessionsRefusal,
  TrialEnforcement,
} from "@invisible-assistant/overlay-core/free-sessions";

export type { AccountTrial, FreeSessionsRefusal, TrialEnforcement };

export type FreeSessionsNext = "open" | "sign-in-required" | "trial-exhausted" | "soft-exhausted";

export interface FreeSessionsCount {
  used: number;
  included: number;
}

export interface FreeSessionsView {
  local: FreeSessionsCount;
  /** `null` while signed out, or while the signed-in account's id or trial was never read. */
  account: FreeSessionsCount | null;
  enforcement: TrialEnforcement;
  next: FreeSessionsNext;
  /** `false` for a build with no web origin: it cannot sign in, so the renderer shows no counts, card or gate. */
  canSignIn: boolean;
}

/**
 * Plain fallback text for the existing refused-row UI until a screen picks
 * its localized copy by `code` (never by matching this text).
 */
export const FREE_SESSIONS_REFUSAL_MESSAGES: Record<FreeSessionsRefusal, string> = {
  "sign-in-required": "Sign in to get 5 more free sessions.",
  "trial-exhausted": "Your free sessions are used up.",
};
