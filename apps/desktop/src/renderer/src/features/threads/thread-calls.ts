import type { MeetingThread, SessionSummary } from "@shared/types";

export interface CallsByThread {
  /** Thread id → its calls, newest first. Every thread has an entry, empty or not. */
  byThread: Map<string, SessionSummary[]>;
  /** Calls in no thread, newest first — including any naming a thread that no longer exists. */
  ungrouped: SessionSummary[];
}

/**
 * Splits stored sessions by the thread each one records (`threadId` on its
 * own `session.json`, ADR-0050). Nothing is inferred: a session with no
 * `threadId` is "Not in a thread", whatever profile it used.
 */
export function splitCallsByThread(
  sessions: readonly SessionSummary[],
  threads: readonly MeetingThread[],
): CallsByThread {
  const byThread = new Map<string, SessionSummary[]>(threads.map((thread) => [thread.id, []]));
  const ungrouped: SessionSummary[] = [];
  for (const session of sessions) {
    const calls = session.threadId ? byThread.get(session.threadId) : undefined;
    if (calls) calls.push(session);
    else ungrouped.push(session);
  }
  const newestFirst = (a: SessionSummary, b: SessionSummary) => b.startedAt - a.startedAt;
  for (const calls of byThread.values()) calls.sort(newestFirst);
  ungrouped.sort(newestFirst);
  return { byThread, ungrouped };
}

/** A thread's last activity: its newest call, or when it was created. */
export function lastActivity(thread: MeetingThread, calls: readonly SessionSummary[]): number {
  return Math.max(thread.createdAt, calls[0]?.startedAt ?? 0);
}

/** Threads ordered by last activity, most recent first. */
export function orderThreadsByActivity(
  threads: readonly MeetingThread[],
  byThread: Map<string, SessionSummary[]>,
): MeetingThread[] {
  return [...threads].sort(
    (a, b) => lastActivity(b, byThread.get(b.id) ?? []) - lastActivity(a, byThread.get(a.id) ?? []),
  );
}
