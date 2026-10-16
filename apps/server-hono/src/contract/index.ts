import { oc } from "@orpc/contract";
import { accountContract, devicesContract } from "./account.contract";
import { todoContract } from "./todo.contract";

export const contract = oc.router({
  todo: todoContract,
  account: accountContract,
  devices: devicesContract,
});

export { todoContract, accountContract, devicesContract };

export type Contract = typeof contract;
