import { toDeviceView, toPlanView, reactivatedStatus } from "@invisible-assistant/domain/accounts";
import { INCLUDED_SEATS, type PlanKind } from "@invisible-assistant/domain/constants";
import type {
  IAccountPlanRepository,
  IDeviceRepository,
} from "@invisible-assistant/domain/repositories";
import type { AccountView, DeviceView, PlanView } from "@invisible-assistant/domain/schemas";
import type { Result } from "@invisible-assistant/domain/types";
import { DeviceNotFoundError, PlanNotFoundError } from "./errors";

export type AccountRepos = { plans: IAccountPlanRepository; devices: IDeviceRepository };

export type SessionUser = { id: string; email: string; name?: string | null };

export async function getAccount(params: {
  repos: AccountRepos;
  user: SessionUser;
}): Promise<AccountView> {
  const { repos, user } = params;
  const [plan, used] = await Promise.all([
    repos.plans.findByUserId(user.id),
    repos.devices.countActiveByUserId(user.id),
  ]);
  return {
    // better-auth stores an empty name for magic-link sign-ups; the contract says null.
    user: { id: user.id, email: user.email, name: user.name ? user.name : null },
    plan: plan ? toPlanView(plan) : null,
    seats: { used, included: INCLUDED_SEATS },
  };
}

/**
 * Creates the user's plan on first call (as a trial whose clock has not started — it
 * starts on the first Mac activation), otherwise switches its kind. Selecting a plan
 * after canceling reactivates it.
 */
export async function selectPlan(params: {
  repos: AccountRepos;
  userId: string;
  kind: PlanKind;
  now: Date;
}): Promise<PlanView> {
  const { repos, userId, kind, now } = params;
  const existing = await repos.plans.findByUserId(userId);
  if (!existing) {
    return toPlanView(await repos.plans.create({ userId, kind, status: "trial" }));
  }
  const status =
    existing.status === "canceled" ? reactivatedStatus(existing, now) : existing.status;
  const updated = await repos.plans.update(userId, { kind, status });
  // The row existed a moment ago; if it vanished concurrently, recreate it.
  return toPlanView(updated ?? (await repos.plans.create({ userId, kind, status: "trial" })));
}

export async function cancelPlan(params: {
  repos: AccountRepos;
  userId: string;
}): Promise<Result<PlanView, PlanNotFoundError>> {
  const updated = await params.repos.plans.update(params.userId, { status: "canceled" });
  if (!updated) return { data: null, error: new PlanNotFoundError() };
  return { data: toPlanView(updated), error: null };
}

export async function listDevices(params: {
  repos: AccountRepos;
  userId: string;
  now: Date;
}): Promise<DeviceView[]> {
  const devices = await params.repos.devices.listActiveByUserId(params.userId);
  return devices.map((device) => toDeviceView(device, params.now));
}

export async function revokeDevice(params: {
  repos: AccountRepos;
  userId: string;
  deviceId: string;
  now: Date;
}): Promise<Result<{ ok: true }, DeviceNotFoundError>> {
  const revoked = await params.repos.devices.revoke(params.deviceId, params.userId, params.now);
  if (!revoked) return { data: null, error: new DeviceNotFoundError() };
  return { data: { ok: true }, error: null };
}
