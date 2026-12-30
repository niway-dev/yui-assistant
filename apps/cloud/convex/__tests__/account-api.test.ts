import { describe, expect, it } from "vitest";

import { internal } from "../_generated/api";
import {
  browser,
  deleteAuthUser,
  deployment,
  EMAIL_ENV,
  seedUser,
  setupTestDeployment,
  signInWithMagicLink,
  SITE,
  type Deployment,
} from "../../tests/helpers";

setupTestDeployment({ ...EMAIL_ENV, CORS_ORIGIN: SITE });

const REGISTER_BODY = {
  name: "MacBook Pro",
  osVersion: "macOS 26.0",
  appVersion: "1.4.0",
};

interface AccountBody {
  user: { id: string; email: string; name: string | null };
  plan: {
    kind: string;
    status: string;
    trialEndsAt: string | null;
    priceMonthlyUsd: number;
  } | null;
  seats: { used: number; included: number };
}

interface RegisteredDevice {
  id: string;
  deviceId: string;
  name: string;
  osVersion: string;
  appVersion: string;
  lastCheckAt: string;
  status: string;
  graceDaysLeft: number | null;
}

async function signedIn(t: Deployment, email: string) {
  const { client, signedToken } = await signInWithMagicLink(t, email);
  const authorization = `Bearer ${signedToken}`;
  const response = await client.request("/api/v1/account", { headers: { authorization } });
  expect(response.status).toBe(200);
  const account = (await response.json()) as AccountBody;
  return { client, signedToken, authorization, userId: account.user.id, account };
}

async function registerDevice(
  client: ReturnType<typeof browser>,
  authorization: string,
  body: Record<string, string> = REGISTER_BODY,
): Promise<RegisteredDevice> {
  const response = await client.request("/api/v1/devices/register", {
    method: "POST",
    headers: { authorization },
    body,
  });
  expect(response.status).toBe(200);
  return (await response.json()) as RegisteredDevice;
}

