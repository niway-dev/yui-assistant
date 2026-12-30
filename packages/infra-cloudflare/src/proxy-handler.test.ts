import { describe, expect, test, vi } from "vitest";

import {
  CF_CONNECTING_IP_HEADER,
  CLIENT_IP_HEADER,
  createProxyHandler,
  PROXY_SECRET_HEADER,
} from "./proxy-handler";

const BACKEND = "https://yui.convex.site";

function request(path = "/api/v1/account?tab=plan", headers: Record<string, string> = {}) {
  return new Request(`https://askyui.app${path}`, { headers });
}

describe("createProxyHandler", () => {
  test("forwards the path and query and strips Domain from cookies", async () => {
    let seen: Request | undefined;
    const headers = new Headers();
    headers.append("set-cookie", "session=abc; Domain=.askyui.app; Path=/; HttpOnly");
    headers.append("set-cookie", "other=def; Path=/");
    const handler = createProxyHandler({
      backendUrl: BACKEND,
      fetchFn: async (input) => {
        seen = input;
        return new Response("ok", { status: 201, headers });
      },
    });

    const response = await handler(request());

    expect(seen?.url).toBe(`${BACKEND}/api/v1/account?tab=plan`);
    expect(response.status).toBe(201);
    expect(response.headers.getSetCookie()).toEqual([
      "session=abc; Path=/; HttpOnly",
      "other=def; Path=/",
    ]);
  });

  test("sets the trusted proxy headers when a secret is configured", async () => {
    let seen: Request | undefined;
    const handler = createProxyHandler({
      backendUrl: BACKEND,
      proxySecret: "shared-secret",
      fetchFn: async (input) => {
        seen = input;
        return new Response("ok");
      },
    });

    await handler(
      request("/", {
        [CF_CONNECTING_IP_HEADER]: "203.0.113.9",
        // A caller must not be able to choose either trusted header.
        [CLIENT_IP_HEADER]: "198.51.100.1",
        [PROXY_SECRET_HEADER]: "forged",
      }),
    );

    expect(seen?.headers.get(CLIENT_IP_HEADER)).toBe("203.0.113.9");
    expect(seen?.headers.get(PROXY_SECRET_HEADER)).toBe("shared-secret");
  });

  test("drops forged trusted headers and omits missing values", async () => {
    let seen: Request | undefined;
    const handler = createProxyHandler({
      backendUrl: BACKEND,
      fetchFn: async (input) => {
        seen = input;
        return new Response("ok");
      },
    });

    await handler(
      request("/", {
        [CLIENT_IP_HEADER]: "198.51.100.1",
        [PROXY_SECRET_HEADER]: "forged",
      }),
    );

    expect(seen?.headers.has(CLIENT_IP_HEADER)).toBe(false);
    expect(seen?.headers.has(PROXY_SECRET_HEADER)).toBe(false);
  });

  test("forwards the host and protocol only when forwardedHeaders is enabled", async () => {
    const seen: Request[] = [];
    const fetchFn = async (input: Request) => {
      seen.push(input);
      return new Response("ok");
    };

    await createProxyHandler({ backendUrl: BACKEND, fetchFn, forwardedHeaders: true })(request());
    await createProxyHandler({ backendUrl: BACKEND, fetchFn })(request());

    const [forwarded, plain] = seen;
    expect(forwarded?.headers.get("x-forwarded-host")).toBe("askyui.app");
    expect(forwarded?.headers.get("x-forwarded-proto")).toBe("https");
    expect(plain?.headers.has("x-forwarded-host")).toBe(false);
    expect(plain?.headers.has("x-forwarded-proto")).toBe(false);
  });

  test("answers 500 when the backend fetch fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const handler = createProxyHandler({
      backendUrl: BACKEND,
      fetchFn: async () => {
        throw new Error("network down");
      },
    });

    const response = await handler(request());

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("Internal Server Error");
    expect(consoleError).toHaveBeenCalledWith("[proxy] ERROR:", "network down");
    consoleError.mockRestore();
  });
});
