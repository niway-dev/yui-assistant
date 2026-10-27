import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { csrfGuard } from "./csrf";

const app = new Hono();
app.use(
  "/api/v1/*",
  csrfGuard(() => ["https://askyui.app", "yui:/"]),
);
app.all("/api/v1/*", (c) => c.json({ ok: true }));

const send = (method: string, headers: Record<string, string> = {}) =>
  app.request("/api/v1/account/plan/cancel", { method, headers });

describe("csrfGuard", () => {
  it("refuses a cross-origin POST", async () => {
    expect((await send("POST", { origin: "https://evil.example" })).status).toBe(403);
  });
  it("refuses Origin null", async () => {
    expect((await send("POST", { origin: "null" })).status).toBe(403);
  });
  it("refuses a cross-site POST with no Origin", async () => {
    expect((await send("POST", { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });
  it("allows the web origin", async () => {
    expect((await send("POST", { origin: "https://askyui.app" })).status).toBe(200);
  });
  it("allows the desktop origin and a bearer token", async () => {
    expect((await send("POST", { origin: "yui:/", authorization: "Bearer abc" })).status).toBe(200);
    expect((await send("POST", { authorization: "Bearer abc" })).status).toBe(200);
  });
  it("allows a bearer token even from a foreign origin (a page cannot set it cross-site)", async () => {
    expect(
      (await send("POST", { origin: "https://evil.example", authorization: "Bearer abc" })).status,
    ).toBe(200);
  });
  it("never blocks safe methods", async () => {
    expect((await send("GET", { origin: "https://evil.example" })).status).toBe(200);
  });
});
