import { QUICK_CALL_SLUG, type ProfileSummaryDto, type SessionSummary } from "@shared/types";

/** One profile's calls in History, newest first. */
export interface ProfileCalls {
  /** The profile slug the calls were made under. */
  slug: string;
  /** The profile's name, or its slug when the profile no longer exists. */
  name: string;
  /** `false` when the profile was deleted: its calls stay. */
  exists: boolean;
  /** Newest first. */
  calls: SessionSummary[];
  /** The first call's start, in ms. */
  since: number;
  /** The newest call's start, in ms. */
  last: number;
}

export interface GroupedHistory {
  /** Most recently used profile first. */
  profiles: ProfileCalls[];
  /** Calls on the reserved quick-call profile. Newest first. */
  quickCalls: SessionSummary[];
}

/**
 * Groups stored sessions by the profile they used, for History.
 *
 * This is a view over the one field every session already records
 * (`profileSlug`), not a thread: a profile is reusable help and can serve
 * unrelated subjects (ADR-0048), so its calls are not one story and must not
 * be presented as one. Threads need their own entity
 * (`docs/specs/2026-10-16-profiles-threads-and-session-launch.md`). Nothing
 * here writes, and grouping isolates nothing: Ask still reads the profile's
 * shared `history.md`.
 */
export function groupSessionsByProfile(
  sessions: readonly SessionSummary[],
  profiles: readonly ProfileSummaryDto[],
): GroupedHistory {
  const names = new Map(profiles.map((profile) => [profile.slug, profile.name]));
  const bySlug = new Map<string, SessionSummary[]>();
  const quickCalls: SessionSummary[] = [];

  for (const session of sessions) {
    if (session.profileSlug === QUICK_CALL_SLUG) {
      quickCalls.push(session);
      continue;
    }
    const calls = bySlug.get(session.profileSlug) ?? [];
    calls.push(session);
    bySlug.set(session.profileSlug, calls);
  }

  const newestFirst = (a: SessionSummary, b: SessionSummary) => b.startedAt - a.startedAt;
  const grouped = [...bySlug].map(([slug, calls]): ProfileCalls => {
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
  grouped.sort((a, b) => b.last - a.last);
  quickCalls.sort(newestFirst);
  return { profiles: grouped, quickCalls };
}
