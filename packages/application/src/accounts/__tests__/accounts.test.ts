import { beforeEach, describe, expect, it } from "vitest";
import {
  InMemoryAccountPlanRepository,
  InMemoryDeviceRepository,
  InMemoryTrialSessionRepository,
} from "../../__tests__/fakes/account-repos";
import {
  cancelPlan,
  claimTrialSession,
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
const CLAIM_IDS = [
  "00000000-0000-4000-8000-000000000001",
  "00000000-0000-4000-8000-000000000002",
  "00000000-0000-4000-8000-000000000003",
  "00000000-0000-4000-8000-000000000004",
  "00000000-0000-4000-8000-000000000005",
  "00000000-0000-4000-8000-000000000006",
];

describe("account use cases", () => {
  let plans: InMemoryAccountPlanRepository;
  let devices: InMemoryDeviceRepository;
  let trialSessions: InMemoryTrialSessionRepository;
  let repos: {
    plans: InMemoryAccountPlanRepository;
    devices: InMemoryDeviceRepository;
    trialSessions: InMemoryTrialSessionRepository;
  };

  beforeEach(() => {
    plans = new InMemoryAccountPlanRepository();
    devices = new InMemoryDeviceRepository();
    trialSessions = new InMemoryTrialSessionRepository();
    repos = { plans, devices, trialSessions };
  });

  it("returns a null plan and zero seats for a user who just signed up", async () => {
    expect(await getAccount({ repos, user: USER })).toEqual({
      user: { id: "user-1", email: "ana@example.com", name: "Ana" },
      plan: null,
      seats: { used: 0, included: 2 },
      trial: { included: 5, claimIds: [], enforcement: "soft" },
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

  it("claims a trial session and reports its claim id in GET account", async () => {
    const trial = await claimTrialSession({
      repos,
      userId: USER.id,
      claimId: CLAIM_IDS[0]!,
    });
    expect(trial).toEqual({
      included: 5,
      claimIds: [CLAIM_IDS[0]],
      enforcement: "soft",
    });
    expect((await getAccount({ repos, user: USER })).trial).toEqual(trial);
  });

  it("is idempotent for a repeated claim", async () => {
    await claimTrialSession({ repos, userId: USER.id, claimId: CLAIM_IDS[0]! });
    const again = await claimTrialSession({
      repos,
      userId: USER.id,
      claimId: CLAIM_IDS[0]!,
    });
    expect(again.claimIds).toEqual([CLAIM_IDS[0]]);
    expect(trialSessions.rows).toHaveLength(1);
  });

  it("returns the same 5 claim ids for a sixth claim instead of failing", async () => {
    for (const claimId of CLAIM_IDS.slice(0, 5)) {
      await claimTrialSession({ repos, userId: USER.id, claimId });
    }
    const sixth = await claimTrialSession({
      repos,
      userId: USER.id,
      claimId: CLAIM_IDS[5]!,
    });
    expect(sixth.claimIds).toEqual(CLAIM_IDS.slice(0, 5));
    expect(trialSessions.rows).toHaveLength(5);
  });

  it("retries on the next slot when another Mac took the slot first", async () => {
    const insert = trialSessions.insertIfFree.bind(trialSessions);
    let raced = false;
    trialSessions.insertIfFree = async (data) => {
      if (!raced) {
        raced = true;
        await insert({ ...data, claimId: CLAIM_IDS[1]! });
        return null;
      }
      return insert(data);
    };

    const trial = await claimTrialSession({
      repos,
      userId: USER.id,
      claimId: CLAIM_IDS[0]!,
    });
    expect(trial.claimIds).toEqual([CLAIM_IDS[1], CLAIM_IDS[0]]);
    expect(trialSessions.rows.map((row) => row.slot)).toEqual([1, 2]);
  });

  it("keeps each user's claims separate", async () => {
    await claimTrialSession({ repos, userId: USER.id, claimId: CLAIM_IDS[0]! });
    expect(await claimTrialSession({ repos, userId: "user-2", claimId: CLAIM_IDS[1]! })).toEqual({
      included: 5,
      claimIds: [CLAIM_IDS[1]],
      enforcement: "soft",
    });
  });
});
