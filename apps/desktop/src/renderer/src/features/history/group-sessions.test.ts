import { describe, expect, it } from "vitest";
import type { MeetingDto, SessionSummary } from "@shared/types";
import { groupSessionsByMeeting, isShortCall } from "./group-sessions";

function call(sessionId: string, day: number, meetingSlug?: string | null): SessionSummary {
  const startedAt = Date.UTC(2026, 8, day, 10);
  return {
    sessionId,
    profileSlug: "sales",
    startedAt,
    endedAt: startedAt + 30 * 60_000,
    digest: { status: "complete", attempts: 1 },
    ...(meetingSlug === undefined ? {} : { meetingSlug }),
  };
}

const MEETINGS: MeetingDto[] = [
  { slug: "weekly", name: "Weekly", createdAt: 1 },
  { slug: "launch", name: "Launch", createdAt: 2 },
];

describe("groupSessionsByMeeting", () => {
  it("puts a thread's calls oldest first and the unassigned ones newest first", () => {
    const { threads, unassigned } = groupSessionsByMeeting(
      [
        call("w2", 9, "weekly"),
        call("w1", 1, "weekly"),
        call("u1", 2),
        call("u2", 7, null),
        call("l1", 4, "launch"),
      ],
      MEETINGS,
    );

    expect(threads.map((thread) => thread.name)).toEqual(["Launch", "Weekly"]);
    expect(threads[1]!.calls.map((c) => c.sessionId)).toEqual(["w1", "w2"]);
    expect(unassigned.map((c) => c.sessionId)).toEqual(["u2", "u1"]);
  });

  it("keeps a call whose thread no longer exists, under Not in a thread", () => {
    const { threads, unassigned } = groupSessionsByMeeting([call("x", 3, "gone")], MEETINGS);

    expect(unassigned.map((c) => c.sessionId)).toEqual(["x"]);
    expect(threads.every((thread) => thread.calls.length === 0)).toBe(true);
  });
});

describe("isShortCall", () => {
  it("is true only for a finished call under two minutes", () => {
    const base = call("a", 1);
    expect(isShortCall({ ...base, endedAt: base.startedAt + 119_000 })).toBe(true);
    expect(isShortCall({ ...base, endedAt: base.startedAt + 120_000 })).toBe(false);
    expect(isShortCall({ ...base, endedAt: null })).toBe(false);
  });
});
