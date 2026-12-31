import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, API_SECRET, fakeState } from "./fake-api";
import {
  accessJwt,
  call,
  cookiesOf,
  expectSecurityHeaders,
  OPERATOR,
  ORIGIN,
  resetDb,
  SECOND_OPERATOR,
  testEnv,
} from "./helpers";

const PLAN = {
  kind: "cloud",
  status: "trial",
  trialEndsAt: Date.UTC(2026, 1, 1),
  updatedAt: Date.UTC(2026, 0, 10),
};

const PERSON_SUMMARY = {
  id: "yui-ana",
  email: "ana@example.com",
  name: "Ana",
  createdAt: Date.UTC(2026, 0, 2),
  blocked: false,
  plan: PLAN,
  activeDeviceCount: 1,
};

const DEVICE = {
  deviceId: "dev-ana-1",
  name: "Ana's MacBook Pro",
  osVersion: "15.2",
  appVersion: "0.4.0",
  lastCheckAt: Date.UTC(2026, 1, 2),
  revokedAt: null,
  createdAt: Date.UTC(2026, 0, 5),
};

const REVOKED_DEVICE = {
  deviceId: "dev-ana-2",
  name: "Ana's Mac mini",
  osVersion: "15.1",
  appVersion: "0.4.0",
  lastCheckAt: Date.UTC(2026, 0, 20),
  revokedAt: Date.UTC(2026, 1, 3),
  createdAt: Date.UTC(2026, 0, 6),
};

const PERSON_DETAIL = { ...PERSON_SUMMARY, devices: [DEVICE, REVOKED_DEVICE] };

type Route = {
  method: "GET" | "POST";
  path: string;
  apiRoute: string;
  body?: unknown;
  extras: Record<string, unknown>;
  declared: Record<string, unknown>;
};

const ROUTES: Route[] = [
  {
    method: "GET",
    path: "/api/ops/people",
    apiRoute: "people.list",
    extras: {
      people: [{ ...PERSON_SUMMARY, note: "drop" }],
      nextCursor: "next",
      secret: API_SECRET,
      extra: "drop",
    },
    declared: { people: [PERSON_SUMMARY], nextCursor: "next" },
  },
  {
    method: "GET",
    path: "/api/ops/people/yui-ana",
    apiRoute: "people.get",
    extras: {
      person: {
        ...PERSON_DETAIL,
        devices: [{ ...DEVICE, note: "drop" }, REVOKED_DEVICE],
        note: "drop",
      },
      secret: API_SECRET,
      extra: "drop",
    },
    declared: { person: PERSON_DETAIL },
  },
  {
    method: "POST",
    path: "/api/ops/people/block",
    apiRoute: "people.block",
    body: { id: "yui-ana" },
    extras: { found: true, secret: API_SECRET, extra: "drop" },
    declared: { found: true },
  },
  {
    method: "POST",
    path: "/api/ops/people/unblock",
    apiRoute: "people.unblock",
    body: { id: "yui-ana" },
    extras: { found: true, secret: API_SECRET, extra: "drop" },
    declared: { found: true },
  },
  {
    method: "POST",
    path: "/api/ops/people/plan",
    apiRoute: "plans.set",
    body: {
      userId: "yui-ana",
      kind: "cloud",
      status: "active",
      trialEndsAt: Date.UTC(2026, 1, 1),
    },
    extras: { found: true, plan: { ...PLAN, note: "drop" }, secret: API_SECRET, extra: "drop" },
    declared: { found: true, plan: PLAN },
  },
  {
    method: "POST",
    path: "/api/ops/people/plan/clear",
    apiRoute: "plans.clear",
    body: { userId: "yui-ana" },
    extras: { found: true, plan: null, secret: API_SECRET, extra: "drop" },
    declared: { found: true, plan: null },
  },
  {
    method: "POST",
    path: "/api/ops/people/devices/revoke",
    apiRoute: "devices.revoke",
    body: { userId: "yui-ana", deviceId: "dev-ana-1" },
    extras: { found: true, alreadyRevoked: false, secret: API_SECRET, extra: "drop" },
    declared: { found: true, alreadyRevoked: false },
  },
];

type CallOptions = Parameters<typeof call>[1];

