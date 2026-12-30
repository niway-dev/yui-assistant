import type { AccountPlan, Device, TrialSession } from "../schemas/account";
import type { TodoBase } from "../schemas/todo";

/**
 * Test fixtures for the domain layer, exposed as `@invisible-assistant/domain/testing`.
 *
 * Builders take a `Partial<T>` of overrides and fill the rest with deterministic
 * defaults, so a test states only the fields it cares about.
 */

let seq = 0;

/** Build a `TodoBase`. Override any field via `overrides`. */
export function makeTodo(overrides: Partial<TodoBase> = {}): TodoBase {
  seq += 1;
  const at = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: `todo-${seq}`,
    title: `Todo ${seq}`,
    completed: false,
    categoryId: null,
    userId: "user-1",
    createdAt: at,
    updatedAt: at,
    ...overrides,
  };
}

/** Build an `AccountPlan` (a trial License plan by default). */
export function makeAccountPlan(overrides: Partial<AccountPlan> = {}): AccountPlan {
  seq += 1;
  const at = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: `plan-${seq}`,
    userId: "user-1",
    kind: "license",
    status: "trial",
    trialEndsAt: null,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  };
}

/** Build a `Device` (a signed-in Mac). */
export function makeDevice(overrides: Partial<Device> = {}): Device {
  seq += 1;
  const at = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: `device-${seq}`,
    userId: "user-1",
    name: `Mac ${seq}`,
    osVersion: "macOS 26.0",
    appVersion: "1.0.0",
    lastCheckAt: at,
    revokedAt: null,
    createdAt: at,
    ...overrides,
  };
}

/** Build a `TrialSession` (one claimed free session). */
export function makeTrialSession(overrides: Partial<TrialSession> = {}): TrialSession {
  seq += 1;
  const at = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: `trial-session-${seq}`,
    userId: "user-1",
    claimId: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    slot: 1,
    createdAt: at,
    ...overrides,
  };
}
