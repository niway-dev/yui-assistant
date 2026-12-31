import type { Account, AccountPlan, Device } from "@/lib/account";

export const NOW = new Date("2026-10-20T12:00:00Z");

export const USER = { id: "u1", email: "user@example.com", name: "Alex Doe" };

export function plan(overrides: Partial<AccountPlan> = {}): AccountPlan {
  return {
    kind: "cloud",
    status: "trial",
    trialEndsAt: "2026-10-29T12:00:00Z",
    priceMonthlyUsd: 24,
    ...overrides,
  };
}

export function account(planValue: AccountPlan | null, used = 2): Account {
  return {
    user: USER,
    plan: planValue,
    seats: { used, included: 2 },
    trial: { included: 5, claimIds: [], enforcement: "soft" },
  };
}

export const DEVICES: Device[] = [
  {
    id: "d1",
    name: "Alex’s MacBook Pro",
    osVersion: "26.1",
    appVersion: "1.4.2",
    lastCheckAt: "2026-10-20T11:58:00Z",
    status: "active",
    graceDaysLeft: null,
  },
  {
    id: "d2",
    name: "Studio (office)",
    osVersion: "26.0",
    appVersion: "1.4.0",
    lastCheckAt: "2026-10-09T12:00:00Z",
    status: "offline",
    graceDaysLeft: 3,
  },
  {
    id: "d3",
    name: "Old Air",
    osVersion: "15.0",
    appVersion: "1.2.0",
    lastCheckAt: "2026-09-01T12:00:00Z",
    status: "expired",
    graceDaysLeft: 0,
  },
];
