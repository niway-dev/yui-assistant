import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SECRET, api, CLOUD_URL } from "./fake-api";
import { YuiCloudApiError, yuiUsersClient } from "../src/yui-people";

const ENV = { YUI_CLOUD_URL: CLOUD_URL, OPS_API_SECRET: API_SECRET };

describe("yuiUsersClient", () => {
  afterEach(() => vi.restoreAllMocks());

  it("needs a bare https origin and a long enough secret", () => {
    const complained = vi.spyOn(console, "error").mockImplementation(() => {});
    const rejected: { YUI_CLOUD_URL?: string; OPS_API_SECRET?: string }[] = [
      { OPS_API_SECRET: API_SECRET },
      { YUI_CLOUD_URL: "   ", OPS_API_SECRET: API_SECRET },
      { YUI_CLOUD_URL: CLOUD_URL },
      { YUI_CLOUD_URL: CLOUD_URL, OPS_API_SECRET: "tiny-secret" },
      { YUI_CLOUD_URL: `${CLOUD_URL}?`, OPS_API_SECRET: API_SECRET },
      { YUI_CLOUD_URL: `${CLOUD_URL}#`, OPS_API_SECRET: API_SECRET },
      { YUI_CLOUD_URL: `${CLOUD_URL}?a=1`, OPS_API_SECRET: API_SECRET },
      { YUI_CLOUD_URL: `${CLOUD_URL}#a`, OPS_API_SECRET: API_SECRET },
      { YUI_CLOUD_URL: `${CLOUD_URL}/base`, OPS_API_SECRET: API_SECRET },
      { YUI_CLOUD_URL: "https://ada:hunter2@cloud.test", OPS_API_SECRET: API_SECRET },
      { YUI_CLOUD_URL: "http://cloud.test", OPS_API_SECRET: API_SECRET },
      { YUI_CLOUD_URL: "cloud.test", OPS_API_SECRET: API_SECRET },
    ];
    for (const env of rejected) {
      expect(yuiUsersClient(env), JSON.stringify(env)).toBeUndefined();
    }
    expect(complained.mock.calls.join()).not.toContain("hunter2");
    expect(complained.mock.calls.join()).not.toContain("tiny-secret");

    for (const YUI_CLOUD_URL of ["http://localhost:3000", "http://127.0.0.1:3211"]) {
      expect(yuiUsersClient({ YUI_CLOUD_URL, OPS_API_SECRET: API_SECRET })).toBeDefined();
    }
  });

  it("accepts an uppercase https origin without a trailing path", async () => {
    const client = yuiUsersClient({
      YUI_CLOUD_URL: "HTTPS://CLOUD.TEST/",
      OPS_API_SECRET: API_SECRET,
    })!;
    await client.listPeople({});
    expect(api.asked).toHaveLength(1);
    expect(api.asked[0]?.route).toBe("people.list");
  });

  it("batches findByIds in chunks of 100", async () => {
    const client = yuiUsersClient(ENV)!;
    const ids = Array.from({ length: 150 }, (_, i) => `yui-${i}`);
    ids[0] = "yui-ana";
    ids[120] = "yui-bea";
    const found = await client.findByIds(ids);
    expect(found.map((user) => user.id)).toEqual(["yui-ana", "yui-bea"]);
    expect(api.asked.map((entry) => entry.route)).toEqual(["users.findByIds", "users.findByIds"]);
    expect(api.asked.map((entry) => (entry.body.ids as string[]).length)).toEqual([100, 50]);
  });

  it("posts to the bare origin with the secret, follows no redirect and sets a timeout", async () => {
    const client = yuiUsersClient(ENV)!;
    await client.listPeople({});
    const [{ route, body, init }] = api.asked as [(typeof api.asked)[number]];
    expect(route).toBe("people.list");
    expect(body).toEqual({});
    expect(init).toMatchObject({ method: "POST", redirect: "manual" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(init.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${API_SECRET}`);
    expect(headers.get("content-type")).toBe("application/json");
  });

  it("turns network and timeout failures into YuiCloudApiError with status 0", async () => {
    const complained = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = yuiUsersClient(ENV)!;

    api.answer = () => Promise.reject(new TypeError("down"));
    const down = client.listPeople({});
    await expect(down).rejects.toBeInstanceOf(YuiCloudApiError);
    await expect(down).rejects.toMatchObject({ route: "people.list", status: 0 });

    api.answer = () => Promise.reject(new DOMException("timed out", "TimeoutError"));
    await expect(client.getPerson("yui-ana")).rejects.toMatchObject({
      route: "people.get",
      status: 0,
    });
    expect(complained.mock.calls.join()).not.toContain(API_SECRET);
  });

  it("reports HTTP failures, unreadable answers and malformed answers as typed errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = yuiUsersClient(ENV)!;

    api.answer = async () => Response.json({ error: "nope" }, { status: 500 });
    await expect(client.listPeople({})).rejects.toMatchObject({
      route: "people.list",
      status: 500,
    });

    api.answer = async () => new Response("<html>", { status: 200 });
    await expect(client.search("ana")).rejects.toMatchObject({
      route: "users.search",
      status: 200,
    });

    api.answer = async () => Response.json({ people: [{ id: "yui-ana" }], nextCursor: null });
    await expect(client.listPeople({})).rejects.toMatchObject({
      route: "people.list",
      status: 200,
    });
  });

  it("validates every people, plan and device answer with the shared schemas", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = yuiUsersClient(ENV)!;

    api.answer = async () =>
      Response.json({
        person: {
          id: "yui-ana",
          email: "ana@example.com",
          name: "Ana",
          createdAt: 1,
          blocked: false,
          plan: { kind: "cloud", status: "paused", trialEndsAt: null, updatedAt: 2 },
          activeDeviceCount: 0,
          devices: [],
        },
      });
    await expect(client.getPerson("yui-ana")).rejects.toMatchObject({
      route: "people.get",
      status: 200,
    });

    api.answer = async () => Response.json({ found: "yes" });
    await expect(
      client.blockPerson({ id: "yui-ana", actorEmail: "operator@example.com" }),
    ).rejects.toMatchObject({ route: "people.block", status: 200 });

    api.answer = async () => Response.json({ found: true, plan: { kind: "cloud" } });
    await expect(
      client.setPlan({
        userId: "yui-ana",
        kind: "cloud",
        status: "active",
        trialEndsAt: null,
        actorEmail: "operator@example.com",
      }),
    ).rejects.toMatchObject({ route: "plans.set", status: 200 });

    api.answer = async () => Response.json({ found: true });
    await expect(
      client.revokeDevice({
        userId: "yui-ana",
        deviceId: "dev",
        actorEmail: "operator@example.com",
      }),
    ).rejects.toMatchObject({ route: "devices.revoke", status: 200 });
  });

  it("sends only the declared bodies for every new route", async () => {
    const client = yuiUsersClient(ENV)!;
    await client.listPeople({ query: "ana", cursor: "next" });
    await client.getPerson("yui-ana");
    await client.blockPerson({ id: "yui-ana", actorEmail: "op@example.com" });
    await client.unblockPerson({ id: "yui-ana", actorEmail: "op@example.com" });
    await client.setPlan({
      userId: "yui-ana",
      kind: "cloud",
      status: "active",
      trialEndsAt: 123,
      actorEmail: "op@example.com",
    });
    await client.clearPlan({ userId: "yui-ana", actorEmail: "op@example.com" });
    await client.revokeDevice({
      userId: "yui-ana",
      deviceId: "dev-ana-1",
      actorEmail: "op@example.com",
    });
    expect(api.asked.map(({ route, body }) => [route, body])).toEqual([
      ["people.list", { query: "ana", cursor: "next" }],
      ["people.get", { id: "yui-ana" }],
      ["people.block", { id: "yui-ana", actorEmail: "op@example.com" }],
      ["people.unblock", { id: "yui-ana", actorEmail: "op@example.com" }],
      [
        "plans.set",
        {
          userId: "yui-ana",
          kind: "cloud",
          status: "active",
          trialEndsAt: 123,
          actorEmail: "op@example.com",
        },
      ],
      ["plans.clear", { userId: "yui-ana", actorEmail: "op@example.com" }],
      [
        "devices.revoke",
        { userId: "yui-ana", deviceId: "dev-ana-1", actorEmail: "op@example.com" },
      ],
    ]);
  });

  it("keeps only the declared fields from a valid answer", async () => {
    const client = yuiUsersClient(ENV)!;
    api.answer = async () =>
      Response.json({
        people: [
          {
            id: "yui-ana",
            email: "ana@example.com",
            name: "Ana",
            createdAt: 1,
            blocked: false,
            plan: null,
            activeDeviceCount: 0,
            extra: "drop",
          },
        ],
        nextCursor: null,
        extra: "drop",
      });
    await expect(client.listPeople({})).resolves.toEqual({
      people: [
        {
          id: "yui-ana",
          email: "ana@example.com",
          name: "Ana",
          createdAt: 1,
          blocked: false,
          plan: null,
          activeDeviceCount: 0,
        },
      ],
      nextCursor: null,
    });
  });
});
