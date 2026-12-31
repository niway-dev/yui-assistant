import { describe, expect, it } from "vitest";
import {
  opsBlockResultSchema,
  opsDeviceRevokeResultSchema,
  opsDeviceSchema,
  opsDirectoryUserSchema,
  opsFlagDecisionSchema,
  opsFlagDecisionsSchema,
  opsFlagsResponseSchema,
  opsPeopleListResponseSchema,
  opsPersonDetailResponseSchema,
  opsPersonDetailSchema,
  opsPersonSummarySchema,
  opsPlanResultSchema,
  opsPlanSetInputSchema,
  opsPlanSummarySchema,
} from "./ops";

const plan = {
  kind: "cloud",
  status: "trial",
  trialEndsAt: 1_774_000_000_000,
  updatedAt: 1_773_000_000_000,
};

const device = {
  deviceId: "dev-1",
  name: "MacBook Pro",
  osVersion: "15.2",
  appVersion: "0.7.2",
  lastCheckAt: 1_773_000_000_000,
  revokedAt: null,
  createdAt: 1_772_000_000_000,
};

const person = {
  id: "yui-ana",
  email: "ana@example.com",
  name: "Ana",
  createdAt: 1_771_000_000_000,
  blocked: false,
  plan,
  activeDeviceCount: 1,
};

describe("ops schemas", () => {
  it("accepts on/off flag decisions only", () => {
    expect(opsFlagDecisionSchema.safeParse("on").success).toBe(true);
    expect(opsFlagDecisionSchema.safeParse("off").success).toBe(true);
    expect(opsFlagDecisionSchema.safeParse("targeted").success).toBe(false);
    expect(opsFlagDecisionsSchema.safeParse({ "cloud-sync": "on" }).success).toBe(true);
    expect(opsFlagDecisionsSchema.safeParse({ "cloud-sync": "maybe" }).success).toBe(false);
  });

  it("validates the flag response envelope", () => {
    expect(
      opsFlagsResponseSchema.safeParse({ available: true, flags: { "cloud-sync": "off" } }).success,
    ).toBe(true);
    expect(opsFlagsResponseSchema.safeParse({ available: false, flags: {} }).success).toBe(true);
    expect(opsFlagsResponseSchema.safeParse({ available: true }).success).toBe(false);
  });

  it("accepts a directory user with the three directory fields", () => {
    expect(
      opsDirectoryUserSchema.safeParse({ id: "yui-ana", email: "ana@example.com", name: "Ana" })
        .success,
    ).toBe(true);
    expect(
      opsDirectoryUserSchema.safeParse({ id: "yui-ana", email: "ana@example.com" }).success,
    ).toBe(false);
  });

  it("validates a plan summary and rejects unknown kinds or statuses", () => {
    expect(opsPlanSummarySchema.safeParse(plan).success).toBe(true);
    expect(opsPlanSummarySchema.safeParse({ ...plan, trialEndsAt: null }).success).toBe(true);
    expect(opsPlanSummarySchema.safeParse({ ...plan, kind: "free" }).success).toBe(false);
    expect(opsPlanSummarySchema.safeParse({ ...plan, status: "paused" }).success).toBe(false);
  });

  it("validates a device with a nullable revocation timestamp", () => {
    expect(opsDeviceSchema.safeParse(device).success).toBe(true);
    expect(opsDeviceSchema.safeParse({ ...device, revokedAt: 1_773_000_000_000 }).success).toBe(
      true,
    );
    expect(opsDeviceSchema.safeParse({ ...device, revokedAt: undefined }).success).toBe(false);
  });

  it("validates a person summary with a nullable plan and non-negative integer device count", () => {
    expect(opsPersonSummarySchema.safeParse(person).success).toBe(true);
    expect(opsPersonSummarySchema.safeParse({ ...person, plan: null }).success).toBe(true);
    expect(opsPersonSummarySchema.safeParse({ ...person, activeDeviceCount: 0 }).success).toBe(
      true,
    );
    expect(opsPersonSummarySchema.safeParse({ ...person, activeDeviceCount: -1 }).success).toBe(
      false,
    );
    expect(opsPersonSummarySchema.safeParse({ ...person, activeDeviceCount: 1.5 }).success).toBe(
      false,
    );
  });

  it("extends the person summary with devices for the detail", () => {
    expect(opsPersonDetailSchema.safeParse({ ...person, devices: [device] }).success).toBe(true);
    expect(opsPersonDetailSchema.safeParse({ ...person, devices: [{ ...device }] }).success).toBe(
      true,
    );
    expect(opsPersonDetailSchema.safeParse(person).success).toBe(false);
  });

  it("validates the list and detail envelopes", () => {
    expect(
      opsPeopleListResponseSchema.safeParse({ people: [person], nextCursor: null }).success,
    ).toBe(true);
    expect(
      opsPeopleListResponseSchema.safeParse({ people: [person], nextCursor: "50" }).success,
    ).toBe(true);
    expect(opsPeopleListResponseSchema.safeParse({ people: [person] }).success).toBe(false);
    expect(
      opsPersonDetailResponseSchema.safeParse({
        person: { ...person, devices: [device] },
      }).success,
    ).toBe(true);
    expect(opsPersonDetailResponseSchema.safeParse({ person: null }).success).toBe(true);
  });

  it("validates the mutation results", () => {
    expect(opsBlockResultSchema.safeParse({ found: true }).success).toBe(true);
    expect(opsBlockResultSchema.safeParse({ found: "yes" }).success).toBe(false);
    expect(opsPlanResultSchema.safeParse({ found: true, plan }).success).toBe(true);
    expect(opsPlanResultSchema.safeParse({ found: false, plan: null }).success).toBe(true);
    expect(opsPlanResultSchema.safeParse({ found: true }).success).toBe(false);
    expect(
      opsDeviceRevokeResultSchema.safeParse({ found: true, alreadyRevoked: false }).success,
    ).toBe(true);
    expect(opsDeviceRevokeResultSchema.safeParse({ found: true }).success).toBe(false);
  });

  it("validates plan input with a bounded userId and an integer nullable trial end", () => {
    const input = {
      userId: "yui-ana",
      kind: "license",
      status: "active",
      trialEndsAt: null,
    };
    expect(opsPlanSetInputSchema.safeParse(input).success).toBe(true);
    expect(
      opsPlanSetInputSchema.safeParse({ ...input, trialEndsAt: 1_774_000_000_000 }).success,
    ).toBe(true);
    expect(opsPlanSetInputSchema.safeParse({ ...input, trialEndsAt: 1.5 }).success).toBe(false);
    expect(opsPlanSetInputSchema.safeParse({ ...input, userId: "" }).success).toBe(false);
    expect(opsPlanSetInputSchema.safeParse({ ...input, userId: "x".repeat(129) }).success).toBe(
      false,
    );
    expect(opsPlanSetInputSchema.safeParse({ ...input, kind: "free" }).success).toBe(false);
    expect(opsPlanSetInputSchema.safeParse({ ...input, status: "paused" }).success).toBe(false);
  });
});
