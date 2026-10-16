import { beforeEach, describe, expect, it } from "vitest";
import {
  InMemoryAccountPlanRepository,
  InMemoryDeviceRepository,
} from "../../__tests__/fakes/account-repos";
import {
  cancelPlan,
  DeviceNotFoundError,
  getAccount,
  listDevices,
  PlanNotFoundError,
  revokeDevice,
  selectPlan,
} from "../index";

const NOW = new Date("2026-10-16T12:00:00.000Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 24 * 60 * 60 * 1000);
const USER = { id: "user-1", email: "ana@example.com", name: "Ana" };

describe("account use cases", () => {
  let plans: InMemoryAccountPlanRepository;
  let devices: InMemoryDeviceRepository;
  let repos: { plans: InMemoryAccountPlanRepository; devices: InMemoryDeviceRepository };

  beforeEach(() => {
    plans = new InMemoryAccountPlanRepository();
    devices = new InMemoryDeviceRepository();
    repos = { plans, devices };
  });

  it("returns a null plan and zero seats for a user who just signed up", async () => {
    expect(await getAccount({ repos, user: USER })).toEqual({
      user: { id: "user-1", email: "ana@example.com", name: "Ana" },
      plan: null,
      seats: { used: 0, included: 2 },
    });
  });

  it("reports an empty better-auth name as null, not an empty string", async () => {
    const view = await getAccount({ repos, user: { ...USER, name: "" } });
    expect(view.user.name).toBeNull();
  });

  it("does not start the trial clock when the plan is picked (it starts on first activation)", async () => {
    const plan = await selectPlan({ repos, userId: USER.id, kind: "cloud", now: NOW });
    expect(plan).toEqual({
      kind: "cloud",
      status: "trial",
      trialEndsAt: null,
      priceMonthlyUsd: 24,
    });
  });

  it("switches the existing plan instead of creating a second one", async () => {
    await selectPlan({ repos, userId: USER.id, kind: "license", now: NOW });
    const switched = await selectPlan({ repos, userId: USER.id, kind: "cloud", now: NOW });
    expect(switched.kind).toBe("cloud");
    expect(plans.rows.size).toBe(1);
  });

  it("keeps the running trial end date when switching plans", async () => {
    await selectPlan({ repos, userId: USER.id, kind: "license", now: NOW });
    await plans.update(USER.id, { trialEndsAt: daysAgo(-9) });
    const switched = await selectPlan({ repos, userId: USER.id, kind: "cloud", now: NOW });
    expect(switched.trialEndsAt).toBe(daysAgo(-9).toISOString());
    expect(switched.status).toBe("trial");
  });

  it("cancels the plan and reactivates it when a plan is picked again", async () => {
    await selectPlan({ repos, userId: USER.id, kind: "license", now: NOW });
    const canceled = await cancelPlan({ repos, userId: USER.id });
    expect(canceled.data?.status).toBe("canceled");
    const again = await selectPlan({ repos, userId: USER.id, kind: "license", now: NOW });
    expect(again.status).toBe("trial");
  });

  it("refuses to cancel when there is no plan, instead of inventing one", async () => {
    const result = await cancelPlan({ repos, userId: USER.id });
    expect(result.error).toBeInstanceOf(PlanNotFoundError);
    expect(plans.rows.size).toBe(0);
  });

  it("lists only the user's own signed-in Macs, with status from the last check", async () => {
    devices.seed({ userId: USER.id, name: "MacBook Pro", lastCheckAt: daysAgo(0.1) });
    devices.seed({ userId: USER.id, name: "Mac mini", lastCheckAt: daysAgo(5) });
    devices.seed({ userId: USER.id, name: "Old iMac", revokedAt: daysAgo(1) });
    devices.seed({ userId: "someone-else", name: "Not mine" });

    const list = await listDevices({ repos, userId: USER.id, now: NOW });
    expect(list.map((d) => [d.name, d.status, d.graceDaysLeft])).toEqual([
      ["MacBook Pro", "active", null],
      ["Mac mini", "offline", 9],
    ]);
  });

  it("frees a seat when a Mac is signed out", async () => {
    const mac = devices.seed({ userId: USER.id });
    devices.seed({ userId: USER.id });
    expect((await getAccount({ repos, user: USER })).seats.used).toBe(2);

    expect(await revokeDevice({ repos, userId: USER.id, deviceId: mac.id, now: NOW })).toEqual({
      data: { ok: true },
      error: null,
    });
    expect((await getAccount({ repos, user: USER })).seats.used).toBe(1);
  });

  it("does not let a user sign out someone else's Mac", async () => {
    const theirs = devices.seed({ userId: "someone-else" });
    const result = await revokeDevice({ repos, userId: USER.id, deviceId: theirs.id, now: NOW });
    expect(result.error).toBeInstanceOf(DeviceNotFoundError);
    expect(theirs.revokedAt).toBeNull();
  });
});
