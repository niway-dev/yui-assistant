/**
 * Deterministic local rebuild of a profile's `history.md` from closed
 * sessions' `digest.md` files (Cloud Sync Slice 2, docs/features/cloud-sync.md).
 *
 * `history.md` is never synced directly: its entries are timestamp-keyed with
 * no session id, so two Macs would duplicate them. Instead every Mac derives
 * the file from its local sessions, ordered by `startedAt` then `sessionId`,
 * with one entry per completed digest and the same last-N trim the digest
 * loop uses (D17).
 */

import { RevisionMismatchError } from "./atomic-file";
import { DEFAULT_HISTORY_TRIM_ENTRIES, serializeHistoryEntries, type HistoryEntry } from "./digest";
import { readHistory, writeHistory } from "./profile";
import { listSessions, readSessionDigest, type SessionMetadata } from "./session-store";

export interface SessionHistorySource {
  metadata: SessionMetadata;
  digest: string | null;
}

export interface BuildProfileHistoryOptions {
  profileSlug: string;
  sessions: readonly SessionHistorySource[];
  maxEntries?: number;
}

/**
 * Pure, deterministic entry list for one profile: only closed sessions of
 * that profile whose digest is `complete` and has a non-empty `digest.md`.
 * Heading times use the session's `startedAt`, so the same sessions produce
 * byte-identical `history.md` on every Mac.
 */
export function buildProfileHistoryEntries(options: BuildProfileHistoryOptions): HistoryEntry[] {
  const { profileSlug, sessions } = options;
  const ordered = sessions
    .filter(({ metadata, digest }) => {
      if (metadata.profileSlug !== profileSlug) return false;
      if (metadata.endedAt === null) return false;
      if (metadata.digest.status !== "complete") return false;
      if (digest === null || digest.trim().length === 0) return false;
      return true;
    })
    .sort(
      (a, b) =>
        a.metadata.startedAt - b.metadata.startedAt ||
        a.metadata.sessionId.localeCompare(b.metadata.sessionId),
    );

  const entries: HistoryEntry[] = [];
  const seen = new Set<string>();
  for (const source of ordered) {
    if (seen.has(source.metadata.sessionId)) continue;
    seen.add(source.metadata.sessionId);
    entries.push({ at: source.metadata.startedAt, text: source.digest!.trim() });
  }
  const maxEntries = options.maxEntries ?? DEFAULT_HISTORY_TRIM_ENTRIES;
  if (maxEntries <= 0) return [];
  return entries.slice(-maxEntries);
}

export interface RebuildProfileHistoryInput {
  sessionsRoot: string;
  profilesRoot: string;
  profileSlug: string;
  maxEntries?: number;
  /** Already-listed sessions, for callers that scanned them during sync. */
  sessions?: readonly SessionHistorySource[];
}

export interface RebuildProfileHistoryResult {
  entries: number;
  changed: boolean;
}

const MAX_WRITE_RETRIES = 3;

/**
 * Rebuilds `<profilesRoot>/<slug>/history.md` from the sessions on disk.
 * Returns whether the file changed; a repeat rebuild writes nothing.
 */
export async function rebuildProfileHistoryFromSessions(
  input: RebuildProfileHistoryInput,
): Promise<RebuildProfileHistoryResult> {
  const { sessionsRoot, profilesRoot, profileSlug } = input;
  const sources: SessionHistorySource[] =
    input.sessions !== undefined
      ? [...input.sessions]
      : await collectSessionHistorySources(sessionsRoot);
  const entries = buildProfileHistoryEntries({
    profileSlug,
    sessions: sources,
    ...(input.maxEntries !== undefined ? { maxEntries: input.maxEntries } : {}),
  });
  const serialized = serializeHistoryEntries(entries);

  for (let attempt = 0; attempt < MAX_WRITE_RETRIES; attempt += 1) {
    const current = await readHistory(profilesRoot, profileSlug);
    if (current.content === serialized) {
      return { entries: entries.length, changed: false };
    }
    try {
      await writeHistory(profilesRoot, profileSlug, serialized, current.revision);
      return { entries: entries.length, changed: true };
    } catch (error) {
      if (error instanceof RevisionMismatchError && attempt < MAX_WRITE_RETRIES - 1) {
        continue;
      }
      throw error;
    }
  }
  /* c8 ignore next -- unreachable: the loop above always returns or throws */
  throw new Error("history-rebuild: unreachable");
}

export async function collectSessionHistorySources(
  sessionsRoot: string,
): Promise<SessionHistorySource[]> {
  const sessions = await listSessions(sessionsRoot);
  const sources: SessionHistorySource[] = [];
  for (const metadata of sessions) {
    if (metadata.digest.status !== "complete" || metadata.endedAt === null) continue;
    const digest = await readSessionDigest(sessionsRoot, metadata.sessionId);
    sources.push({ metadata, digest });
  }
  return sources;
}
