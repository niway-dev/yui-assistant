import { describe, expect, it } from "vitest";
import { makeAccountPlan, makeDevice, makeTrialSession } from "../../testing";
import {
  deviceStatusAt,
  reactivatedStatus,
  toAccountTrial,
  toDeviceView,
  toPlanView,
  trialEndsAtFrom,
} from "../index";

const NOW = new Date("2026-10-16T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 60 * 60 * 1000);
const daysAgo = (d: number) => hoursAgo(d * 24);

describe("deviceStatusAt", () => {
  it("keeps a Mac that checked in exactly 24 hours ago active, not offline", () => {
    expect(deviceStatusAt(hoursAgo(24), NOW)).toEqual({ status: "active", graceDaysLeft: null });
  });

  it("marks a Mac offline as soon as it misses the 24-hour check", () => {
    expect(deviceStatusAt(hoursAgo(25), NOW)).toEqual({ status: "offline", graceDaysLeft: 13 });
  });

  it("counts grace days down from 14 by whole days since the last check", () => {
    expect(deviceStatusAt(daysAgo(5), NOW)).toEqual({ status: "offline", graceDaysLeft: 9 });
    expect(deviceStatusAt(daysAgo(5.9), NOW).graceDaysLeft).toBe(9);
  });

  it("does not expire a Mac on the 14th day itself, only after it", () => {
    expect(deviceStatusAt(daysAgo(14), NOW)).toEqual({ status: "offline", graceDaysLeft: 0 });
    expect(deviceStatusAt(new Date(daysAgo(14).getTime() - 1), NOW)).toEqual({
      status: "expired",
      graceDaysLeft: null,
    });
  });

  it("treats a check stamped in the future (clock skew) as active", () => {
    expect(deviceStatusAt(hoursAgo(-2), NOW).status).toBe("active");
  });
});

describe("trialEndsAtFrom", () => {
  it("ends the trial 14 days after the first activation", () => {
    expect(trialEndsAtFrom(NOW).toISOString()).toBe("2026-10-30T12:00:00.000Z");
  });
});

describe("reactivatedStatus", () => {
  it("returns a canceled plan whose trial never started to trial, not active", () => {
    expect(reactivatedStatus(makeAccountPlan({ status: "canceled" }), NOW)).toBe("trial");
  });

  it("returns a canceled plan whose trial is still running to trial", () => {
    const plan = makeAccountPlan({ status: "canceled", trialEndsAt: daysAgo(-3) });
    expect(reactivatedStatus(plan, NOW)).toBe("trial");
  });

  it("does not hand out a second trial once the first one ended", () => {
    const plan = makeAccountPlan({ status: "canceled", trialEndsAt: daysAgo(1) });
    expect(reactivatedStatus(plan, NOW)).toBe("active");
  });
});

describe("views", () => {
  it("prices License at $8 and Cloud at $24 a month", () => {
    expect(toPlanView(makeAccountPlan({ kind: "license" })).priceMonthlyUsd).toBe(8);
    expect(toPlanView(makeAccountPlan({ kind: "cloud" })).priceMonthlyUsd).toBe(24);
  });

  it("serializes dates as ISO strings so the JSON wire shape matches the contract", () => {
    const plan = toPlanView(makeAccountPlan({ trialEndsAt: NOW }));
    expect(plan.trialEndsAt).toBe(NOW.toISOString());
    const device = toDeviceView(makeDevice({ lastCheckAt: daysAgo(2) }), NOW);
    expect(device).toMatchObject({
      lastCheckAt: daysAgo(2).toISOString(),
      status: "offline",
      graceDaysLeft: 12,
    });
    expect(device).not.toHaveProperty("userId");
    expect(device).not.toHaveProperty("revokedAt");
  });

  it("turns trial rows into claim ids ordered by slot, with soft enforcement", () => {
    const second = "00000000-0000-4000-8000-000000000002";
    const first = "00000000-0000-4000-8000-000000000001";
    expect(
      toAccountTrial([
        makeTrialSession({ slot: 2, claimId: second }),
        makeTrialSession({ slot: 1, claimId: first }),
      ]),
    ).toEqual({ included: 5, claimIds: [first, second], enforcement: "soft" });
  });
});
