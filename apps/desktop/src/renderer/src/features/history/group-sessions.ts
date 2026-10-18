import type { MeetingDto, SessionSummary } from "@shared/types";

/** One thread and the calls in it, oldest first so the thread reads in order. */
export interface ThreadCalls {
  slug: string;
  name: string;
  /** Oldest first. */
  calls: SessionSummary[];
}

export interface GroupedHistory {
  /** Newest-created thread first. Empty threads are kept. */
  threads: ThreadCalls[];
  /**
   * Calls in no thread, newest first. A call whose `meetingSlug` names a
   * thread that no longer exists is here too: the call is never lost.
   */
  unassigned: SessionSummary[];
}

/**
 * Groups stored sessions by the thread they were assigned to, for History.
 *
 * A thread is a grouping only (ADR-0050): membership is the one
 * `meetingSlug` field on each session, so a call is in at most one thread by
 * construction. Nothing here writes.
 */
export function groupSessionsByMeeting(
  sessions: readonly SessionSummary[],
  meetings: readonly MeetingDto[],
): GroupedHistory {
  const byThread = new Map<string, SessionSummary[]>(meetings.map((meeting) => [meeting.slug, []]));
  const unassigned: SessionSummary[] = [];

  for (const session of sessions) {
    const calls = session.meetingSlug ? byThread.get(session.meetingSlug) : undefined;
    if (calls) calls.push(session);
    else unassigned.push(session);
  }

  const threads = [...meetings]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(
      (meeting): ThreadCalls => ({
        slug: meeting.slug,
        name: meeting.name,
        calls: byThread.get(meeting.slug)!.sort((a, b) => a.startedAt - b.startedAt),
      }),
    );
  unassigned.sort((a, b) => b.startedAt - a.startedAt);
  return { threads, unassigned };
}

/** Calls shorter than this are hidden by default in "Not in a thread". */
export const SHORT_CALL_MS = 2 * 60_000;

/**
 * A finished call under two minutes. A call still open (`endedAt === null`)
 * is never short: it has no length yet, and hiding a live call would be a lie.
 */
export function isShortCall(call: SessionSummary): boolean {
  return call.endedAt !== null && call.endedAt - call.startedAt < SHORT_CALL_MS;
}
