// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const rules = readFileSync(new URL("../public/_redirects", import.meta.url), "utf8")
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith("#"))
  .map((line) => line.split(/\s+/));

describe("public/_redirects (ADR-0052, decision 4)", () => {
  it("sends each typed account URL to the dashboard host with a permanent redirect", () => {
    expect(rules).toEqual([
      ["/activate", "https://dashboard.askyui.app/activate", "301"],
      ["/login", "https://dashboard.askyui.app/login", "301"],
      ["/account", "https://dashboard.askyui.app/login", "301"],
      ["/dashboard", "https://dashboard.askyui.app/plan", "301"],
      ["/features", "/en/features", "301"],
    ]);
  });

  it("uses no splat or placeholder, so the query string is forwarded untouched", () => {
    for (const [, destination] of rules) expect(destination).not.toMatch(/[*:]\w|\*/);
  });
});
