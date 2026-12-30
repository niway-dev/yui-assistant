import { oc } from "@orpc/contract";
import { accountContract, devicesContract } from "./account.contract";

export const contract = oc.router({
  account: accountContract,
  devices: devicesContract,
});

export { accountContract, devicesContract };

export type Contract = typeof contract;
