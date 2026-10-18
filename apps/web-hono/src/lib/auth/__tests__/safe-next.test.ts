import { describe, expect, it } from "vitest";
import { safeNext } from "../safe-next";

describe("safeNext", () => {
  it("keeps same-origin paths, with their query", () => {
    expect(safeNext("/plan")).toBe("/plan");
    expect(safeNext("/plan?plan=cloud")).toBe("/plan?plan=cloud");
    expect(safeNext("/activate?user_code=ABCD-EFGH")).toBe("/activate?user_code=ABCD-EFGH");
  });

  it("rejects absolute and protocol-relative URLs", () => {
    expect(safeNext("https://evil.test/plan")).toBeUndefined();
    expect(safeNext("http://evil.test")).toBeUndefined();
    expect(safeNext("//evil.test")).toBeUndefined();
    expect(safeNext("//evil.test/plan")).toBeUndefined();
    expect(safeNext("/\\evil.test")).toBeUndefined();
    expect(safeNext("javascript:alert(1)")).toBeUndefined();
  });

  it("rejects non-strings, empty values, relative paths and control characters", () => {
    expect(safeNext(undefined)).toBeUndefined();
    expect(safeNext(42)).toBeUndefined();
    expect(safeNext("")).toBeUndefined();
    expect(safeNext("plan")).toBeUndefined();
    expect(safeNext("/plan\n//evil.test")).toBeUndefined();
  });
});
