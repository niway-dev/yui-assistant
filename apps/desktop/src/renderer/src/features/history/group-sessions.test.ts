import { describe, expect, it } from "vitest";
import type { ProfileSummaryDto, SessionSummary } from "@shared/types";
import { groupSessionsByThread } from "./group-sessions";

const DAY = 24 * 60 * 60_000;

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
  { slug: "acme", name: "Acme — renewal", confidential: false },
  { slug: "tom", name: "Weekly with Tom", confidential: false },
];

describe("groupSessionsByThread", () => {
  it("puts each profile's calls in one thread, newest first, and orders threads by their last call", () => {
    const { threads } = groupSessionsByThread(
      [call("a1", "acme", 1), call("t1", "tom", 5), call("a2", "acme", 9)],
      PROFILES,
    );

    expect(threads.map((thread) => thread.name)).toEqual(["Acme — renewal", "Weekly with Tom"]);
    expect(threads[0]!.calls.map((c) => c.sessionId)).toEqual(["a2", "a1"]);
    expect(threads[0]!.since).toBe(Date.UTC(2026, 8, 1, 10));
    expect(threads[0]!.last).toBe(Date.UTC(2026, 8, 9, 10));
  });

  it("keeps quick calls out of every thread", () => {
    const { threads, loose } = groupSessionsByThread(
      [call("q1", "quick-call", 2), call("a1", "acme", 1), call("q2", "quick-call", 4)],
      PROFILES,
    );

    expect(threads.map((thread) => thread.slug)).toEqual(["acme"]);
    expect(loose.map((c) => c.sessionId)).toEqual(["q2", "q1"]);
  });

  it("keeps a deleted profile's calls, under its slug, marked as no longer continuable", () => {
    const { threads } = groupSessionsByThread([call("g1", "gone", 3)], PROFILES);

    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ name: "gone", exists: false });
    expect(threads[0]!.since).toBe(threads[0]!.last);
    expect(threads[0]!.since - Date.UTC(2026, 8, 3, 10)).toBeLessThan(DAY);
  });

  it("is empty for no sessions", () => {
    expect(groupSessionsByThread([], PROFILES)).toEqual({ threads: [], loose: [] });
  });
});
