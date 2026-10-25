import { describe, expect, it } from "vitest";
import { lastUsedByProfile, orderByRecent } from "./profile-order";

const profile = (slug: string) => ({ slug, name: slug, confidential: false, noteCount: 0 });

describe("orderByRecent", () => {
  it("puts the most recently used profile first and keeps unused ones in list order after", () => {
    const lastUsed = lastUsedByProfile([
      { profileSlug: "b", startedAt: 100 },
      { profileSlug: "c", startedAt: 300 },
      { profileSlug: "b", startedAt: 200 },
    ]);
    const ordered = orderByRecent(
      [profile("a"), profile("b"), profile("c"), profile("d")],
      lastUsed,
    );
    expect(ordered.map((p) => p.slug)).toEqual(["c", "b", "a", "d"]);
  });

  it("keeps the latest start per profile", () => {
    const lastUsed = lastUsedByProfile([
      { profileSlug: "a", startedAt: 5 },
      { profileSlug: "a", startedAt: 9 },
      { profileSlug: "a", startedAt: 7 },
    ]);
    expect(lastUsed.get("a")).toBe(9);
  });
});
