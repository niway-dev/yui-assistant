/**
 * Cloud Sync representation of one finalized session (Slice 2, docs/features/cloud-sync.md).
 *
 * A session is one sync document whose content is a canonical JSON bundle of
 * `session.json`, `digest.md`, `checklist.json` and `recaps/*`; `events.jsonl`
 * travels separately as a Convex `_storage` blob referenced by `eventsHash`.
 * Recap entries carry stable device-scoped ids so two Macs that each produce
 * `v2.json` merge instead of overwriting one another.
 */

import type { SessionMetadata } from "./session-store";
import { hashSyncContent } from "./sync-protocol";

export const SESSION_SYNC_BUNDLE_VERSION = 1;
export const SESSION_SYNC_RECAP_INDEX_FILENAME = ".sync-index.json";

export interface SessionSyncRecapEntry {
  /** Stable, device-scoped id: `<deviceId>:v<version>:<content-hash>` when not preserved from a pull. */
  id: string;
  /** Exact bytes of `recaps/v<N>.json`. */
  content: string;
}

export interface SessionSyncBundle {
  version: typeof SESSION_SYNC_BUNDLE_VERSION;
  sessionId: string;
  profileSlug: string;
  metadata: SessionMetadata;
  digest: string | null;
  checklist: string | null;
  recaps: SessionSyncRecapEntry[];
  eventsHash: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => canonicalize(entry));
  if (isRecord(value)) {
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) continue;
      result[key] = canonicalize(value[key]);
    }
    return result;
  }
  return value;
}

/** JSON with recursively sorted object keys, so equal bundles are byte-identical. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function serializeSessionBundle(bundle: SessionSyncBundle): string {
  return stableStringify({
    ...bundle,
    recaps: [...bundle.recaps].sort((a, b) => a.id.localeCompare(b.id)),
  });
}

export function parseSessionBundle(raw: string): SessionSyncBundle | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.version !== SESSION_SYNC_BUNDLE_VERSION) return null;
  const { sessionId, profileSlug, metadata, digest, checklist, recaps, eventsHash } = parsed;
  if (typeof sessionId !== "string" || typeof profileSlug !== "string") return null;
  if (!isRecord(metadata)) return null;
  if (metadata.sessionId !== sessionId || metadata.profileSlug !== profileSlug) return null;
  if (digest !== null && typeof digest !== "string") return null;
  if (checklist !== null && typeof checklist !== "string") return null;
  if (typeof eventsHash !== "string" || eventsHash.length === 0) return null;
  if (!Array.isArray(recaps)) return null;
  const entries: SessionSyncRecapEntry[] = [];
  const ids = new Set<string>();
  for (const entry of recaps) {
    if (!isRecord(entry)) return null;
    if (typeof entry.id !== "string" || entry.id.length === 0) return null;
    if (typeof entry.content !== "string") return null;
    if (ids.has(entry.id)) return null;
    ids.add(entry.id);
    entries.push({ id: entry.id, content: entry.content });
  }
  entries.sort((a, b) => a.id.localeCompare(b.id));
  return {
    version: SESSION_SYNC_BUNDLE_VERSION,
    sessionId,
    profileSlug,
    metadata: metadata as unknown as SessionMetadata,
    digest,
    checklist,
    recaps: entries,
    eventsHash,
  };
}

function metadataWithoutRecap(metadata: SessionMetadata): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...(metadata as unknown as Record<string, unknown>) };
  delete copy.recap;
  return copy;
}

function recapContentForComparison(content: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return content;
  }
  if (!isRecord(parsed) || !("version" in parsed)) return content;
  const copy = { ...parsed };
  delete copy.version;
  return stableStringify(copy);
}

function mergeRecapState(
  local: SessionMetadata["recap"],
  remote: SessionMetadata["recap"],
): { ok: true; recap: SessionMetadata["recap"] } | { ok: false } {
  if (local === undefined) return { ok: true, recap: remote };
  if (remote === undefined) return { ok: true, recap: local };
  if (local.status !== remote.status) return { ok: false };
  if (local.status === "pending" || local.status === "generating") return { ok: false };
  const completedAt =
    local.completedAt === undefined
      ? remote.completedAt
      : remote.completedAt === undefined
        ? local.completedAt
        : Math.max(local.completedAt, remote.completedAt);
  const lastError = local.lastError ?? remote.lastError;
  return {
    ok: true,
    recap: {
      latestVersion: Math.max(local.latestVersion, remote.latestVersion),
      status: local.status,
      attempts: Math.max(local.attempts, remote.attempts),
      ...(completedAt !== undefined ? { completedAt } : {}),
      ...(lastError !== undefined ? { lastError } : {}),
    },
  };
}

/**
 * Merges two bundles that diverged only in non-colliding recap versions.
 * Returns `null` when the session metadata (besides the recap pointer),
 * digest, checklist, events hash or a recap id's content truly collides.
 */
export function mergeSessionBundles(
  localRaw: string,
  remoteRaw: string,
): { content: string; bundle: SessionSyncBundle } | null {
  const local = parseSessionBundle(localRaw);
  const remote = parseSessionBundle(remoteRaw);
  if (!local || !remote) return null;
  if (
    local.sessionId !== remote.sessionId ||
    local.profileSlug !== remote.profileSlug ||
    local.digest !== remote.digest ||
    local.checklist !== remote.checklist ||
    local.eventsHash !== remote.eventsHash
  ) {
    return null;
  }
  if (
    stableStringify(metadataWithoutRecap(local.metadata)) !==
    stableStringify(metadataWithoutRecap(remote.metadata))
  ) {
    return null;
  }
  const recap = mergeRecapState(local.metadata.recap, remote.metadata.recap);
  if (!recap.ok) return null;

  const byId = new Map<string, string>();
  for (const entry of [...local.recaps, ...remote.recaps]) {
    const existing = byId.get(entry.id);
    if (existing !== undefined) {
      if (recapContentForComparison(existing) !== recapContentForComparison(entry.content)) {
        return null;
      }
      continue;
    }
    byId.set(entry.id, entry.content);
  }
  const recaps = [...byId.entries()]
    .map(([id, content]) => ({ id, content }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const mergedRecap =
    recap.recap === undefined
      ? undefined
      : {
          ...recap.recap,
          latestVersion: Math.max(recap.recap.latestVersion, recaps.length),
        };

  const metadata: SessionMetadata = {
    ...local.metadata,
    ...(mergedRecap !== undefined
      ? { recap: mergedRecap }
      : (() => {
          const copy = { ...local.metadata };
          delete copy.recap;
          return copy;
        })()),
  };
  const bundle: SessionSyncBundle = {
    version: SESSION_SYNC_BUNDLE_VERSION,
    sessionId: local.sessionId,
    profileSlug: local.profileSlug,
    metadata,
    digest: local.digest,
    checklist: local.checklist,
    recaps,
    eventsHash: local.eventsHash,
  };
  return { content: serializeSessionBundle(bundle), bundle };
}

export function isEventsHashContent(eventsRaw: string, expectedHash: string): boolean {
  return hashSyncContent(eventsRaw) === expectedHash;
}
