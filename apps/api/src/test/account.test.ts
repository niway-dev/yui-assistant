import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDatabaseClient } from "@invisible-assistant/infra-db/client";
import { DeviceRepository } from "@invisible-assistant/infra-db/repositories";
import { authed, req, signUpAndGetCookie, uniqueEmail } from "./helpers";

// In-process integration tests against a real Neon branch (DATABASE_URL from
// .env.test), same style as todo.test.ts. No mocks of our own code: the only spy
// reads the dev magic-link sender's console line, which is how a developer gets the
// link today.
const devices = new DeviceRepository(createDatabaseClient(process.env.DATABASE_URL ?? ""));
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

  it("rejects account and device reads without a session", async () => {
    expect((await req("/api/v1/account")).status).toBe(401);
    expect((await req("/api/v1/devices")).status).toBe(401);
  });

  it("returns no plan before the user picks one", async () => {
    const res = await req("/api/v1/account", { headers: authed(cookie) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ plan: null, seats: { used: 0, included: 2 } });
  });

  it("returns 404, not a fake plan, when canceling before picking one", async () => {
    const res = await req("/api/v1/account/plan/cancel", {
      method: "POST",
      headers: authed(cookie),
    });
    expect(res.status).toBe(404);
  });

  it("creates, switches and cancels the plan on the same row", async () => {
    const created = await req("/api/v1/account/plan", {
      method: "PUT",
      headers: authed(cookie),
      body: JSON.stringify({ kind: "license" }),
    });
    expect(created.status).toBe(200);
    expect(await created.json()).toEqual({
      kind: "license",
      status: "trial",
      trialEndsAt: null,
      priceMonthlyUsd: 8,
    });

    const switched = await req("/api/v1/account/plan", {
      method: "PUT",
      headers: authed(cookie),
      body: JSON.stringify({ kind: "cloud" }),
    });
    expect(await switched.json()).toMatchObject({ kind: "cloud", priceMonthlyUsd: 24 });

    const canceled = await req("/api/v1/account/plan/cancel", {
      method: "POST",
      headers: authed(cookie),
    });
    expect(await canceled.json()).toMatchObject({ kind: "cloud", status: "canceled" });

    const account = await req("/api/v1/account", { headers: authed(cookie) });
    expect(await account.json()).toMatchObject({ plan: { kind: "cloud", status: "canceled" } });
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
