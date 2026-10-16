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

/** Price of one extra Mac seat on top of the included ones (not sellable yet: no billing). */
export const EXTRA_SEAT_PRICE_MONTHLY_USD = 4;

/** Macs every plan includes. A constant until seats become purchasable. */
export const INCLUDED_SEATS = 2;

/** Length of the free trial. It starts on the first Mac activation, not at sign-up. */
export const TRIAL_DAYS = 14;

/** A Mac that has not checked in for longer than this is shown as offline. */
export const DEVICE_OFFLINE_AFTER_HOURS = 24;

/** How long a Mac keeps working between checks before it expires. */
export const DEVICE_OFFLINE_GRACE_DAYS = 14;
