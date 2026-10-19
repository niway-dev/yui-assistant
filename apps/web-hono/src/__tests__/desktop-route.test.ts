import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/auth-client", () => ({ authClient: {} }));

import { Route } from "@/routes/auth.desktop";

const options = Route.options as {
  ssr?: unknown;
  validateSearch: (search: Record<string, unknown>) => Record<string, unknown>;
};

describe("/auth/desktop route", () => {
  it("is in the generated route tree and renders on the client only", () => {
    const tree = readFileSync("src/routeTree.gen.ts", "utf8");
    expect(tree).toContain("'/auth/desktop'");
    expect(options.ssr).toBe(false);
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
