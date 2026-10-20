import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/auth-client", () => ({ authClient: {} }));

import { Route as DesktopRoute } from "@/routes/auth.desktop";
import { Route as DoneRoute } from "@/routes/auth.desktop_.done";

type RouteOptions = {
  ssr?: unknown;
  validateSearch: (search: Record<string, unknown>) => Record<string, unknown>;
  head: (ctx?: unknown) => { meta: Record<string, string>[] };
};

const routes = [
  ["/auth/desktop", DesktopRoute.options as unknown as RouteOptions],
  ["/auth/desktop/done", DoneRoute.options as unknown as RouteOptions],
] as const;

describe.each(routes)("%s route", (path, options) => {
  it("is in the generated route tree and renders on the client only", () => {
    const tree = readFileSync("src/routeTree.gen.ts", "utf8");
    // The done page's route id carries the `_` that keeps it a sibling; its URL path does not.
    expect(tree).toContain(`path: '${path}'`);
    expect(options.ssr).toBe(false);
  });

  it("is kept out of search engines", () => {
    expect(options.head().meta).toContainEqual({ name: "robots", content: "noindex" });
  });

  it("passes the app's query through as strings", () => {
    const search = {
      client_id: "yui-desktop",
      state: "Ab3dEf6hIj9lMn2p",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    };
    expect(options.validateSearch(search)).toEqual(search);
  });

  it("does not throw on a page opened with no query", () => {
    expect(options.validateSearch({})).toEqual({});
  });
});
