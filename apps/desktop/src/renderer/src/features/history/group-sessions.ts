import { QUICK_CALL_SLUG, type ProfileSummaryDto, type SessionSummary } from "@shared/types";

/** One thread in History: a profile's calls, newest first. */
export interface HistoryThread {
  /** The profile slug the calls were made under. */
  slug: string;
  /** The profile's name, or its slug when the profile no longer exists. */
  name: string;
  /** `false` when the profile was deleted: its calls stay, it cannot be continued. */
  exists: boolean;
  /** Newest first. */
  calls: SessionSummary[];
  /** The first call's start, in ms. */
  since: number;
  /** The newest call's start, in ms. */
  last: number;
}

export interface GroupedHistory {
  /** Most recently active first. */
  threads: HistoryThread[];
  /** Quick calls: not in any thread. Newest first. */
  loose: SessionSummary[];
}

/**
 * Groups stored sessions into threads for History.
 *
 * Until the meetings backend exists (`docs/specs/2026-10-16-meeting-threads-
 * design.md`), a thread is a profile's own run of calls — every session
 * already names its profile, and every call with a profile feeds that
 * profile's `history.md`. Quick calls run on the reserved `quick-call`
 * profile and belong to no thread. Nothing here writes; regrouping is a view.
 */
export function groupSessionsByThread(
  sessions: readonly SessionSummary[],
  profiles: readonly ProfileSummaryDto[],
): GroupedHistory {
  const names = new Map(profiles.map((profile) => [profile.slug, profile.name]));
  const bySlug = new Map<string, SessionSummary[]>();
  const loose: SessionSummary[] = [];

  for (const session of sessions) {
    if (session.profileSlug === QUICK_CALL_SLUG) {
      loose.push(session);
      continue;
    }
    const calls = bySlug.get(session.profileSlug) ?? [];
    calls.push(session);
    bySlug.set(session.profileSlug, calls);
  }

  const newestFirst = (a: SessionSummary, b: SessionSummary) => b.startedAt - a.startedAt;
  const threads = [...bySlug].map(([slug, calls]): HistoryThread => {
    calls.sort(newestFirst);
    return {
      slug,
      name: names.get(slug) ?? slug,
      exists: names.has(slug),
      calls,
      since: calls[calls.length - 1]!.startedAt,
      last: calls[0]!.startedAt,
    };
  });
  threads.sort((a, b) => b.last - a.last);
  loose.sort(newestFirst);
  return { threads, loose };
}
