import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFlagDecisions } from "../src/flag-decisions";
import type { Env } from "../src/worker";
import { API_SECRET } from "./fake-api";
import {
  accessJwt,
  call,
  cookiesOf,
  expectSecurityHeaders,
  OPERATOR,
  ORIGIN,
  resetDb,
  testEnv,
} from "./helpers";

const read = (userId?: string) => readFlagDecisions(testEnv.DB, userId);

const PATH = "/internal/flag-decisions";
const KEY = "cloud-sync";
const bearer = { authorization: `Bearer ${API_SECRET}` };

/** Acts the way the panel does, so a change in how the kit stores it fails here. */
async function panel(path: string, body?: unknown, env?: Partial<Env>) {
  const jwt = await accessJwt(OPERATOR);
  const session = await call("/api/auth/cf-access/session", {
    method: "POST",
    jwt,
    headers: { origin: ORIGIN },
  });
  return call(`/api/auth/features/${path}`, {
    method: body ? "POST" : "GET",
    jwt,
    cookie: cookiesOf(session),
    headers: { origin: ORIGIN },
    body,
    env,
  });
}

async function setMode(key: string, mode: "on" | "off" | "targeted") {
  const res = await panel("set-state", { key, mode, optInAllowed: false });
  expect(res.status).toBe(200);
}

const grantAna = () => panel("grant", { key: KEY, email: "ana@example.com" });
const peopleIn = async (res: Response) =>
  (
    (await res.json()) as {
      grants: { userId: string; user: { email: string } | null }[];
    }
  ).grants;

describe("FlagDecisions", () => {
  beforeEach(resetDb);

  it("decides nothing before a switch is saved", async () => {
    expect(await read()).toEqual({});
  });

  it("reports On and Off as saved in the panel", async () => {
    await setMode(KEY, "on");
    expect(await read()).toEqual({ [KEY]: "on" });
    await setMode(KEY, "off");
    expect(await read()).toEqual({ [KEY]: "off" });
  });

  it("stops deciding when a switch goes back to Targeted", async () => {
    await setMode(KEY, "on");
    await setMode(KEY, "targeted");
    expect(await read()).toEqual({});
  });

  it("ignores stored flags the registry no longer has", async () => {
    await testEnv.DB.prepare(
      `insert into "featureState" ("id", "key", "mode", "optInAllowed", "updatedAt")
       values ('old', 'retired-flag', 'on', 0, '2026-01-01T00:00:00.000Z')`,
    ).run();
    expect(await read()).toEqual({});
  });
});