function fire(route: Route, options: CallOptions = {}) {
  return call(route.path, {
    method: route.method,
    ...(route.body !== undefined ? { body: route.body } : {}),
    ...options,
  });
}

async function operatorLogin() {
  const jwt = await accessJwt(OPERATOR);
  const res = await call("/api/auth/cf-access/session", {
    method: "POST",
    jwt,
    headers: { origin: ORIGIN },
  });
  expect(res.status).toBe(200);
  return { jwt, cookie: cookiesOf(res) };
}

async function snapshotDb(): Promise<Record<string, unknown[]>> {
  const tables = [
    "featureGrant",
    "featureState",
    "rateLimit",
    "session",
    "account",
    "verification",
    "user",
  ];
  const snapshot: Record<string, unknown[]> = {};
  for (const table of tables) {
    const { results } = await testEnv.DB.prepare(`select * from "${table}" order by rowid`).all();
    snapshot[table] = results;
  }
  return snapshot;
}

function captureLogs(): { text: () => string } {
  const calls: unknown[] = [];
  const record = (...args: unknown[]) => calls.push(...args);
  vi.spyOn(console, "log").mockImplementation(record);
  vi.spyOn(console, "info").mockImplementation(record);
  vi.spyOn(console, "warn").mockImplementation(record);
  vi.spyOn(console, "error").mockImplementation(record);
  return {
    text: () =>
      calls
        .map((value) =>
          typeof value === "string" ? value : value instanceof Error ? value.message : "value",
        )
        .join(" "),
  };
}

const expectNoSecrets = (text: string) => {
  expect(text).not.toContain("@");
  expect(text).not.toContain(API_SECRET);
  expect(text).not.toContain("Ana");
  expect(text).not.toContain("cloud.test");
};

