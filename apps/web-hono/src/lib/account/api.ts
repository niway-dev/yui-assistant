import { client } from "@/lib/orpc-client";
import type { Account, AccountPlan, Device, PlanKind } from "./types";

/**
 * The shape of the `account` and `devices` routers on `feat/account-backend`.
 * The app's typed oRPC client is inferred from the contract on this branch,
 * which does not have those routers yet, so the client is narrowed by hand.
 * Remove this cast when the backend contract merges.
 */
interface AccountClient {
  account: {
    get: () => Promise<Account>;
    selectPlan: (input: { kind: PlanKind }) => Promise<AccountPlan>;
    cancelPlan: () => Promise<AccountPlan>;
  };
  devices: {
    list: () => Promise<Device[]>;
    revoke: (input: { id: string }) => Promise<{ ok: true }>;
  };
}

export const accountClient = client as unknown as AccountClient;
