import { afterEach, describe, expect, it, vi } from "vitest";
import {
  blockPerson,
  clearPlan,
  describeOpsError,
  formatDate,
  getPerson,
  isApiNotLinked,
  listPeople,
  OpsApiError,
  revokeDevice,
  setPlan,
  unblockPerson,
} from "../web/people-api";
import { pathForSection, sectionFromPath } from "../web/panel-section";

describe("people panel helpers", () => {
  afterEach(() => vi.restoreAllMocks());

  it("maps the panel section from and to the URL path", () => {
    expect(sectionFromPath("/")).toBe("features");
    expect(sectionFromPath("/people")).toBe("people");
    expect(sectionFromPath("/people/")).toBe("people");
    expect(sectionFromPath("/anything")).toBe("features");
    expect(pathForSection("people")).toBe("/people");
    expect(pathForSection("features")).toBe("/");
  });

  it("describes ops API errors without upstream detail", () => {
    expect(describeOpsError(new OpsApiError(503, "api_not_linked"))).toContain("not linked");
    expect(describeOpsError(new OpsApiError(502, "api_failed"))).toContain("did not answer");
    expect(describeOpsError(new OpsApiError(400, "invalid_request"))).toContain("not accepted");
    expect(describeOpsError(new OpsApiError(200, "invalid_response"))).toContain("unexpected");
    expect(describeOpsError(new OpsApiError(404, "not_found"))).toContain("no longer exists");
    expect(describeOpsError(new OpsApiError(403, "forbidden"))).toContain("no longer valid");
    expect(describeOpsError(new OpsApiError(403, "bad_origin"))).toContain("another site");
    expect(describeOpsError(new Error("secret upstream body"))).toBe(
      "Yui Ops is unavailable. Try again shortly.",
    );
    expect(isApiNotLinked(new OpsApiError(503, "api_not_linked"))).toBe(true);
    expect(isApiNotLinked(new OpsApiError(502, "api_failed"))).toBe(false);
    expect(isApiNotLinked(new Error("api_not_linked"))).toBe(false);
  });

  it("formats dates and reports an unknown timestamp", () => {
    expect(formatDate(Number.NaN)).toBe("Unknown date");
    expect(formatDate(Date.UTC(2026, 0, 2, 12))).toBe("Jan 2, 2026");
  });

  it("lists people with query parameters and keeps only declared fields", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        people: [
          {
            id: "yui-ana",
            email: "ana@example.com",
            name: "Ana",
            createdAt: 1,
            blocked: false,
            plan: {
              kind: "cloud",
              status: "trial",
              trialEndsAt: 2,
              updatedAt: 3,
              extra: "drop",
            },
            activeDeviceCount: 1,
            extra: "drop",
          },
        ],
        nextCursor: "next",
        extra: "drop",
      }),
    );
    await expect(listPeople({ query: "ana", cursor: "next" })).resolves.toEqual({
      people: [
        {
          id: "yui-ana",
          email: "ana@example.com",
          name: "Ana",
          createdAt: 1,
          blocked: false,
          plan: { kind: "cloud", status: "trial", trialEndsAt: 2, updatedAt: 3 },
          activeDeviceCount: 1,
        },
      ],
      nextCursor: "next",
    });
    const [path, init] = fetchSpy.mock.calls[0]!;
    expect(path).toBe("/api/ops/people?query=ana&cursor=next");
    expect(init).toMatchObject({ credentials: "same-origin" });
  });

  it("gets one person and encodes the account id", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        person: {
          id: "yui-ana",
          email: "ana@example.com",
          name: "Ana",
          createdAt: 1,
          blocked: false,
          plan: null,
          activeDeviceCount: 0,
          devices: [
            {
              deviceId: "dev-ana-1",
              name: "Ana's MacBook Pro",
              osVersion: "15.2",
              appVersion: "0.4.0",
              lastCheckAt: 4,
              revokedAt: null,
              createdAt: 5,
            },
          ],
        },
      }),
    );
    const result = await getPerson("yui/ana");
    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/api/ops/people/yui%2Fana");
    expect(result.person?.devices).toHaveLength(1);
    expect(result.person?.devices[0]?.deviceId).toBe("dev-ana-1");
  });

  it("posts the declared bodies for every mutation", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = String(input);
      if (path === "/api/ops/people/devices/revoke") {
        return Response.json({ found: true, alreadyRevoked: false });
      }
      if (path === "/api/ops/people/plan" || path === "/api/ops/people/plan/clear") {
        return Response.json({ found: true, plan: null });
      }
      return Response.json({ found: true });
    });

    await blockPerson("yui-ana");
    await unblockPerson("yui-ana");
    await setPlan({
      userId: "yui-ana",
      kind: "cloud",
      status: "active",
      trialEndsAt: null,
    });
    await clearPlan("yui-ana");
    await revokeDevice("yui-ana", "dev-ana-1");

    expect(fetchSpy.mock.calls.map(([path, init]) => [path, init?.method, init?.body])).toEqual([
      ["/api/ops/people/block", "POST", JSON.stringify({ id: "yui-ana" })],
      ["/api/ops/people/unblock", "POST", JSON.stringify({ id: "yui-ana" })],
      [
        "/api/ops/people/plan",
        "POST",
        JSON.stringify({
          userId: "yui-ana",
          kind: "cloud",
          status: "active",
          trialEndsAt: null,
        }),
      ],
      ["/api/ops/people/plan/clear", "POST", JSON.stringify({ userId: "yui-ana" })],
      [
        "/api/ops/people/devices/revoke",
        "POST",
        JSON.stringify({ userId: "yui-ana", deviceId: "dev-ana-1" }),
      ],
    ]);
  });

  it("rejects a 200 answer whose body is not the expected JSON", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("<html>", { status: 200 }));
    await expect(listPeople({})).rejects.toMatchObject({
      status: 200,
      code: "invalid_response",
    });

    vi.mocked(globalThis.fetch).mockResolvedValue(Response.json({ nope: true }));
    await expect(listPeople({})).rejects.toMatchObject({
      status: 200,
      code: "invalid_response",
    });
  });

  it("turns non-OK answers and network failures into OpsApiError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ error: "api_not_linked" }, { status: 503 }),
    );
    const unlinked = getPerson("yui-ana");
    await expect(unlinked).rejects.toBeInstanceOf(OpsApiError);
    await expect(unlinked).rejects.toMatchObject({ status: 503, code: "api_not_linked" });

    vi.mocked(globalThis.fetch).mockResolvedValue(
      Response.json({ error: "not_found" }, { status: 404 }),
    );
    await expect(getPerson("yui-missing")).rejects.toMatchObject({
      status: 404,
      code: "not_found",
    });

    vi.mocked(globalThis.fetch).mockResolvedValue(new Response("not json", { status: 502 }));
    await expect(listPeople({})).rejects.toMatchObject({ status: 502, code: "" });

    vi.mocked(globalThis.fetch).mockRejectedValue(new TypeError("network down"));
    await expect(listPeople({})).rejects.toMatchObject({ status: 0, code: "network_error" });
  });
});
