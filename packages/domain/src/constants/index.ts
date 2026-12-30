/**
 * Domain-wide constants.
 */

/** Plan kinds sold on Yui's website. `license` = your own models or keys; `cloud` = models included. */
export const PLAN_KINDS = ["license", "cloud"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

/** `trial` until the trial ends, `active` once paid, `canceled` after the user cancels. */
export const PLAN_STATUSES = ["trial", "active", "canceled"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/**
 * Monthly-equivalent price in USD per plan kind. Plans are billed yearly; billing itself
 * (Paddle) is not implemented yet — see docs/adr/0046-website-accounts-on-better-auth-and-neon.md.
 */
export const PLAN_PRICE_MONTHLY_USD: Record<PlanKind, number> = {
  license: 8,
  cloud: 24,
};

/**
 * Plan selection, switching and cancelling stay closed until billing is live (ADR 0075
 * decision 8, ADR 0052). Flip to `true` when the Polar checkout exists, with the notice
 * and effective date decision 8 requires.
 */
export const PLAN_SELECTION_OPEN = false;

/** Price of one extra Mac seat on top of the included ones (not sellable yet: no billing). */
export const EXTRA_SEAT_PRICE_MONTHLY_USD = 4;

/** Macs every plan includes. A constant until seats become purchasable. */
export const INCLUDED_SEATS = 2;

/** Free sessions an account can claim across all its Macs (ADR-0095). */
export const ACCOUNT_FREE_SESSIONS = 5;

export const TRIAL_ENFORCEMENTS = ["soft", "hard"] as const;
export type TrialEnforcement = (typeof TRIAL_ENFORCEMENTS)[number];

/**
 * What happens after an account's 5 free sessions are spent. `soft` keeps answering
 * and shows a notice; flip to `hard` only when a license can be bought (ADR-0095).
 */
export const TRIAL_ENFORCEMENT: TrialEnforcement = "soft";

/** Length of the free trial. It starts on the first Mac activation, not at sign-up. */
export const TRIAL_DAYS = 14;

/** A Mac that has not checked in for longer than this is shown as offline. */
export const DEVICE_OFFLINE_AFTER_HOURS = 24;

/** How long a Mac keeps working between checks before it expires. */
export const DEVICE_OFFLINE_GRACE_DAYS = 14;