describe("account and devices API", () => {
  it("requires a session for every private route", async () => {
    const t = deployment();
    const anon = browser(t);
    const attempts: Array<{ method: string; path: string; body?: object }> = [
      { method: "GET", path: "/api/v1/account" },
      { method: "GET", path: "/api/v1/devices" },
      { method: "PUT", path: "/api/v1/account/plan", body: { kind: "license" } },
      { method: "POST", path: "/api/v1/account/plan/cancel" },
      { method: "POST", path: "/api/v1/devices/device-1/revoke" },
      { method: "POST", path: "/api/v1/devices/register", body: REGISTER_BODY },
    ];
    for (const { method, path, body } of attempts) {
      const response = await anon.request(path, {
        method,
        ...(body === undefined ? {} : { body }),
      });
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  it("refuses cross-site writes unless they use a trusted origin or bearer token", async () => {
    const t = deployment();
    const { client, signedToken } = await signedIn(t, "ada@example.com");

    const evil = await client.request("/api/v1/devices/register", {
      method: "POST",
      origin: "https://evil.example",
      body: REGISTER_BODY,
    });
    expect(evil.status).toBe(403);
    expect(await evil.json()).toMatchObject({ code: "FORBIDDEN_ORIGIN" });

    const crossSite = await client.request("/api/v1/devices/register", {
      method: "POST",
      origin: null,
      headers: { "sec-fetch-site": "cross-site" },
      body: REGISTER_BODY,
    });
    expect(crossSite.status).toBe(403);
    expect(await crossSite.json()).toMatchObject({ code: "FORBIDDEN_ORIGIN" });

    const trusted = await client.request("/api/v1/devices/register", {
      method: "POST",
      origin: SITE,
      body: { ...REGISTER_BODY, name: "Trusted Origin Mac" },
    });
    expect(trusted.status).toBe(200);

    // The desktop bearer token authenticates without relying on Origin (ADR-0059).
    const bearer = await browser(t).request("/api/v1/devices/register", {
      method: "POST",
      origin: "https://evil.example",
      headers: { authorization: `Bearer ${signedToken}` },
      body: { ...REGISTER_BODY, name: "Desktop Bearer Mac" },
    });
    expect(bearer.status).toBe(200);
  });

  it("answers null plan and refuses plan selection while PLAN_SELECTION_OPEN is false", async () => {
    const t = deployment();
    const { client, account } = await signedIn(t, "ada@example.com");
    expect(account.plan).toBeNull();
    expect(account.seats).toEqual({ used: 0, included: 2 });

    for (const kind of ["license", "cloud"] as const) {
      const response = await client.request("/api/v1/account/plan", {
        method: "PUT",
        body: { kind },
      });
      expect(response.status).toBe(403);
    }

    const cancel = await client.request("/api/v1/account/plan/cancel", { method: "POST" });
    expect(cancel.status).toBe(403);

    const invalid = await client.request("/api/v1/account/plan", {
      method: "PUT",
      body: { kind: "enterprise" },
    });
    expect(invalid.status).toBe(400);

    const after = await client.request("/api/v1/account");
    expect(after.status).toBe(200);
    expect(((await after.json()) as AccountBody).plan).toBeNull();
  });

  it("registers, checks in, lists and revokes a Mac, freeing its seat", async () => {
    const t = deployment();
    const { client, authorization } = await signedIn(t, "ada@example.com");

    const first = await registerDevice(client, authorization);
    expect(first).toMatchObject({
      name: "MacBook Pro",
      osVersion: "macOS 26.0",
      appVersion: "1.4.0",
      status: "active",
      graceDaysLeft: null,
    });
    expect(first.deviceId.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(first.lastCheckAt))).toBe(false);

    const checkin = await registerDevice(client, authorization, {
      deviceId: first.deviceId,
      name: "MacBook Pro Work",
      osVersion: "macOS 26.1",
      appVersion: "1.5.0",
    });
    expect(checkin.id).toBe(first.id);
    expect(checkin.deviceId).toBe(first.deviceId);
    expect(checkin.name).toBe("MacBook Pro Work");
    expect(checkin.appVersion).toBe("1.5.0");

    const listed = await client.request("/api/v1/devices", {
      headers: { authorization },
    });
    expect(listed.status).toBe(200);
    expect((await listed.json()) as RegisteredDevice[]).toHaveLength(1);

    const second = await registerDevice(client, authorization, {
      ...REGISTER_BODY,
      name: "Mac mini",
    });
    expect(second.id).not.toBe(first.id);
    expect(second.deviceId).not.toBe(first.deviceId);

    const both = (await (
      await client.request("/api/v1/devices", { headers: { authorization } })
    ).json()) as RegisteredDevice[];
    expect(both.map((device) => device.name).sort()).toEqual(["Mac mini", "MacBook Pro Work"]);

    const revoke = await client.request(`/api/v1/devices/${first.id}/revoke`, {
      method: "POST",
      headers: { authorization },
    });
    expect(revoke.status).toBe(200);
    expect(await revoke.json()).toEqual({ ok: true });

    const remaining = (await (
      await client.request("/api/v1/devices", { headers: { authorization } })
    ).json()) as RegisteredDevice[];
    expect(remaining.map((device) => device.id)).toEqual([second.id]);

    const revokeAgain = await client.request(`/api/v1/devices/${first.id}/revoke`, {
      method: "POST",
      headers: { authorization },
    });
    expect(revokeAgain.status).toBe(404);

    const unknown = await client.request("/api/v1/devices/not-a-device/revoke", {
      method: "POST",
      headers: { authorization },
    });
    expect(unknown.status).toBe(404);

    const account = (await (
      await client.request("/api/v1/account", { headers: { authorization } })
    ).json()) as AccountBody;
    expect(account.seats).toEqual({ used: 1, included: 2 });
  });

  it("isolates devices and plans between users", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    const grace = await signedIn(t, "grace@example.com");

    const adaDevice = await registerDevice(ada.client, ada.authorization, {
      ...REGISTER_BODY,
      name: "Ada's Mac",
    });
    await t.run((ctx) =>
      ctx.runMutation(internal.accountPlans.create, {
        userId: ada.userId,
        kind: "license",
        status: "trial",
      }),
    );

    const graceList = await grace.client.request("/api/v1/devices", {
      headers: { authorization: grace.authorization },
    });
    expect(await graceList.json()).toEqual([]);

    const intruderRevoke = await grace.client.request(`/api/v1/devices/${adaDevice.id}/revoke`, {
      method: "POST",
      headers: { authorization: grace.authorization },
    });
    expect(intruderRevoke.status).toBe(404);

    const adaList = (await (
      await ada.client.request("/api/v1/devices", { headers: { authorization: ada.authorization } })
    ).json()) as RegisteredDevice[];
    expect(adaList.map((device) => device.id)).toEqual([adaDevice.id]);

    const graceAccount = (await (
      await grace.client.request("/api/v1/account", {
        headers: { authorization: grace.authorization },
      })
    ).json()) as AccountBody;
    expect(graceAccount.plan).toBeNull();

    const adaAccount = (await (
      await ada.client.request("/api/v1/account", {
        headers: { authorization: ada.authorization },
      })
    ).json()) as AccountBody;
    expect(adaAccount.plan).toEqual({
      kind: "license",
      status: "trial",
      trialEndsAt: null,
      priceMonthlyUsd: 8,
    });
  });

  it("cascades accountPlans and devices when user.onDelete runs", async () => {
    const t = deployment();
    const ada = await seedUser(t, "ada@example.com", "Ada Lovelace");
    const grace = await seedUser(t, "grace@example.com", "Grace Hopper");
    const now = Date.now();

    for (const [user, name] of [
      [ada, "Ada's Mac"],
      [grace, "Grace's Mac"],
    ] as const) {
      await t.run((ctx) =>
        ctx.runMutation(internal.accountPlans.create, {
          userId: user._id,
          kind: "cloud",
          status: "active",
        }),
      );
      await t.run((ctx) =>
        ctx.runMutation(internal.devices.create, {
          userId: user._id,
          name,
          osVersion: "macOS 26.0",
          appVersion: "1.4.0",
          lastCheckAt: now,
        }),
      );
    }

    await deleteAuthUser(t, ada._id);

    const remaining = await t.run(async (ctx) => ({
      plans: await ctx.db.query("accountPlans").collect(),
      devices: await ctx.db.query("devices").collect(),
    }));
    expect(remaining.plans.map((plan) => plan.userId)).toEqual([grace._id]);
    expect(remaining.devices.map((device) => device.userId)).toEqual([grace._id]);
  });
});