describe("ops people API routes", () => {
  beforeEach(resetDb);
  afterEach(() => vi.restoreAllMocks());

  for (const route of ROUTES) {
    describe(`${route.method} ${route.path}`, () => {
      it("refuses a request with no Access JWT", async () => {
        const res = await fire(route, { headers: { origin: ORIGIN } });
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: "access_jwt_required" });
      });

      it("refuses an operator JWT without a session", async () => {
        const res = await fire(route, {
          jwt: await accessJwt(OPERATOR),
          headers: { origin: ORIGIN },
        });
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: "session_required" });
      });

      it("refuses a session whose address is no longer an operator", async () => {
        const { cookie } = await operatorLogin();
        const res = await fire(route, {
          jwt: await accessJwt(OPERATOR),
          cookie,
          env: { OPERATOR_EMAILS: "someone-else@example.com" },
          headers: { origin: ORIGIN },
        });
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: "forbidden" });
      });

      it("refuses a session whose email differs from the JWT", async () => {
        const { cookie } = await operatorLogin();
        const res = await fire(route, {
          jwt: await accessJwt(SECOND_OPERATOR),
          cookie,
          env: { OPERATOR_EMAILS: `${OPERATOR},${SECOND_OPERATOR}` },
          headers: { origin: ORIGIN },
        });
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: "forbidden" });
      });

      it("refuses when the auth secret is not configured", async () => {
        const { jwt, cookie } = await operatorLogin();
        const res = await fire(route, {
          jwt,
          cookie,
          env: { BETTER_AUTH_SECRET: "short" },
          headers: { origin: ORIGIN },
        });
        expect(res.status).toBe(503);
        expect(await res.json()).toMatchObject({ error: "not_configured" });
      });

      it("refuses when auth throws", async () => {
        const { jwt, cookie } = await operatorLogin();
        const brokenDb = {
          prepare() {
            throw new Error("database is down");
          },
        } as unknown as D1Database;
        const res = await fire(route, {
          jwt,
          cookie,
          env: { DB: brokenDb },
          headers: { origin: ORIGIN },
        });
        expect(res.status).toBe(503);
        expect(await res.json()).toMatchObject({ error: "auth_unavailable" });
      });

      if (route.method === "POST") {
        it("refuses a write without an Origin we serve", async () => {
          const { jwt, cookie } = await operatorLogin();
          const rejected: Record<string, string>[] = [{}, { origin: "https://evil.example" }];
          for (const headers of rejected) {
            const res = await fire(route, { jwt, cookie, headers });
            expect(res.status, JSON.stringify(headers)).toBe(403);
            expect(await res.json()).toEqual({ error: "bad_origin" });
          }
        });
      }

      it("answers api_not_linked when the Yui Cloud link is off", async () => {
        const { jwt, cookie } = await operatorLogin();
        for (const env of [{ OPS_API_SECRET: undefined }, { YUI_CLOUD_URL: "" }]) {
          const res = await fire(route, {
            jwt,
            cookie,
            env,
            headers: { origin: ORIGIN },
          });
          expect(res.status, JSON.stringify(env)).toBe(503);
          expect(await res.json()).toEqual({ error: "api_not_linked" });
        }
        expect(api.asked).toEqual([]);
      });

      it("answers 502 when Yui Cloud is down, fails or answers something else", async () => {
        const { jwt, cookie } = await operatorLogin();
        const before = await snapshotDb();
        const failures: [string, () => Promise<Response>][] = [
          ["down", () => Promise.reject(new TypeError("network down"))],
          ["timed out", () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
          ["failing", async () => Response.json({ error: { message: "nope" } }, { status: 500 })],
          ["a login page", async () => new Response("<html>")],
          [
            "another shape",
            async () => Response.json({ email: "ana@example.com", secret: API_SECRET }),
          ],
        ];
        const logs = captureLogs();
        for (const [name, answer] of failures) {
          api.asked = [];
          api.answer = answer;
          const res = await fire(route, { jwt, cookie, headers: { origin: ORIGIN } });
          expect(res.status, name).toBe(502);
          const body = (await res.json()) as Record<string, unknown>;
          expect(Object.keys(body).sort(), name).toEqual(["error", "route", "status"]);
          expect(body.error, name).toBe("api_failed");
          expect(body.route, name).toBe(route.apiRoute);
          const text = JSON.stringify(body);
          expectNoSecrets(text);
          expectNoSecrets(logs.text());
          expectSecurityHeaders(res);
        }
        expect(await snapshotDb()).toEqual(before);
      });

      it("passes only the declared fields from a successful answer", async () => {
        const { jwt, cookie } = await operatorLogin();
        const before = await snapshotDb();
        const logs = captureLogs();
        api.answer = async () => Response.json(route.extras);
        const res = await fire(route, { jwt, cookie, headers: { origin: ORIGIN } });
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(await res.json()).toEqual(route.declared);
        expect(logs.text()).toBe("");
        expect(await snapshotDb()).toEqual(before);
        expect(api.asked.map((entry) => entry.route)).toEqual([route.apiRoute]);
        if (route.method === "POST") {
          expect(api.asked[0]?.body).toMatchObject({ actorEmail: OPERATOR });
        }
      });
    });
  }

  it("passes the people search and cursor to Yui Cloud, and nothing else", async () => {
    const { jwt, cookie } = await operatorLogin();
    const res = await call("/api/ops/people?query=%20ana%20&cursor=next&extra=drop", {
      jwt,
      cookie,
      headers: { origin: ORIGIN },
    });
    expect(res.status).toBe(200);
    expect(api.asked[0]?.body).toEqual({ query: "ana", cursor: "next" });
  });

  it("omits a whitespace-only query and validates query and cursor lengths", async () => {
    const { jwt, cookie } = await operatorLogin();
    const blank = await call("/api/ops/people?query=%20%20", {
      jwt,
      cookie,
      headers: { origin: ORIGIN },
    });
    expect(blank.status).toBe(200);
    expect(api.asked[0]?.body).toEqual({});

    for (const path of [
      `/api/ops/people?query=${"a".repeat(321)}`,
      "/api/ops/people?cursor=",
      `/api/ops/people?cursor=${"c".repeat(2049)}`,
    ]) {
      const res = await call(path, { jwt, cookie, headers: { origin: ORIGIN } });
      expect(res.status, path).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_request" });
    }
    expect(api.asked).toHaveLength(1);
  });

  it("gets one person or answers 404 when none exists", async () => {
    const { jwt, cookie } = await operatorLogin();
    const found = await call("/api/ops/people/yui-ana", {
      jwt,
      cookie,
      headers: { origin: ORIGIN },
    });
    expect(found.status).toBe(200);
    expect(await found.json()).toEqual({ person: PERSON_DETAIL });
    expect(api.asked[0]?.body).toEqual({ id: "yui-ana" });

    const missing = await call("/api/ops/people/missing", {
      jwt,
      cookie,
      headers: { origin: ORIGIN },
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "not_found" });
  });

  it("rejects an invalid person id before asking Yui Cloud", async () => {
    const { jwt, cookie } = await operatorLogin();
    for (const id of ["x".repeat(129), "%20%20"]) {
      const res = await call(`/api/ops/people/${id}`, {
        jwt,
        cookie,
        headers: { origin: ORIGIN },
      });
      expect(res.status, id).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_request" });
    }
    expect(api.asked).toEqual([]);
  });

  it("blocks and unblocks an account and forwards the normalized operator email", async () => {
    const { jwt, cookie } = await operatorLogin();
    const blocked = await call("/api/ops/people/block", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { id: "yui-ana" },
    });
    expect(blocked.status).toBe(200);
    expect(await blocked.json()).toEqual({ found: true });
    expect(api.asked[0]?.body).toEqual({ id: "yui-ana", actorEmail: OPERATOR });
    expect(fakeState.people.find((person) => person.id === "yui-ana")?.blocked).toBe(true);

    const unblocked = await call("/api/ops/people/unblock", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { id: "yui-ana" },
    });
    expect(unblocked.status).toBe(200);
    expect(await unblocked.json()).toEqual({ found: true });
    expect(api.asked[1]?.body).toEqual({ id: "yui-ana", actorEmail: OPERATOR });
    expect(fakeState.people.find((person) => person.id === "yui-ana")?.blocked).toBe(false);

    const missing = await call("/api/ops/people/block", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { id: "missing" },
    });
    expect(missing.status).toBe(200);
    expect(await missing.json()).toEqual({ found: false });
  });

  it("sets a plan for an account with none, updates one, and clears it", async () => {
    const { jwt, cookie } = await operatorLogin();
    const created = await call("/api/ops/people/plan", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { userId: "yui-bea", kind: "cloud", status: "active", trialEndsAt: null },
    });
    expect(created.status).toBe(200);
    expect(await created.json()).toEqual({
      found: true,
      plan: {
        kind: "cloud",
        status: "active",
        trialEndsAt: null,
        updatedAt: Date.UTC(2026, 2, 1),
      },
    });
    expect(api.asked[0]?.body).toEqual({
      userId: "yui-bea",
      kind: "cloud",
      status: "active",
      trialEndsAt: null,
      actorEmail: OPERATOR,
    });
    expect(fakeState.plans["yui-bea"]).toMatchObject({ kind: "cloud", status: "active" });

    const updated = await call("/api/ops/people/plan", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: {
        userId: "yui-ana",
        kind: "license",
        status: "canceled",
        trialEndsAt: Date.UTC(2026, 3, 1),
        extra: "drop",
      },
    });
    expect(updated.status).toBe(200);
    expect(api.asked[1]?.body).toEqual({
      userId: "yui-ana",
      kind: "license",
      status: "canceled",
      trialEndsAt: Date.UTC(2026, 3, 1),
      actorEmail: OPERATOR,
    });

    const unknown = await call("/api/ops/people/plan", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { userId: "missing", kind: "cloud", status: "trial", trialEndsAt: null },
    });
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual({ found: false, plan: null });

    const cleared = await call("/api/ops/people/plan/clear", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { userId: "yui-ana" },
    });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toEqual({ found: true, plan: null });
    expect(api.asked[3]?.body).toEqual({ userId: "yui-ana", actorEmail: OPERATOR });
    expect(fakeState.plans["yui-ana"]).toBeUndefined();

    const clearedMissing = await call("/api/ops/people/plan/clear", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { userId: "missing" },
    });
    expect(clearedMissing.status).toBe(200);
    expect(await clearedMissing.json()).toEqual({ found: false, plan: null });
  });

  it("revokes a Mac and reports already-revoked and not-found", async () => {
    const { jwt, cookie } = await operatorLogin();
    const revoked = await call("/api/ops/people/devices/revoke", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { userId: "yui-ana", deviceId: "dev-ana-1" },
    });
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toEqual({ found: true, alreadyRevoked: false });
    expect(api.asked[0]?.body).toEqual({
      userId: "yui-ana",
      deviceId: "dev-ana-1",
      actorEmail: OPERATOR,
    });
    expect(
      fakeState.devices["yui-ana"]?.find((device) => device.deviceId === "dev-ana-1")?.revokedAt,
    ).not.toBeNull();

    const again = await call("/api/ops/people/devices/revoke", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { userId: "yui-ana", deviceId: "dev-ana-2" },
    });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ found: true, alreadyRevoked: true });

    const missingDevice = await call("/api/ops/people/devices/revoke", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { userId: "yui-ana", deviceId: "missing" },
    });
    expect(missingDevice.status).toBe(200);
    expect(await missingDevice.json()).toEqual({ found: false, alreadyRevoked: false });

    const missingUser = await call("/api/ops/people/devices/revoke", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { userId: "missing", deviceId: "dev-ana-1" },
    });
    expect(missingUser.status).toBe(200);
    expect(await missingUser.json()).toEqual({ found: false, alreadyRevoked: false });
  });

  it("accepts only the declared write bodies", async () => {
    const { jwt, cookie } = await operatorLogin();
    const invalidBodies: [string, unknown][] = [
      ["/api/ops/people/block", {}],
      ["/api/ops/people/block", { id: "" }],
      ["/api/ops/people/block", { id: "   " }],
      ["/api/ops/people/block", { id: "x".repeat(129) }],
      ["/api/ops/people/block", []],
      ["/api/ops/people/block", "not json"],
      ["/api/ops/people/unblock", {}],
      ["/api/ops/people/unblock", { id: "" }],
      ["/api/ops/people/plan", {}],
      [
        "/api/ops/people/plan",
        { userId: "yui-ana", kind: "free", status: "trial", trialEndsAt: null },
      ],
      [
        "/api/ops/people/plan",
        { userId: "yui-ana", kind: "cloud", status: "paused", trialEndsAt: null },
      ],
      ["/api/ops/people/plan", { userId: "", kind: "cloud", status: "trial", trialEndsAt: null }],
      [
        "/api/ops/people/plan",
        { userId: "x".repeat(129), kind: "cloud", status: "trial", trialEndsAt: null },
      ],
      [
        "/api/ops/people/plan",
        { userId: "yui-ana", kind: "cloud", status: "trial", trialEndsAt: 1.5 },
      ],
      [
        "/api/ops/people/plan",
        { userId: "yui-ana", kind: "cloud", status: "trial", trialEndsAt: "2026-01-01" },
      ],
      ["/api/ops/people/plan/clear", {}],
      ["/api/ops/people/plan/clear", { userId: "   " }],
      ["/api/ops/people/plan/clear", { userId: "x".repeat(129) }],
      ["/api/ops/people/devices/revoke", {}],
      ["/api/ops/people/devices/revoke", { userId: "yui-ana" }],
      ["/api/ops/people/devices/revoke", { userId: "yui-ana", deviceId: "" }],
      ["/api/ops/people/devices/revoke", { userId: "yui-ana", deviceId: "x".repeat(129) }],
      ["/api/ops/people/devices/revoke", { userId: "", deviceId: "dev-ana-1" }],
    ];
    for (const [path, body] of invalidBodies) {
      const res = await call(path, {
        method: "POST",
        jwt,
        cookie,
        headers: { origin: ORIGIN },
        body,
      });
      expect(res.status, `${path} ${JSON.stringify(body)}`).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_request" });
    }
    expect(api.asked).toEqual([]);
  });

  it("answers 400 when Yui Cloud rejects a request it validated", async () => {
    const { jwt, cookie } = await operatorLogin();
    const before = await snapshotDb();
    const logs = captureLogs();
    api.answer = async () => Response.json({ error: "Invalid request" }, { status: 400 });
    const res = await call("/api/ops/people/block", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { id: "yui-ana" },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_request" });
    expectNoSecrets(logs.text());
    expect(await snapshotDb()).toEqual(before);
  });
});
