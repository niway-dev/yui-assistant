import { KitError } from "niway-admin-kit";
import type { IdentityUserRef } from "niway-admin-kit";
import type { betterAuthHost } from "niway-admin-kit/adapters/better-auth";
import {
  opsBlockResultSchema,
  opsDeviceRevokeResultSchema,
  opsDirectoryUserSchema,
  opsPeopleListResponseSchema,
  opsPersonDetailResponseSchema,
  opsPlanResultSchema,
  opsPlanSetInputSchema,
} from "@invisible-assistant/domain/schemas";
import type {
  OpsBlockResult,
  OpsDeviceRevokeResult,
  OpsPeopleListResponse,
  OpsPersonDetailResponse,
  OpsPlanResult,
  OpsPlanSetInput,
} from "@invisible-assistant/domain/schemas";
import { z } from "zod";
import { isLoopbackHttpOrigin } from "./access";
import { opsApiSecret } from "./ops-secret";

export type YuiCloudEnv = { YUI_CLOUD_URL?: string; OPS_API_SECRET?: string };

/** Audit fields forwarded on every ops write, so Yui Cloud can record the acting operator. */
export type YuiActorInput = { actorEmail: string };

export type YuiPeopleListArgs = { cursor?: string; query?: string };
export type YuiBlockPersonInput = { id: string } & YuiActorInput;
export type YuiPlanSetInput = OpsPlanSetInput & YuiActorInput;
export type YuiClearPlanInput = { userId: string } & YuiActorInput;
export type YuiRevokeDeviceInput = { userId: string; deviceId: string } & YuiActorInput;

/** The Yui Cloud `/ops/v1/*` routes (Convex). */
export type YuiUsers = {
  findByEmail(email: string): Promise<IdentityUserRef | null>;
  findByIds(ids: readonly string[]): Promise<IdentityUserRef[]>;
  search(query: string): Promise<IdentityUserRef[]>;
  listPeople(args: YuiPeopleListArgs): Promise<OpsPeopleListResponse>;
  getPerson(id: string): Promise<OpsPersonDetailResponse>;
  blockPerson(input: YuiBlockPersonInput): Promise<OpsBlockResult>;
  unblockPerson(input: YuiBlockPersonInput): Promise<OpsBlockResult>;
  setPlan(input: YuiPlanSetInput): Promise<OpsPlanResult>;
  clearPlan(input: YuiClearPlanInput): Promise<OpsPlanResult>;
  revokeDevice(input: YuiRevokeDeviceInput): Promise<OpsDeviceRevokeResult>;
};

/** Route and status only: never a secret, an address or an upstream body. */
export class YuiCloudApiError extends Error {
  constructor(
    readonly route: string,
    readonly status: number,
  ) {
    super(`${route} failed (${status})`);
    this.name = "YuiCloudApiError";
  }
}

const TIMEOUT_MS = 5_000;
/** The most ids `users.findByIds` takes; the panel can list more people than that. */
const MAX_IDS = 100;

const userEnvelopeSchema = z.object({ user: opsDirectoryUserSchema.nullable() });
const usersEnvelopeSchema = z.object({ users: z.array(opsDirectoryUserSchema) });

/**
 * The origin of a bare `https` one, or of a loopback `http` one. A path, query, fragment or user
 * would change where the secret goes, so null.
 */
function bareOrigin(address: string): string | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  if (url.protocol !== "https:" && !isLoopbackHttpOrigin(address)) return null;
  // Compared as a whole: a bare `?` or `#` leaves `search` and `hash` empty.
  return url.href === `${url.origin}/` ? url.origin : null;
}

