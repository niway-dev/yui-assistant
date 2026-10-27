import { describe, expect, it } from "vitest";
import { collect, renderFile } from "./generate-notices";

describe("generate-notices", () => {
  const entries = collect();

  it("covers the app's runtime dependencies and the libraries Vite bundles", () => {
    const names = entries.map((e) => e.name);
    expect(names).toContain("electron-updater");
    expect(names).toContain("react");
    expect(names).toContain("zod");
  });

  it("leaves out tooling and type-only packages that never reach out/", () => {
    const names = entries.map((e) => e.name);
    expect(names).not.toContain("vitest");
    expect(names).not.toContain("electron-builder");
    expect(names.some((name) => name.startsWith("@types/"))).toBe(false);
  });

  it("writes each package's license and its license text", () => {
    const file = renderFile(entries);
    expect(file).toContain("react@");
    expect(file).toMatch(/Permission is hereby granted/);
    expect(entries.every((e) => e.license !== "")).toBe(true);
  });
});
