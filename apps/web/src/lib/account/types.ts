import type { client } from "@/lib/orpc-client";

/**
 * Account and device types used by the dashboard, inferred from the server's
 * oRPC contract (`apps/api/src/contract/account.contract.ts`) through
 * the typed client, so the dashboard breaks at type-check when the contract
 * changes.
 */

type AccountRouter = (typeof client)["account"];
type DevicesRouter = (typeof client)["devices"];

export type Account = Awaited<ReturnType<AccountRouter["get"]>>;
export type AccountUser = Account["user"];
export type AccountPlan = Awaited<ReturnType<AccountRouter["selectPlan"]>>;
export type AccountSeats = Account["seats"];
export type AccountTrial = Account["trial"];
export type PlanKind = AccountPlan["kind"];
export type PlanStatus = AccountPlan["status"];

export type Device = Awaited<ReturnType<DevicesRouter["list"]>>[number];
export type DeviceStatus = Device["status"];
