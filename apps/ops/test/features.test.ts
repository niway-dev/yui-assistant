import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, CLOUD_URL } from "./fake-api";
import {
  accessJwt,
  call,
  cookiesOf,
  OPERATOR,
  ORIGIN,
  resetDb,
  SECOND_OPERATOR,
  STRANGER,
  testEnv,
} from "./helpers";

type AdminRoute = {
  method: "GET" | "POST";
  path: string;
  body?: () => unknown;
};

const KEY = "cloud-sync";

const ADMIN_ROUTES: AdminRoute[] = [
  { method: "GET", path: "/api/auth/features/config" },
  { method: "GET", path: "/api/auth/features/list" },
  { method: "GET", path: "/api/auth/features/stats" },
  { method: "GET", path: `/api/auth/features/grants?key=${KEY}` },
  { method: "GET", path: "/api/auth/features/people?q=ana" },
  {
    method: "POST",
    path: "/api/auth/features/set-state",
    body: () => ({ key: KEY, mode: "on", optInAllowed: false }),
  },
  {
    method: "POST",
    path: "/api/auth/features/grant",
    body: () => ({ key: KEY, userId: "yui-ana" }),
  },
  {
    method: "POST",
    path: "/api/auth/features/revoke",
    body: () => ({ key: KEY, userId: "yui-ana" }),
  },
];

type CallOptions = Parameters<typeof call>[1];
type EnvOverride = NonNullable<CallOptions>["env"];

async function operatorLogin(env?: EnvOverride) {
  const jwt = await accessJwt(OPERATOR);
  const res = await call("/api/auth/cf-access/session", {
    method: "POST",
    jwt,
    headers: { origin: ORIGIN },
    ...(env ? { env } : {}),
  });
  expect(res.status).toBe(200);
  const cookie = cookiesOf(res);
  const row = await testEnv.DB.prepare('select id from "user" where email = ?')
    .bind(OPERATOR)
    .first<{ id: string }>();
  return { jwt, cookie, userId: row!.id };
}

function adminCall(route: AdminRoute, o: CallOptions = {}) {
  return call(route.path, {
    ...o,
    method: route.method,
    ...(route.body ? { body: route.body() } : {}),
  });
}

