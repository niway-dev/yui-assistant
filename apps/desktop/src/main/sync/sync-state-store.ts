/**
 * Local Cloud Sync state (`<userData>/sync-state.json`, docs/features/cloud-sync.md).
 *
 * Bound to `(userId, deploymentOrigin)`: switching accounts or deployments
 * discards the tracked documents, cursor, conflicts and opt-in flag so User
 * A's files can never be uploaded under User B's account. Local seed
 * tombstones survive a re-bind because deleting a default profile is a local
 * preference, not account data.
 */

import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type SyncDocKind = "profile" | "checklist" | "note" | "script" | "meeting" | "session";

export interface TrackedDocument {
  docId: string;
  kind: SyncDocKind;
  path: string;
  contentHash: string;
  serverSeq: number;
}

export interface StoredSyncConflict {
  id: string;
  docId: string;
  kind: SyncDocKind;
  path: string;
  conflictFile: string;
  createdAt: number;
  remoteContentHash: string;
  remotePath: string | null;
  remoteKind: SyncDocKind | null;
  remoteDeleted: boolean;
  localPreview: string | null;
  remotePreview: string | null;
  /** Device-owned blob holding a session's events.jsonl, when the remote side carried one. */
  remoteStorageId?: string | null;
  /** Hash of this Mac's content when the conflict was recorded, to detect later edits. */
  localHash?: string;
}

export interface SyncState {
  version: 1;
  userId: string | null;
  deploymentOrigin: string | null;
  enabled: boolean;
  deviceId: string | null;
  cursor: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  tracked: Record<string, TrackedDocument>;
  deletedSeedSlugs: string[];
  excludedProfiles: string[];
  excludedScripts: string[];
  conflicts: StoredSyncConflict[];
}

const KINDS = new Set<SyncDocKind>([
  "profile",
  "checklist",
  "note",
  "script",
  "meeting",
  "session",
]);

export function emptySyncState(): SyncState {
  return {
    version: 1,
    userId: null,
    deploymentOrigin: null,
    enabled: false,
    deviceId: null,
    cursor: 0,
    lastSyncedAt: null,
    lastError: null,
    tracked: {},
    deletedSeedSlugs: [],
    excludedProfiles: [],
    excludedScripts: [],
    conflicts: [],
  };
}

