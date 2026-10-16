import type { ProfileSummaryDto } from "@shared/types";

/** Just the two fields of a finished or running session the ordering needs. */
interface SessionStamp {
  profileSlug: string;
  startedAt: number;
}

/** When each profile last started a session, in ms — profiles never used are absent. */
export function lastUsedByProfile(sessions: readonly SessionStamp[]): Map<string, number> {
  const last = new Map<string, number>();
  for (const session of sessions) {
    if (session.startedAt > (last.get(session.profileSlug) ?? 0)) {
      last.set(session.profileSlug, session.startedAt);
    }
  }
  return last;
}

/**
 * Most recently used first, using session history per profile. Profiles that
 * never had a session follow, in the order the list gave them (name order).
 * There is no per-profile "last used" field on disk, so history is the only
 * source of recency.
 */
export function orderByRecent(
  profiles: readonly ProfileSummaryDto[],
  lastUsed: ReadonlyMap<string, number>,
): ProfileSummaryDto[] {
  return profiles
    .map((profile, index) => ({ profile, index, at: lastUsed.get(profile.slug) ?? 0 }))
    .sort((a, b) => b.at - a.at || a.index - b.index)
    .map((entry) => entry.profile);
}

/** How many calls each profile has had — the length of its thread so far. */
export function callCountByProfile(sessions: readonly SessionStamp[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const session of sessions) {
    counts.set(session.profileSlug, (counts.get(session.profileSlug) ?? 0) + 1);
  }
  return counts;
}
