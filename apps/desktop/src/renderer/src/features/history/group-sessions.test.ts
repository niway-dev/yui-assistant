import { describe, expect, it } from "vitest";
import type { ProfileSummaryDto, SessionSummary } from "@shared/types";
import { groupSessionsByProfile } from "./group-sessions";

function call(sessionId: string, profileSlug: string, day: number): SessionSummary {
  const startedAt = Date.UTC(2026, 8, day, 10);
  return {
    sessionId,
    profileSlug,
    startedAt,
    endedAt: startedAt + 30 * 60_000,
    digest: { status: "complete", attempts: 1 },
  };
}

const PROFILES: ProfileSummaryDto[] = [
  { slug: "sales", name: "Sales", confidential: false },
  { slug: "one-on-one", name: "1:1 support", confidential: false },
];

describe("groupSessionsByProfile", () => {
  it("collects each profile's calls, newest first, and orders profiles by their last call", () => {
    const { profiles } = groupSessionsByProfile(
      [call("s1", "sales", 1), call("o1", "one-on-one", 5), call("s2", "sales", 9)],
      PROFILES,
    );

    expect(profiles.map((group) => group.name)).toEqual(["Sales", "1:1 support"]);
    expect(profiles[0]!.calls.map((c) => c.sessionId)).toEqual(["s2", "s1"]);
    expect(profiles[0]!.since).toBe(Date.UTC(2026, 8, 1, 10));
    expect(profiles[0]!.last).toBe(Date.UTC(2026, 8, 9, 10));
  });

  it("keeps quick calls apart from every profile", () => {
    const { profiles, quickCalls } = groupSessionsByProfile(
      [call("q1", "quick-call", 2), call("s1", "sales", 1), call("q2", "quick-call", 4)],
      PROFILES,
    );

    expect(profiles.map((group) => group.slug)).toEqual(["sales"]);
    expect(quickCalls.map((c) => c.sessionId)).toEqual(["q2", "q1"]);
  });

  it("keeps a deleted profile's calls under its slug", () => {
    const { profiles } = groupSessionsByProfile([call("g1", "gone", 3)], PROFILES);

    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ name: "gone", exists: false });
  });

  it("is empty for no sessions", () => {
    expect(groupSessionsByProfile([], PROFILES)).toEqual({ profiles: [], quickCalls: [] });
  });
});
