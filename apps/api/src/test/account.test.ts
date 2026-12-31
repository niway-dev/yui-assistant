import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDatabaseClient } from "@invisible-assistant/infra-db/client";
import {
  DeviceRepository,
  TrialSessionRepository,
} from "@invisible-assistant/infra-db/repositories";
import { authed, req, signUpAndGetCookie, uniqueEmail, uniqueName } from "./helpers";

// In-process integration tests against a real Neon branch (DATABASE_URL from
// .env.test). No mocks of our own code: the only spy
// reads the dev magic-link sender's console line, which is how a developer gets the
// link today.
const devices = new DeviceRepository(createDatabaseClient(process.env.DATABASE_URL ?? ""));
const trialSessions = new TrialSessionRepository(
  createDatabaseClient(process.env.DATABASE_URL ?? ""),
);
const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);

async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

describe("account API (integration)", () => {
  let cookie: string;
  let userId: string;

  beforeAll(async () => {
    cookie = await signUpAndGetCookie();
    const res = await req("/api/v1/account", { headers: authed(cookie) });
    userId = (await json<{ user: { id: string } }>(res)).user.id;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("serves health without auth", async () => {
    const res = await req("/api/v1/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "healthy" });
  });

  it("rejects account and device reads without a session", async () => {
    expect((await req("/api/v1/account")).status).toBe(401);
    expect((await req("/api/v1/devices")).status).toBe(401);
  });

  it("returns no plan before the user picks one", async () => {
    const res = await req("/api/v1/account", { headers: authed(cookie) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ plan: null, seats: { used: 0, included: 2 } });
  });

  it("refuses to cancel a plan while plan selection is closed", async () => {
    const res = await req("/api/v1/account/plan/cancel", {
      method: "POST",
      headers: authed(cookie),
    });
    expect(res.status).toBe(403);
  });

  it("refuses to pick or switch a plan while plan selection is closed", async () => {
    for (const kind of ["license", "cloud"]) {
      const res = await req("/api/v1/account/plan", {
        method: "PUT",
        headers: authed(cookie),
        body: JSON.stringify({ kind }),
      });
      expect(res.status).toBe(403);
    }
    const account = await req("/api/v1/account", { headers: authed(cookie) });
    expect(await account.json()).toMatchObject({ plan: null });
  });

  it("rejects a plan kind outside license|cloud", async () => {
    const res = await req("/api/v1/account/plan", {
      method: "PUT",
      headers: authed(cookie),
      body: JSON.stringify({ kind: "enterprise" }),
    });
    expect(res.status).toBe(400);
  });

  it("lists Macs with their offline grace and frees the seat on sign-out", async () => {
    const online = await devices.create({
      userId,
      name: "MacBook Pro",
      osVersion: "macOS 26.0",
      appVersion: "1.4.0",
      lastCheckAt: hoursAgo(1),
    });
    await devices.create({
      userId,
      name: "Mac mini",
      osVersion: "macOS 15.6",
      appVersion: "1.3.2",
      lastCheckAt: hoursAgo(5 * 24 + 1),
    });

    const list = await req("/api/v1/devices", { headers: authed(cookie) });
    expect(list.status).toBe(200);
    const macs =
      await json<Array<{ name: string; status: string; graceDaysLeft: number | null }>>(list);
    expect(macs.map((m) => [m.name, m.status, m.graceDaysLeft])).toEqual([
      ["MacBook Pro", "active", null],
      ["Mac mini", "offline", 9],
    ]);

    const revoke = await req(`/api/v1/devices/${online.id}/revoke`, {
      method: "POST",
      headers: authed(cookie),
    });
    expect(revoke.status).toBe(200);
    expect(await revoke.json()).toEqual({ ok: true });

    const account = await req("/api/v1/account", { headers: authed(cookie) });
    expect(await account.json()).toMatchObject({ seats: { used: 1, included: 2 } });
  });

  it("does not let one user sign out another user's Mac", async () => {
    const mine = await devices.create({
      userId,
      name: "Studio",
      osVersion: "macOS 26.0",
      appVersion: "1.4.0",
      lastCheckAt: hoursAgo(1),
    });
    const intruder = await signUpAndGetCookie();
    const res = await req(`/api/v1/devices/${mine.id}/revoke`, {
      method: "POST",
      headers: authed(intruder),
    });
    expect(res.status).toBe(404);
  });
});

describe("account trial claims (integration)", () => {
  async function signUpUser(): Promise<{ cookie: string; userId: string }> {
    const cookie = await signUpAndGetCookie();
    const res = await req("/api/v1/account", { headers: authed(cookie) });
    const body = await json<{ user: { id: string } }>(res);
    return { cookie, userId: body.user.id };
  }

  function claim(cookie: string, claimId: string, extra: Record<string, string> = {}) {
    return req("/api/v1/account/trial/claims", {
      method: "POST",
      headers: authed(cookie, extra),
      body: JSON.stringify({ claimId }),
    });
  }

  it("claims a first session and exposes it in GET account", async () => {
    const { cookie, userId } = await signUpUser();
    const claimId = randomUUID();

    const res = await claim(cookie, claimId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      included: 5,
      claimIds: [claimId],
      enforcement: "soft",
    });

    const account = await req("/api/v1/account", { headers: authed(cookie) });
    expect(account.status).toBe(200);
    expect(await account.json()).toMatchObject({
      trial: { included: 5, claimIds: [claimId], enforcement: "soft" },
    });
    expect(await trialSessions.listByUserId(userId)).toHaveLength(1);
  });

  it("treats an upper-case spelling of a claim as the same claim", async () => {
    const { cookie } = await signUpUser();
    const claimId = randomUUID();

    await claim(cookie, claimId);
    const repeated = await claim(cookie, claimId.toUpperCase());

    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ claimIds: [claimId] });
  });

  it("answers the same body for a repeated claim and stores one row", async () => {
    const { cookie, userId } = await signUpUser();
    const claimId = randomUUID();

    const first = await claim(cookie, claimId);
    const repeated = await claim(cookie, claimId);
    expect(first.status).toBe(200);
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toEqual(await first.json());
    expect(await trialSessions.listByUserId(userId)).toHaveLength(1);
  });

  it("lets exactly one of two claims racing for slot 5 win", async () => {
    const { cookie, userId } = await signUpUser();
    const firstFour = Array.from({ length: 4 }, () => randomUUID());
    for (const claimId of firstFour) {
      expect((await claim(cookie, claimId)).status).toBe(200);
    }

    const contenders = [randomUUID(), randomUUID()];
    const replies = await Promise.all(contenders.map((claimId) => claim(cookie, claimId)));
    expect(replies.map((reply) => reply.status)).toEqual([200, 200]);
    const bodies = (await Promise.all(replies.map((reply) => reply.json()))) as Array<{
      claimIds: string[];
    }>;

    const stored = (await trialSessions.listByUserId(userId)).map((row) => row.claimId);
    expect(stored).toHaveLength(5);
    expect(stored.filter((claimId) => contenders.includes(claimId))).toHaveLength(1);
    for (const body of bodies) {
      expect(body.claimIds).toEqual(stored);
    }
  });

  it("stores one row when the same claim arrives twice at once", async () => {
    const { cookie, userId } = await signUpUser();
    const claimId = randomUUID();

    const replies = await Promise.all([claim(cookie, claimId), claim(cookie, claimId)]);
    expect(replies.map((reply) => reply.status)).toEqual([200, 200]);
    for (const reply of replies) {
      expect(await reply.json()).toEqual({
        included: 5,
        claimIds: [claimId],
        enforcement: "soft",
      });
    }
    expect(await trialSessions.listByUserId(userId)).toHaveLength(1);
  });

  it("answers 200 with the same 5 ids for a sixth claim", async () => {
    const { cookie } = await signUpUser();
    const claimIds = Array.from({ length: 5 }, () => randomUUID());
    for (const claimId of claimIds) {
      expect((await claim(cookie, claimId)).status).toBe(200);
    }
    const sixthId = randomUUID();
    const sixth = await claim(cookie, sixthId);
    expect(sixth.status).toBe(200);
    expect(await sixth.json()).toEqual({
      included: 5,
      claimIds,
      enforcement: "soft",
    });
  });

  it("rejects a claim id that is not a UUID", async () => {
    const { cookie } = await signUpUser();
    const res = await claim(cookie, "not-a-uuid");
    expect(res.status).toBe(400);
  });

  it("rejects a claim without a session", async () => {
    const res = await req("/api/v1/account/trial/claims", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ claimId: randomUUID() }),
    });
    expect(res.status).toBe(401);
  });

  it("keeps two users' claims separate", async () => {
    const ana = await signUpUser();
    const ben = await signUpUser();
    const anaClaim = randomUUID();
    const benClaim = randomUUID();

    expect((await claim(ana.cookie, anaClaim)).status).toBe(200);
    const beforeBen = await req("/api/v1/account", { headers: authed(ben.cookie) });
    expect(await beforeBen.json()).toMatchObject({
      trial: { included: 5, claimIds: [] },
    });

    expect((await claim(ben.cookie, benClaim)).status).toBe(200);
    const after = await req("/api/v1/account", { headers: authed(ana.cookie) });
    expect(await after.json()).toMatchObject({
      trial: { included: 5, claimIds: [anaClaim] },
    });
    expect((await trialSessions.listByUserId(ben.userId)).map((row) => row.claimId)).toEqual([
      benClaim,
    ]);
  });

  it("accepts a bearer request from a foreign origin (passes the CSRF guard)", async () => {
    const signUp = await req("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: uniqueEmail(),
        password: "password12345",
        name: uniqueName(),
      }),
    });
    expect(signUp.status).toBe(200);
    const bearer = signUp.headers.get("set-auth-token");
    expect(bearer).toBeTruthy();

    const claimId = randomUUID();
    const res = await req("/api/v1/account/trial/claims", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: "https://evil.example",
        authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({ claimId }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      included: 5,
      claimIds: [claimId],
      enforcement: "soft",
    });
  });
});

describe("magic link sign-in (integration)", () => {
  it("turns the emailed link into a session (fails if the verification table is not wired)", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const email = uniqueEmail();

    const send = await req("/api/auth/sign-in/magic-link", {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ email, callbackURL: "/" }),
    });
    expect(send.status).toBe(200);

    const line = log.mock.calls.map((c) => String(c[0])).find((l) => l.includes(email));
    const url = line?.match(/https?:\/\/\S+/)?.[0];
    expect(url).toBeDefined();
    log.mockRestore();

    const verify = await req(new URL(url!).pathname + new URL(url!).search, {
      redirect: "manual",
    });
    const setCookie = verify.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("session_token");

    const account = await req("/api/v1/account", { headers: authed(setCookie.split(";")[0]!) });
    expect(account.status).toBe(200);
    expect(await account.json()).toMatchObject({ user: { email, name: null } });
  });
});