/** Asks Yui Cloud over HTTPS, or `undefined` when the link is not set up. */
export function yuiUsersClient(env: YuiCloudEnv): YuiUsers | undefined {
  const address = env.YUI_CLOUD_URL?.trim();
  const secret = opsApiSecret(env);
  if (!address || !secret) return undefined;
  const origin = bareOrigin(address);
  if (!origin) {
    console.error("ops: YUI_CLOUD_URL must be a bare https origin, so nobody can be looked up");
    return undefined;
  }

  async function ask<T>(route: string, body: object, parse: (value: unknown) => T): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${origin}/ops/v1/${route}`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        // The secret goes to this address and no other one.
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      console.error(`ops: ${route} failed`, error instanceof Error ? error.name : "error");
      throw new YuiCloudApiError(route, 0);
    }
    if (!response.ok) {
      console.error(`ops: ${route} answered ${response.status}`);
      throw new YuiCloudApiError(route, response.status);
    }
    try {
      return parse(await response.json());
    } catch (error) {
      console.error(
        `ops: ${route} answered malformed`,
        error instanceof Error ? error.name : "error",
      );
      throw new YuiCloudApiError(route, response.status);
    }
  }

  return {
    findByEmail: (email) =>
      ask("users.findByEmail", { email }, (body) => userEnvelopeSchema.parse(body).user),
    async findByIds(ids) {
      const found: IdentityUserRef[] = [];
      for (let from = 0; from < ids.length; from += MAX_IDS) {
        const batch = ids.slice(from, from + MAX_IDS);
        found.push(
          ...(await ask(
            "users.findByIds",
            { ids: batch },
            (body) => usersEnvelopeSchema.parse(body).users,
          )),
        );
      }
      return found;
    },
    search: (query) =>
      ask("users.search", { query }, (body) => usersEnvelopeSchema.parse(body).users),
    listPeople: (args) => {
      const payload: { cursor?: string; query?: string } = {};
      if (args.cursor !== undefined) payload.cursor = args.cursor;
      if (args.query !== undefined) payload.query = args.query;
      return ask("people.list", payload, (body) => opsPeopleListResponseSchema.parse(body));
    },
    getPerson: (id) =>
      ask("people.get", { id }, (body) => opsPersonDetailResponseSchema.parse(body)),
    blockPerson: ({ id, actorEmail }) =>
      ask("people.block", { id, actorEmail }, (body) => opsBlockResultSchema.parse(body)),
    unblockPerson: ({ id, actorEmail }) =>
      ask("people.unblock", { id, actorEmail }, (body) => opsBlockResultSchema.parse(body)),
    setPlan: (input) => {
      const declared = opsPlanSetInputSchema.parse(input);
      return ask("plans.set", { ...declared, actorEmail: input.actorEmail }, (body) =>
        opsPlanResultSchema.parse(body),
      );
    },
    clearPlan: ({ userId, actorEmail }) =>
      ask("plans.clear", { userId, actorEmail }, (body) => opsPlanResultSchema.parse(body)),
    revokeDevice: ({ userId, deviceId, actorEmail }) =>
      ask("devices.revoke", { userId, deviceId, actorEmail }, (body) =>
        opsDeviceRevokeResultSchema.parse(body),
      ),
  };
}

type Host = typeof betterAuthHost;

const logFailure = (what: string, error: unknown) =>
  console.error(`ops: user ${what} failed`, error instanceof Error ? error.name : "error");

/**
 * The operator signs in from ops' own database; the people a flag is for are Yui Cloud accounts,
 * so only the lookups change. Without the link nobody is found.
 */
export function yuiPeople(users: YuiUsers | undefined, host: Host): Host {
  const findByIds = async (ids: readonly string[]) => (users ? users.findByIds(ids) : []);
  return {
    ...host,
    findUserByEmail: async (_ctx, email) => (await users?.findByEmail(email)) ?? null,
    findUserById: async (_ctx, id) => (await findByIds([id]))[0] ?? null,
    // The list must still open, and "Remove" still work, when Yui Cloud cannot name the people in it.
    findUsersByIds: (_ctx, ids) =>
      findByIds(ids).catch((error: unknown) => {
        logFailure("lookup", error);
        return [];
      }),
    // Always replaced: the host's own search would offer ops' operators. Undefined hides the picker.
    searchUsers:
      users &&
      (async (_ctx, query, limit) => {
        try {
          return (await users.search(query)).slice(0, limit);
        } catch (error) {
          logFailure("search", error);
          // A `KitError` reaches the picker as words; an empty list would read as "nobody".
          throw new KitError(
            "BAD_REQUEST",
            "USER_LOOKUP_FAILED",
            "Yui Cloud could not be searched. Try again.",
          );
        }
      }),
  };
}
