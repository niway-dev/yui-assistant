import { client } from "@/lib/orpc-client";

/** The `account` and `devices` routers of the typed oRPC client. */
export const accountClient = { account: client.account, devices: client.devices };
