import type { PlanKind, PlanStatus } from "../constants";
import type { AccountPlan, CreateDevice, Device } from "../schemas/account";

export interface IAccountPlanRepository {
  findByUserId(userId: string): Promise<AccountPlan | null>;
  create(data: { userId: string; kind: PlanKind; status: PlanStatus }): Promise<AccountPlan>;
  update(
    userId: string,
    data: Partial<Pick<AccountPlan, "kind" | "status" | "trialEndsAt">>,
  ): Promise<AccountPlan | null>;
}

export interface IDeviceRepository {
  /** Macs that still hold a seat (not revoked), most recently checked first. */
  listActiveByUserId(userId: string): Promise<Device[]>;
  countActiveByUserId(userId: string): Promise<number>;
  create(data: CreateDevice): Promise<Device>;
  /** Marks the Mac revoked. Returns false when it does not exist, is someone else's, or is already revoked. */
  revoke(id: string, userId: string, at: Date): Promise<boolean>;
}
