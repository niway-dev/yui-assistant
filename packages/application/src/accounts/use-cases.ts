import {
  toAccountTrial,
  toDeviceView,
  toPlanView,
  reactivatedStatus,
} from "@invisible-assistant/domain/accounts";
import {
  ACCOUNT_FREE_SESSIONS,
  INCLUDED_SEATS,
  type PlanKind,
} from "@invisible-assistant/domain/constants";
import type {
  IAccountPlanRepository,
  IDeviceRepository,
  ITrialSessionRepository,
} from "@invisible-assistant/domain/repositories";
import type {
  AccountTrial,
  AccountView,
  DeviceView,
  PlanView,
  TrialSession,
} from "@invisible-assistant/domain/schemas";
import type { Result } from "@invisible-assistant/domain/types";
import { DeviceNotFoundError, PlanNotFoundError } from "./errors";

export type AccountRepos = {
  plans: IAccountPlanRepository;
  devices: IDeviceRepository;
  trialSessions: ITrialSessionRepository;
};

export type SessionUser = { id: string; email: string; name?: string | null };

/** Retries when another Mac takes the same slot between our read and insert. */
const MAX_CLAIM_RETRIES = 5;

export async function getAccount(params: {
  repos: AccountRepos;
  user: SessionUser;
}): Promise<AccountView> {
  const { repos, user } = params;
  const [plan, used, trialSessions] = await Promise.all([
    repos.plans.findByUserId(user.id),
    repos.devices.countActiveByUserId(user.id),
    repos.trialSessions.listByUserId(user.id),
  ]);
  return {
    // better-auth stores an empty name for magic-link sign-ups; the contract says null.
    user: { id: user.id, email: user.email, name: user.name ? user.name : null },
    plan: plan ? toPlanView(plan) : null,
    seats: { used, included: INCLUDED_SEATS },
    trial: toAccountTrial(trialSessions),
  };
}

/** The first free slot from 1 to 5, or null when every slot is taken. */
function nextFreeSlot(sessions: TrialSession[]): number | null {
  const used = new Set(sessions.map((session) => session.slot));
  for (let slot = 1; slot <= ACCOUNT_FREE_SESSIONS; slot++) {
    if (!used.has(slot)) return slot;
  }
  return null;
}

/**
 * Records one useful session for the account, idempotent by `claimId` (ADR-0095).
 * Always resolves with the account's current trial: a repeated claim, a full trial or a
 * race with another Mac is a normal 200, never an error the desktop would retry forever.
 */
export async function claimTrialSession(params: {
  repos: AccountRepos;
  userId: string;
  claimId: string;
}): Promise<AccountTrial> {
  const { repos, userId, claimId } = params;
  for (let attempt = 0; attempt <= MAX_CLAIM_RETRIES; attempt++) {
    const sessions = await repos.trialSessions.listByUserId(userId);
    if (
      sessions.some((session) => session.claimId === claimId) ||
      sessions.length >= ACCOUNT_FREE_SESSIONS
    ) {
      return toAccountTrial(sessions);
    }
    const slot = nextFreeSlot(sessions);
    if (slot === null) return toAccountTrial(sessions);

    const inserted = await repos.trialSessions.insertIfFree({ userId, claimId, slot });
    if (inserted) return toAccountTrial([...sessions, inserted]);

    // Nothing inserted: re-read on the next turn and see whether the claim exists, the
    // trial filled up, or another Mac took this slot (only the last one retries).
  }
  // Still contended after 5 retries: report the settled state instead of failing.
  return toAccountTrial(await repos.trialSessions.listByUserId(userId));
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
