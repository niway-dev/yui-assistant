import { describe, expect, it } from "vitest";
import type { MeetingThread, SessionSummary } from "@shared/types";
import { orderThreadsByActivity, splitCallsByThread } from "./thread-calls";

function call(sessionId: string, startedAt: number, threadId?: string): SessionSummary {
  return {
    sessionId,
    profileSlug: "sales",
    startedAt,
    endedAt: startedAt + 60_000,
    digest: { status: "complete", attempts: 1 },
    ...(threadId ? { threadId } : {}),
  };
}

function thread(id: string, createdAt = 0): MeetingThread {
  return {
    id,
    name: id,
    defaultProfileSlug: null,
    preparation: "",
    commitments: [],
    decisions: [],
    proposals: [],
    createdAt,
    updatedAt: createdAt,
  };
}

describe("splitCallsByThread", () => {
  it("puts calls with no thread — every call stored before threads — under Not in a thread", () => {
    const { byThread, ungrouped } = splitCallsByThread(
      [call("a", 1), call("b", 3, "t-acme"), call("c", 2)],
      [thread("t-acme")],
    );
    expect(ungrouped.map((item) => item.sessionId)).toEqual(["c", "a"]);
    expect(byThread.get("t-acme")?.map((item) => item.sessionId)).toEqual(["b"]);
  });

  it("never groups by profile: two Sales calls in different threads stay apart", () => {
    const { byThread } = splitCallsByThread(
      [call("a", 1, "t-acme"), call("b", 2, "t-beacon")],
      [thread("t-acme"), thread("t-beacon")],
    );
    expect(byThread.get("t-acme")?.map((item) => item.sessionId)).toEqual(["a"]);
    expect(byThread.get("t-beacon")?.map((item) => item.sessionId)).toEqual(["b"]);
  });

  it("treats a call naming a missing thread as not in a thread", () => {
    const { ungrouped } = splitCallsByThread([call("a", 1, "t-gone")], []);
    expect(ungrouped.map((item) => item.sessionId)).toEqual(["a"]);
  });
});

describe("orderThreadsByActivity", () => {
  it("orders by newest call, else creation", () => {
    const threads = [thread("old", 1), thread("new", 50), thread("busy", 2)];
    const { byThread } = splitCallsByThread([call("x", 100, "busy")], threads);
    expect(orderThreadsByActivity(threads, byThread).map((item) => item.id)).toEqual([
      "busy",
      "new",
      "old",
    ]);
  });
});
