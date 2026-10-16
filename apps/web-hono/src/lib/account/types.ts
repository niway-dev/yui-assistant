/**
 * Account and device types used by the dashboard.
 *
 * These mirror the oRPC contract being built on `feat/account-backend`
 * (`apps/server-hono/src/contract`). The server contract is not on main yet,
 * so they are defined locally; replace them with the types inferred from the
 * contract (and drop the untyped client cast in `./api.ts`) when that branch
 * merges.
 */

export type PlanKind = "license" | "cloud";
export type PlanStatus = "trial" | "active" | "canceled";

export interface AccountUser {
  id: string;
  email: string;
  name: string | null;
}

export interface AccountPlan {
  kind: PlanKind;
  status: PlanStatus;
  /** ISO timestamp; null until the first Mac is activated. */
  trialEndsAt: string | null;
  priceMonthlyUsd: number;
}

export interface AccountSeats {
  used: number;
  included: number;
}

export interface Account {
  user: AccountUser;
  plan: AccountPlan | null;
  seats: AccountSeats;
}

export type DeviceStatus = "active" | "offline" | "expired";

export interface Device {
  id: string;
  name: string;
  osVersion: string;
  appVersion: string;
  /** ISO timestamp of the last license check. */
  lastCheckAt: string;
  status: DeviceStatus;
  graceDaysLeft: number | null;
}