describe("features admin routes", () => {
  beforeEach(resetDb);

  for (const route of ADMIN_ROUTES) {
    describe(`${route.method} ${route.path}`, () => {
      const bad: [string, () => Promise<string | undefined>][] = [
        ["no JWT", async () => undefined],
        ["an expired JWT", () => accessJwt(OPERATOR, { expiresIn: -60 })],
        ["a JWT for another audience", () => accessJwt(OPERATOR, { aud: "other-aud" })],
        [
          "a JWT from another issuer",
          () => accessJwt(OPERATOR, { iss: "https://evil.cloudflareaccess.com" }),
        ],
        ["a JWT signed with another key", () => accessJwt(OPERATOR, { forged: true })],
        ["a JWT with no email claim", () => accessJwt(null)],
        ["a JWT with a whitespace-only email claim", () => accessJwt("   ")],
        ["a JWT with no expiry", () => accessJwt(OPERATOR, { noExp: true })],
      ];

      it.each(bad)("refuses a session with %s", async (_name, make) => {
        const { cookie } = await operatorLogin();
        const res = await adminCall(route, {
          cookie,
          jwt: await make(),
          headers: { origin: ORIGIN },
        });
        expect(res.status).toBe(401);
        expect(res.headers.get("cache-control")).toBe("no-store");
      });

      it("refuses with no session cookie even with an operator JWT", async () => {
        const jwt = await accessJwt(OPERATOR);
        const res = await adminCall(route, { jwt, headers: { origin: ORIGIN } });
        expect(res.status).toBe(401);
      });

      it("refuses a valid JWT of a non-operator for the session user", async () => {
        const { cookie } = await operatorLogin();
        const res = await adminCall(route, {
          cookie,
          jwt: await accessJwt(STRANGER),
          headers: { origin: ORIGIN },
        });
        expect(res.status).toBe(403);
      });

      it("refuses a valid JWT of another operator when the session belongs to someone else", async () => {
        const { cookie } = await operatorLogin();
        const res = await adminCall(route, {
          cookie,
          jwt: await accessJwt(SECOND_OPERATOR),
          env: { OPERATOR_EMAILS: `${OPERATOR},${SECOND_OPERATOR}` },
          headers: { origin: ORIGIN },
        });
        expect(res.status).toBe(403);
      });

      it("refuses when the Access config is empty", async () => {
        const { cookie } = await operatorLogin();
        for (const override of [{ ACCESS_AUD: "" }, { ACCESS_TEAM_DOMAIN: "" }]) {
          const res = await adminCall(route, {
            cookie,
            jwt: await accessJwt(OPERATOR),
            env: override,
            headers: { origin: ORIGIN },
          });
          expect(res.status, JSON.stringify(override)).toBe(503);
        }
      });

      it("allows the operator with a session and their own Access JWT", async () => {
        const { cookie, jwt } = await operatorLogin();
        const res = await adminCall(route, { cookie, jwt, headers: { origin: ORIGIN } });
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("no-store");
      });
    });
  }

  it("refuses an operator removed from OPERATOR_EMAILS after signing in with a valid JWT", async () => {
    const { cookie, jwt } = await operatorLogin();
    const res = await call("/api/auth/features/config", {
      jwt,
      cookie,
      env: { OPERATOR_EMAILS: "someone-else@example.com" },
      headers: { origin: ORIGIN },
    });
    expect(res.status).toBe(403);
  });

  it("declares cloud-sync off by default as the only flag", async () => {
    const { cookie, jwt } = await operatorLogin();
    const config = await call("/api/auth/features/config", {
      jwt,
      cookie,
      headers: { origin: ORIGIN },
    });
    expect(config.status).toBe(200);
    const configBody = (await config.json()) as {
      features: { key: string; default: boolean; labs: boolean }[];
    };
    expect(configBody.features).toEqual([{ key: KEY, default: false, labs: false }]);

    const list = await call("/api/auth/features/list", {
      jwt,
      cookie,
      headers: { origin: ORIGIN },
    });
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as {
      features: { key: string; mode: string; default: boolean }[];
    };
    expect(listBody.features.map((f) => [f.key, f.mode, f.default])).toEqual([
      [KEY, "targeted", false],
    ]);
  });

  it("lets the operator flip cloud-sync and evaluates features/me from the same D1", async () => {
    const { cookie, jwt } = await operatorLogin();
    const me = () => call("/api/auth/features/me", { jwt, cookie, headers: { origin: ORIGIN } });
    const before = await me();
    expect(before.status).toBe(200);
    expect(await before.json()).toMatchObject({ flags: { [KEY]: false } });

    const set = await call("/api/auth/features/set-state", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { key: KEY, mode: "on", optInAllowed: false },
    });
    expect(set.status).toBe(200);
    expect(await (await me()).json()).toMatchObject({ flags: { [KEY]: true } });

    const off = await call("/api/auth/features/set-state", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { key: KEY, mode: "off", optInAllowed: false },
    });
    expect(off.status).toBe(200);
    expect(await (await me()).json()).toMatchObject({ flags: { [KEY]: false } });
  });

  it("grants cloud-sync to a Yui Cloud userId that ops does not store in its user table", async () => {
    const { cookie, jwt } = await operatorLogin();
    const granted = await call("/api/auth/features/grant", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { key: KEY, userId: "yui-ana" },
    });
    expect(granted.status).toBe(200);

    const row = await testEnv.DB.prepare(
      'select "userId", "key", "source" from "featureGrant"',
    ).first<{ userId: string; key: string; source: string }>();
    expect(row).toEqual({ userId: "yui-ana", key: KEY, source: "granted" });
    const opsUser = await testEnv.DB.prepare('select id from "user" where id = ?')
      .bind("yui-ana")
      .first();
    expect(opsUser).toBeNull();

    const listed = await call(`/api/auth/features/grants?key=${KEY}`, {
      jwt,
      cookie,
      headers: { origin: ORIGIN },
    });
    expect(listed.status).toBe(200);
    const body = (await listed.json()) as {
      grants: { userId: string; user: { id: string; email: string; name: string } | null }[];
    };
    expect(body.grants).toEqual([
      expect.objectContaining({
        userId: "yui-ana",
        user: expect.objectContaining({ id: "yui-ana", email: "ana@example.com", name: "Ana" }),
      }),
    ]);
  });

  it("degrades to unlinked mode when the Yui Cloud link is unset or invalid", async () => {
    const { cookie, jwt } = await operatorLogin();
    const complained = vi.spyOn(console, "error").mockImplementation(() => {});
    const shortSecret = "tiny-secret";
    for (const env of [
      { OPS_API_SECRET: undefined },
      { OPS_API_SECRET: shortSecret },
      { YUI_CLOUD_URL: "" },
      { YUI_CLOUD_URL: `${CLOUD_URL}/base` },
      { YUI_CLOUD_URL: "http://cloud.test" },
    ]) {
      const config = await call("/api/auth/features/config", {
        jwt,
        cookie,
        env,
        headers: { origin: ORIGIN },
      });
      expect(config.status, JSON.stringify(env)).toBe(200);
      expect(await config.json()).toMatchObject({ peopleSearch: false });

      const people = await call("/api/auth/features/people?q=ana", {
        jwt,
        cookie,
        env,
        headers: { origin: ORIGIN },
      });
      expect(people.status).toBe(400);
      expect(await people.json()).toMatchObject({ code: "USER_LOOKUP_UNAVAILABLE" });
    }
    const grant = await call("/api/auth/features/grant", {
      method: "POST",
      jwt,
      cookie,
      env: { OPS_API_SECRET: undefined },
      headers: { origin: ORIGIN },
      body: { key: KEY, email: "ana@example.com" },
    });
    expect(grant.status).toBe(404);
    expect(api.asked).toEqual([]);
    expect(complained.mock.calls.join()).not.toContain(shortSecret);
  });

  it("says the search failed rather than that nobody matched", async () => {
    const { cookie, jwt } = await operatorLogin();
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.answer = async () => Response.json({}, { status: 401 });

    const res = await call("/api/auth/features/people?q=ana", {
      jwt,
      cookie,
      headers: { origin: ORIGIN },
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "USER_LOOKUP_FAILED",
      message: "Yui Cloud could not be searched. Try again.",
    });
  });

  it("still lists and removes grants when Yui Cloud cannot be reached", async () => {
    const { cookie, jwt } = await operatorLogin();
    const granted = await call("/api/auth/features/grant", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { key: KEY, userId: "yui-ana" },
    });
    expect(granted.status).toBe(200);

    vi.spyOn(console, "error").mockImplementation(() => {});
    api.answer = async () => Promise.reject(new TypeError("down"));

    const list = await call(`/api/auth/features/grants?key=${KEY}`, {
      jwt,
      cookie,
      headers: { origin: ORIGIN },
    });
    expect(list.status).toBe(200);
    const body = (await list.json()) as {
      grants: { userId: string; user: unknown }[];
    };
    expect(body.grants).toEqual([expect.objectContaining({ userId: "yui-ana", user: null })]);

    const revoke = await call("/api/auth/features/revoke", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { key: KEY, userId: "yui-ana" },
    });
    expect(revoke.status).toBe(200);
    expect(await revoke.json()).toEqual({ revoked: true });
  });

  it("asks Yui Cloud with the secret over POST, following no redirect", async () => {
    const { cookie, jwt } = await operatorLogin();
    const granted = await call("/api/auth/features/grant", {
      method: "POST",
      jwt,
      cookie,
      headers: { origin: ORIGIN },
      body: { key: KEY, email: "ana@example.com" },
    });
    expect(granted.status).toBe(200);

    expect(api.asked).toHaveLength(1);
    const [{ route, body, init }] = api.asked as [(typeof api.asked)[number]];
    expect([route, body]).toEqual(["users.findByEmail", { email: "ana@example.com" }]);
    expect(init).toMatchObject({ method: "POST", redirect: "manual" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("sends the secret to a bare https origin only, with loopback http allowed", async () => {
    const { cookie, jwt } = await operatorLogin();
    const complained = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const YUI_CLOUD_URL of [
      `${CLOUD_URL}?`,
      `${CLOUD_URL}#`,
      `${CLOUD_URL}?a=1`,
      `${CLOUD_URL}#a`,
      `${CLOUD_URL}/base`,
      "https://ada:hunter2@cloud.test",
      "http://cloud.test",
      "cloud.test",
    ]) {
      const config = await call("/api/auth/features/config", {
        jwt,
        cookie,
        env: { YUI_CLOUD_URL },
        headers: { origin: ORIGIN },
      });
      expect(await config.json(), YUI_CLOUD_URL).toMatchObject({ peopleSearch: false });
    }
    expect(api.asked).toEqual([]);
    expect(complained.mock.calls.join()).not.toContain("hunter2");

    for (const YUI_CLOUD_URL of ["http://localhost:3000", "http://127.0.0.1:3211"]) {
      const config = await call("/api/auth/features/config", {
        jwt,
        cookie,
        env: { YUI_CLOUD_URL },
        headers: { origin: ORIGIN },
      });
      expect(await config.json(), YUI_CLOUD_URL).toMatchObject({ peopleSearch: true });
    }

    const found = await call("/api/auth/features/people?q=ana", {
      jwt,
      cookie,
      env: { YUI_CLOUD_URL: "HTTPS://CLOUD.TEST/" },
      headers: { origin: ORIGIN },
    });
    expect(found.status).toBe(200);
    expect(api.asked).toHaveLength(1);
  });

  it("names more people than one request may ask about", async () => {
    const { cookie, jwt } = await operatorLogin();
    const insert = testEnv.DB.prepare(
      `insert into "featureGrant" ("id", "key", "userId", "source", "createdAt")
       values (?, ?, ?, 'granted', '2026-01-01T00:00:00.000Z')`,
    );
    await testEnv.DB.batch(
      Array.from({ length: 150 }, (_, i) => insert.bind(`g${i}`, KEY, `yui-${i}`)),
    );

    const res = await call(`/api/auth/features/grants?key=${KEY}&limit=150`, {
      jwt,
      cookie,
      headers: { origin: ORIGIN },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { grants: unknown[] };
    expect(body.grants).toHaveLength(150);
    expect(api.asked.map((request) => (request.body.ids as string[]).length)).toEqual([100, 50]);
  });
});
