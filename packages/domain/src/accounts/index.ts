import {
  ACCOUNT_FREE_SESSIONS,
  DEVICE_OFFLINE_AFTER_HOURS,
  DEVICE_OFFLINE_GRACE_DAYS,
  PLAN_PRICE_MONTHLY_USD,
  TRIAL_DAYS,
  TRIAL_ENFORCEMENT,
  type PlanStatus,
} from "../constants";
import type {
  AccountPlan,
  AccountTrial,
  Device,
  DeviceStatus,
  DeviceView,
  PlanView,
  TrialSession,
} from "../schemas/account";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * A Mac's status from its last check:
 * - `active`: checked in within the last 24 hours.
 * - `offline`: no check for more than 24 hours but at most 14 days; it keeps working
 *   for `graceDaysLeft` more days (14 minus whole days since the last check).
 * - `expired`: no check for more than 14 days.
 * `graceDaysLeft` is null unless the Mac is offline.
 */
export function deviceStatusAt(
  lastCheckAt: Date,
  now: Date,
): { status: DeviceStatus; graceDaysLeft: number | null } {
  const elapsed = Math.max(0, now.getTime() - lastCheckAt.getTime());
  if (elapsed <= DEVICE_OFFLINE_AFTER_HOURS * HOUR_MS) {
    return { status: "active", graceDaysLeft: null };
  }
  if (elapsed > DEVICE_OFFLINE_GRACE_DAYS * DAY_MS) {
    return { status: "expired", graceDaysLeft: null };
  }
  const daysSinceCheck = Math.floor(elapsed / DAY_MS);
  return {
    status: "offline",
    graceDaysLeft: Math.max(0, DEVICE_OFFLINE_GRACE_DAYS - daysSinceCheck),
  };
}

/** When a trial that starts at `activatedAt` (the first Mac activation) ends. */
export function trialEndsAtFrom(activatedAt: Date): Date {
  return new Date(activatedAt.getTime() + TRIAL_DAYS * DAY_MS);
}

/**
 * The status a canceled plan returns to when the user picks a plan again: back to
 * `trial` while the trial has not started or not ended, otherwise `active`. There is no
 * billing yet, so `active` is not backed by a payment — see ADR-0046.
 */
export function reactivatedStatus(plan: AccountPlan, now: Date): PlanStatus {
  if (plan.trialEndsAt === null || plan.trialEndsAt.getTime() > now.getTime()) return "trial";
  return "active";
}

export function toPlanView(plan: AccountPlan): PlanView {
  return {
    kind: plan.kind,
    status: plan.status,
    trialEndsAt: plan.trialEndsAt ? plan.trialEndsAt.toISOString() : null,
    priceMonthlyUsd: PLAN_PRICE_MONTHLY_USD[plan.kind],
  };
}

export function toDeviceView(device: Device, now: Date): DeviceView {
  return {
    id: device.id,
    name: device.name,
    osVersion: device.osVersion,
    appVersion: device.appVersion,
    lastCheckAt: device.lastCheckAt.toISOString(),
    ...deviceStatusAt(device.lastCheckAt, now),
  };
}

/** The wire shape of a user's trial claims: ids ordered by slot, never a count. */
export function toAccountTrial(sessions: TrialSession[]): AccountTrial {
  return {
    included: ACCOUNT_FREE_SESSIONS,
    claimIds: [...sessions].sort((a, b) => a.slot - b.slot).map((session) => session.claimId),
    enforcement: TRIAL_ENFORCEMENT,
  };
}