describe("GET /internal/flag-decisions", () => {
  beforeEach(resetDb);

  it("answers the secret without an Access JWT, for one person or nobody", async () => {
    await grantAna();

    for (const [query, flags] of [
      ["?userId=yui-ana", { [KEY]: "on" }],
      ["?userId=yui-bea", {}],
      ["", {}],
    ] as const) {
      const res = await call(`${PATH}${query}`, { headers: bearer });
      expect(res.status, query).toBe(200);
      expect(await res.json()).toEqual(flags);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expectSecurityHeaders(res);
    }
  });

  it("lets a global Off or On win over a targeted grant", async () => {
    await grantAna();
    await setMode(KEY, "off");
    expect(await read("yui-ana")).toEqual({ [KEY]: "off" });
    expect(await (await call(`${PATH}?userId=yui-ana`, { headers: bearer })).json()).toEqual({
      [KEY]: "off",
    });

    await setMode(KEY, "on");
    expect(await read("yui-ana")).toEqual({ [KEY]: "on" });
    expect(await read("yui-bea")).toEqual({ [KEY]: "on" });
    expect(await (await call(`${PATH}?userId=yui-bea`, { headers: bearer })).json()).toEqual({
      [KEY]: "on",
    });
  });

  it("refuses a missing or wrong bearer, even from a signed-in operator", async () => {
    const jwt = await accessJwt(OPERATOR);
    for (const authorization of [
      "",
      "Bearer ",
      "Bearer wrong",
      `Bearer ${API_SECRET}x`,
      `Bearer ${API_SECRET.slice(0, -1)}`,
      API_SECRET,
    ]) {
      for (const access of [undefined, jwt]) {
        const res = await call(PATH, {
          headers: authorization ? { authorization } : {},
          ...(access ? { jwt: access } : {}),
        });
        expect(res.status, authorization).toBe(401);
        expect(await res.json()).toEqual({ error: "unauthorized" });
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(res.headers.get("www-authenticate")).toBe("Bearer");
      }
    }
  });

  it("skips Access for that method and path only", async () => {
    for (const [method, path] of [
      ["POST", PATH],
      ["HEAD", PATH],
      ["DELETE", PATH],
      ["OPTIONS", PATH],
      ["GET", `${PATH}/`],
      ["GET", `${PATH}/x`],
      ["GET", `/${PATH}`],
      ["GET", "/internal//flag-decisions"],
      ["GET", "/internal%2Fflag-decisions"],
      ["GET", "/internal/flag%2Ddecisions"],
      ["GET", "/INTERNAL/flag-decisions"],
      ["GET", "/internal/"],
      ["GET", `/api${PATH}`],
    ] as const) {
      const res = await call(path, { method, headers: bearer });
      expect(res.status, `${method} ${path}`).toBe(401);
      if (method !== "HEAD") {
        expect(await res.json(), path).toEqual({ error: "access_jwt_required" });
      }
    }
  });

  it("does not exist to the API without a secret of 32 characters", async () => {
    const complained = vi.spyOn(console, "error").mockImplementation(() => {});
    const short = "x".repeat(31);
    for (const OPS_API_SECRET of [undefined, "", short, short]) {
      const res = await call(PATH, {
        headers: { authorization: `Bearer ${OPS_API_SECRET}` },
        env: { OPS_API_SECRET },
      });
      expect(res.status, String(OPS_API_SECRET)).toBe(401);
      expect(await res.json()).toEqual({ error: "access_jwt_required" });
    }
    expect(complained).toHaveBeenCalledTimes(1);
    expect(complained.mock.calls.join()).not.toContain(short);
  });

  it("says it is unavailable, and logs no user id, when the database fails", async () => {
    const complained = vi.spyOn(console, "error").mockImplementation(() => {});
    const DB = {
      prepare: () => ({ bind: () => ({}) }),
      batch: () => Promise.reject(new Error("yui-ana")),
    } as unknown as D1Database;

    const res = await call(`${PATH}?userId=yui-ana`, { headers: bearer, env: { DB } });

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(complained.mock.calls.join()).not.toContain("yui-ana");
  });
});

describe("Manage people", () => {
  beforeEach(resetDb);

  it("turns cloud-sync on only for the Yui Cloud account that was added", async () => {
    expect((await grantAna()).status).toBe(200);
    expect(await read("yui-ana")).toEqual({ [KEY]: "on" });
    expect(await read("yui-bea")).toEqual({});
    expect(await read()).toEqual({});
  });

  it("keeps the person's access under Targeted, and lets On and Off win over it", async () => {
    await grantAna();
    await setMode(KEY, "targeted");
    expect(await read("yui-ana")).toEqual({ [KEY]: "on" });
    await setMode(KEY, "off");
    expect(await read("yui-ana")).toEqual({ [KEY]: "off" });
    await setMode(KEY, "on");
    expect(await read("yui-bea")).toEqual({ [KEY]: "on" });
  });

  it("stops deciding for someone who was removed", async () => {
    await grantAna();
    expect((await panel("revoke", { key: KEY, userId: "yui-ana" })).status).toBe(200);
    expect(await read("yui-ana")).toEqual({});
  });

  it("refuses an email with no Yui Cloud account, the operator's own included", async () => {
    for (const email of ["nobody@example.com", OPERATOR]) {
      expect((await panel("grant", { key: KEY, email })).status).toBe(404);
    }
  });

  it("lists people by their Yui Cloud email", async () => {
    await grantAna();
    expect(await peopleIn(await panel(`grants?key=${KEY}`))).toEqual([
      expect.objectContaining({
        userId: "yui-ana",
        user: expect.objectContaining({ email: "ana@example.com" }),
      }),
    ]);
  });
});