function isKind(value: unknown): value is SyncDocKind {
  return typeof value === "string" && KINDS.has(value as SyncDocKind);
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function parseState(value: unknown): SyncState {
  const base = emptySyncState();
  if (typeof value !== "object" || value === null) return base;
  const raw = value as Record<string, unknown>;
  base.userId = typeof raw.userId === "string" ? raw.userId : null;
  base.deploymentOrigin = typeof raw.deploymentOrigin === "string" ? raw.deploymentOrigin : null;
  base.enabled = raw.enabled === true;
  base.deviceId = typeof raw.deviceId === "string" ? raw.deviceId : null;
  base.cursor =
    typeof raw.cursor === "number" && Number.isFinite(raw.cursor) && raw.cursor >= 0
      ? raw.cursor
      : 0;
  base.lastSyncedAt =
    typeof raw.lastSyncedAt === "number" && Number.isFinite(raw.lastSyncedAt)
      ? raw.lastSyncedAt
      : null;
  base.lastError = typeof raw.lastError === "string" ? raw.lastError : null;
  base.deletedSeedSlugs = strings(raw.deletedSeedSlugs);
  base.excludedProfiles = strings(raw.excludedProfiles);
  base.excludedScripts = strings(raw.excludedScripts);

  if (typeof raw.tracked === "object" && raw.tracked !== null) {
    for (const [docId, entry] of Object.entries(raw.tracked as Record<string, unknown>)) {
      if (typeof entry !== "object" || entry === null) continue;
      const doc = entry as Record<string, unknown>;
      if (
        typeof doc.path !== "string" ||
        !isKind(doc.kind) ||
        typeof doc.contentHash !== "string" ||
        typeof doc.serverSeq !== "number"
      ) {
        continue;
      }
      base.tracked[docId] = {
        docId,
        kind: doc.kind,
        path: doc.path,
        contentHash: doc.contentHash,
        serverSeq: doc.serverSeq,
      };
    }
  }

  if (Array.isArray(raw.conflicts)) {
    for (const entry of raw.conflicts) {
      if (typeof entry !== "object" || entry === null) continue;
      const conflict = entry as Record<string, unknown>;
      if (
        typeof conflict.id !== "string" ||
        typeof conflict.docId !== "string" ||
        !isKind(conflict.kind) ||
        typeof conflict.path !== "string" ||
        typeof conflict.conflictFile !== "string" ||
        typeof conflict.createdAt !== "number"
      ) {
        continue;
      }
      base.conflicts.push({
        id: conflict.id,
        docId: conflict.docId,
        kind: conflict.kind,
        path: conflict.path,
        conflictFile: conflict.conflictFile,
        createdAt: conflict.createdAt,
        remoteContentHash:
          typeof conflict.remoteContentHash === "string" ? conflict.remoteContentHash : "",
        remotePath: typeof conflict.remotePath === "string" ? conflict.remotePath : null,
        remoteKind: isKind(conflict.remoteKind) ? conflict.remoteKind : null,
        remoteDeleted: conflict.remoteDeleted === true,
        localPreview: typeof conflict.localPreview === "string" ? conflict.localPreview : null,
        remotePreview: typeof conflict.remotePreview === "string" ? conflict.remotePreview : null,
        ...(typeof conflict.remoteStorageId === "string"
          ? { remoteStorageId: conflict.remoteStorageId }
          : {}),
        ...(typeof conflict.localHash === "string" ? { localHash: conflict.localHash } : {}),
      });
    }
  }
  return base;
}

function clone(state: SyncState): SyncState {
  return JSON.parse(JSON.stringify(state)) as SyncState;
}

export class SyncStateStore {
  constructor(private readonly filePath: string) {}

  read(): SyncState {
    let raw: string;
    try {
      raw = readFileSync(this.filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptySyncState();
      throw error;
    }
    return parseState(JSON.parse(raw));
  }

  write(state: SyncState): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp-${randomBytes(4).toString("hex")}`;
    writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    renameSync(tmpPath, this.filePath);
  }

  update(mutate: (state: SyncState) => void): SyncState {
    const next = this.read();
    mutate(next);
    this.write(next);
    return clone(next);
  }

  snapshot(): SyncState {
    return clone(this.read());
  }

  /**
   * Binds the state to the signed-in `(userId, deploymentOrigin)` pair. Any
   * mismatch discards every account-bound field and turns sync off.
   */
  bind(userId: string, deploymentOrigin: string): { changed: boolean; state: SyncState } {
    const current = this.read();
    const mismatch =
      current.userId !== null &&
      (current.userId !== userId || current.deploymentOrigin !== deploymentOrigin);
    if (mismatch) {
      const next = emptySyncState();
      next.userId = userId;
      next.deploymentOrigin = deploymentOrigin;
      next.deletedSeedSlugs = [...current.deletedSeedSlugs];
      // The device id identifies this Mac, not the account, so a session's
      // ownerDeviceId stays comparable across account switches.
      next.deviceId = current.deviceId;
      this.write(next);
      return { changed: true, state: clone(next) };
    }
    let changed = false;
    if (current.userId !== userId) {
      current.userId = userId;
      changed = true;
    }
    if (current.deploymentOrigin !== deploymentOrigin) {
      current.deploymentOrigin = deploymentOrigin;
      changed = true;
    }
    if (changed) this.write(current);
    return { changed, state: clone(current) };
  }

  setEnabled(enabled: boolean): SyncState {
    return this.update((state) => {
      state.enabled = enabled;
    });
  }

  recordDeletedSeedSlug(slug: string): SyncState {
    return this.update((state) => {
      if (!state.deletedSeedSlugs.includes(slug)) state.deletedSeedSlugs.push(slug);
    });
  }

  clearDeletedSeedSlug(slug: string): SyncState {
    return this.update((state) => {
      state.deletedSeedSlugs = state.deletedSeedSlugs.filter((entry) => entry !== slug);
    });
  }

  addExclusion(scope: "profile" | "script", key: string): SyncState {
    return this.update((state) => {
      const list = scope === "profile" ? state.excludedProfiles : state.excludedScripts;
      if (!list.includes(key)) list.push(key);
      const prefix = scope === "profile" ? `profiles/${key}/` : null;
      for (const [docId, tracked] of Object.entries(state.tracked)) {
        const matches =
          scope === "profile"
            ? tracked.kind !== "script" && tracked.path.startsWith(prefix ?? "\u0000")
            : tracked.docId === key;
        if (matches) delete state.tracked[docId];
      }
    });
  }

  ensureDeviceId(newId: () => string): string {
    const state = this.read();
    if (state.deviceId) return state.deviceId;
    const deviceId = newId();
    this.update((draft) => {
      draft.deviceId = deviceId;
    });
    return deviceId;
  }
}
