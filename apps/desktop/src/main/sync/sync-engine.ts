/**
 * Cloud Sync engine for Slice 1 (docs/features/cloud-sync.md): profiles (`profile.md`,
 * `checklist.md`, `context/*.md`) and app-wide scripts (`scripts/*.md`).
 *
 * The engine is filesystem-first: local files remain the source of truth and
 * usable offline. Writes are coordinated through the same folder locks as the
 * IPC handlers; confidential profiles fail closed (never uploaded, remote
 * copies purged via `sync/exclude`) and conflict copies always land in
 * `<userData>/sync-conflicts/`, never inside a profile's `context/` folder.
 */

import { randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  readRevisioned,
  writeAtomicRevisioned,
} from "@invisible-assistant/overlay-core/atomic-file";
import { DEFAULT_PROFILE_SEEDS } from "@invisible-assistant/overlay-core/bootstrap";
import {
  CALL_RECAP_DIR_NAME,
  callRecapStateOf,
} from "@invisible-assistant/overlay-core/call-recap-store";
import { parseEventLog } from "@invisible-assistant/overlay-core/event-log";
import { rebuildProfileHistoryFromSessions } from "@invisible-assistant/overlay-core/history-rebuild";
import { isValidMeetingSlug, listMeetings } from "@invisible-assistant/overlay-core/meetings";
import {
  isValidProfileSlug,
  listNotes,
  listProfiles,
  withProfileLock,
} from "@invisible-assistant/overlay-core/profile";
import {
  listSessions,
  readSessionDigest,
  readSessionMetadata,
  sessionDir,
  SESSION_DIGEST_FILENAME,
  SESSION_EVENTS_FILENAME,
  SESSION_METADATA_FILENAME,
  SESSION_TRANSCRIPT_FILENAME,
  isValidSessionId,
  type SessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import {
  SESSION_SYNC_RECAP_INDEX_FILENAME,
  mergeSessionBundles,
  parseSessionBundle,
  serializeSessionBundle,
  type SessionSyncBundle,
  type SessionSyncRecapEntry,
} from "@invisible-assistant/overlay-core/session-sync";
import {
  hashSyncContent,
  isConfidentialContent,
  isValidScriptSyncFilename,
  isValidSyncDocId,
  isValidSyncPath,
  planSync,
  profileSlugOfSyncPath,
  resolveScriptDocIds,
  syncScopeKey,
  type RemoteDeleteAction,
  type RemoteSyncAction,
  type RemoteWriteAction,
  type SyncBaseState,
  type SyncConflictDraft,
  type SyncDocumentState,
  type SyncExclusionState,
  type SyncKind,
  type SyncRemoteDocument,
} from "@invisible-assistant/overlay-core/sync-protocol";
import { renderTranscriptMarkdown } from "@invisible-assistant/overlay-core/transcript-md";
import type { SyncConflictChoice, SyncConflictDto, SyncStatusDto } from "@shared/types";
import type { ScriptsSyncAdapter } from "./scripts-sync-adapter";
import {
  SyncStateStore,
  type StoredSyncConflict,
  type SyncState,
  type TrackedDocument,
} from "./sync-state-store";

export type SyncTransportReply =
  | { kind: "ok"; json: unknown }
  | { kind: "rejected" }
  | { kind: "unavailable" };

export type SyncBlobUploadReply =
  | { kind: "ok"; storageId: string }
  | { kind: "rejected" }
  | { kind: "unavailable" };

export type SyncBlobDownloadReply =
  | { kind: "ok"; bytes: Uint8Array }
  | { kind: "missing" }
  | { kind: "rejected" }
  | { kind: "unavailable" };

export interface SyncTransport {
  /** The signed-in account and deployment origin, or `null` when signed out. */
  binding(): { userId: string; deploymentOrigin: string } | null;
  post(path: string, body: unknown): Promise<SyncTransportReply>;
  uploadBlob(docId: string, bytes: Uint8Array, profileSlug?: string): Promise<SyncBlobUploadReply>;
  downloadBlob(storageId: string): Promise<SyncBlobDownloadReply>;
}

export interface SyncEngineOptions {
  profilesRoot: string;
  scriptsRoot: string;
  sessionsRoot: string;
  meetingsRoot: string;
  conflictsRoot: string;
  stateStore: SyncStateStore;
  transport: SyncTransport;
  scriptsAdapter: ScriptsSyncAdapter;
  getActiveProfileSlug?: () => string | null;
  onScriptsChanged?: () => void;
  onSessionsChanged?: () => void;
  onMeetingsChanged?: () => void;
  now?: () => number;
  newId?: () => string;
}

/** UTF-8 bytes, comfortably under Convex's 1 MiB document limit. */
export const MAX_DOC_CONTENT_BYTES = 512 * 1024;

interface PulledState {
  documents: SyncRemoteDocument[];
  exclusions: SyncExclusionState[];
  cursor: number;
}

interface PushResult {
  docId: string;
  status: "ok" | "conflict" | "excluded" | "invalid";
  document: SyncRemoteDocument | null;
}

const SEED_SLUGS = new Set(DEFAULT_PROFILE_SEEDS.map((seed) => seed.slug));

const SESSION_CHECKLIST_FILENAME = "checklist.json";
const SESSION_SYNCED_FILES = [
  SESSION_METADATA_FILENAME,
  SESSION_EVENTS_FILENAME,
  SESSION_TRANSCRIPT_FILENAME,
  SESSION_DIGEST_FILENAME,
  SESSION_CHECKLIST_FILENAME,
] as const;
const SESSION_SYNCED_ENTRIES = new Set<string>([...SESSION_SYNCED_FILES, CALL_RECAP_DIR_NAME]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSyncKind(value: unknown): value is SyncKind {
  return (
    value === "profile" ||
    value === "checklist" ||
    value === "note" ||
    value === "script" ||
    value === "meeting" ||
    value === "session"
  );
}

function parseRemoteDocument(value: unknown): SyncRemoteDocument | null {
  if (!isRecord(value)) return null;
  const { docId, kind, path, content, contentHash, serverSeq, deletedAt, storageId } = value;
  if (
    !isValidSyncDocId(docId) ||
    !isSyncKind(kind) ||
    !isValidSyncPath(kind, path) ||
    typeof content !== "string" ||
    typeof contentHash !== "string" ||
    typeof serverSeq !== "number" ||
    (deletedAt !== null && typeof deletedAt !== "number") ||
    (storageId !== undefined && storageId !== null && typeof storageId !== "string")
  ) {
    return null;
  }
  return {
    docId,
    kind,
    path,
    content,
    contentHash,
    serverSeq,
    deletedAt,
    storageId: typeof storageId === "string" ? storageId : null,
  };
}

function parsePulled(value: unknown): PulledState | null {
  if (!isRecord(value)) return null;
  if (!Array.isArray(value.documents) || !Array.isArray(value.exclusions)) return null;
  if (typeof value.cursor !== "number") return null;
  const documents: SyncRemoteDocument[] = [];
  for (const entry of value.documents) {
    const doc = parseRemoteDocument(entry);
    if (doc) documents.push(doc);
  }
  const exclusions: SyncExclusionState[] = [];
  for (const entry of value.exclusions) {
    if (!isRecord(entry)) continue;
    const { scope, key, excludedAt } = entry;
    if (
      (scope !== "profile" && scope !== "script" && scope !== "meeting") ||
      typeof key !== "string"
    ) {
      continue;
    }
    if (typeof excludedAt !== "number") continue;
    exclusions.push({ scope, key, excludedAt });
  }
  return { documents, exclusions, cursor: value.cursor };
}

function parsePushResults(value: unknown): { results: PushResult[]; cursor: number } | null {
  if (!isRecord(value) || !Array.isArray(value.results) || typeof value.cursor !== "number") {
    return null;
  }
  const results: PushResult[] = [];
  for (const entry of value.results) {
    if (!isRecord(entry) || typeof entry.docId !== "string") continue;
    const status = entry.status;
    if (status !== "ok" && status !== "conflict" && status !== "excluded" && status !== "invalid") {
      continue;
    }
    const document = entry.document == null ? null : parseRemoteDocument(entry.document);
    results.push({ docId: entry.docId, status, document });
  }
  return { results, cursor: value.cursor };
}

function preview(content: string | null): string | null {
  if (content === null) return null;
  const trimmed = content.replace(/\s+/gu, " ").trim();
  return trimmed.length > 160 ? `${trimmed.slice(0, 160)}…` : trimmed;
}

function safeSegment(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]+/gu, "_").replace(/^_+|_+$/gu, "");
  return cleaned.length > 0 ? cleaned.slice(0, 80) : "document";
}

function profileFilePath(profilesRoot: string, path: string): string {
  const segments = path.split("/").slice(1);
  return join(profilesRoot, ...segments);
}

function cloneState(state: SyncState): SyncState {
  return JSON.parse(JSON.stringify(state)) as SyncState;
}

function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}

async function removeDirIfEmpty(dir: string): Promise<void> {
  try {
    await rmdir(dir);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTEMPTY" && code !== "EEXIST") throw error;
  }
}

export class SyncEngine {
  private readonly store: SyncStateStore;
  private readonly transport: SyncTransport;
  private readonly scriptsAdapter: ScriptsSyncAdapter;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly getActiveProfileSlug: () => string | null;
  private readonly onScriptsChanged: () => void;
  private readonly onSessionsChanged: () => void;
  private readonly onMeetingsChanged: () => void;
  private readonly listeners = new Set<(status: SyncStatusDto) => void>();
  private inFlight: Promise<SyncStatusDto> | null = null;
  private pendingRerun = false;
  private syncing = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: SyncEngineOptions) {
    this.store = options.stateStore;
    this.transport = options.transport;
    this.scriptsAdapter = options.scriptsAdapter;
    this.now = options.now ?? (() => Date.now());
    this.newId =
      options.newId ??
      (() =>
        typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
    this.getActiveProfileSlug = options.getActiveProfileSlug ?? (() => null);
    this.onScriptsChanged = options.onScriptsChanged ?? (() => undefined);
    this.onSessionsChanged = options.onSessionsChanged ?? (() => undefined);
    this.onMeetingsChanged = options.onMeetingsChanged ?? (() => undefined);
  }

  /** Serializes every state-mutating operation so two passes never clobber each other. */
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private notifyScriptsChanged(): void {
    this.onScriptsChanged();
  }

  onChange(listener: (status: SyncStatusDto) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getStatus(): Promise<SyncStatusDto> {
    return Promise.resolve(this.status());
  }

  private status(): SyncStatusDto {
    const binding = this.transport.binding();
    let state: SyncState;
    try {
      state = this.store.read();
    } catch {
      return {
        available: binding !== null,
        enabled: false,
        bound: false,
        syncing: this.syncing,
        lastSyncedAt: null,
        lastError: "Could not read sync state.",
        cursor: 0,
        conflicts: [],
        excludedProfiles: [],
      };
    }
    const bound =
      binding !== null &&
      state.userId === binding.userId &&
      state.deploymentOrigin === binding.deploymentOrigin;
    return {
      available: binding !== null,
      enabled: state.enabled && bound,
      bound,
      syncing: this.syncing,
      lastSyncedAt: state.lastSyncedAt,
      lastError: state.lastError,
      cursor: state.cursor,
      conflicts: state.conflicts.map(toConflictDto),
      excludedProfiles: [...state.excludedProfiles],
    };
  }

  private emit(): void {
    const snapshot = this.status();
    for (const listener of this.listeners) listener(snapshot);
  }

  private bindIfPossible(): {
    binding: { userId: string; deploymentOrigin: string } | null;
    state: SyncState;
  } {
    const binding = this.transport.binding();
    if (!binding) return { binding: null, state: this.store.read() };
    const bound = this.store.bind(binding.userId, binding.deploymentOrigin);
    return { binding, state: bound.state };
  }

  async handleAccountChange(): Promise<SyncStatusDto> {
    return this.enqueue(async () => {
      const { binding, state } = this.bindIfPossible();
      if (binding && state.enabled) return this.runSyncInQueue();
      this.emit();
      return this.status();
    });
  }

  async setEnabled(enabled: boolean): Promise<SyncStatusDto> {
    return this.enqueue(async () => {
      if (!enabled) {
        this.store.setEnabled(false);
        this.emit();
        return this.status();
      }
      const { binding } = this.bindIfPossible();
      if (!binding) return this.status();
      this.store.ensureDeviceId(() => this.newId());
      this.store.setEnabled(true);
      this.emit();
      return this.runSyncInQueue();
    });
  }

  async syncNow(): Promise<SyncStatusDto> {
    if (this.inFlight) {
      this.pendingRerun = true;
      return this.inFlight;
    }
    const flight = this.enqueue(async () => {
      try {
        let result = await this.runSyncNowPass();
        while (this.pendingRerun) {
          this.pendingRerun = false;
          result = await this.runSyncNowPass();
        }
        return result;
      } finally {
        this.inFlight = null;
        this.pendingRerun = false;
      }
    });
    this.inFlight = flight;
    return flight;
  }

  private async runSyncNowPass(): Promise<SyncStatusDto> {
    const { state } = this.bindIfPossible();
    if (!state.enabled) {
      this.emit();
      return this.status();
    }
    return this.runSyncInQueue();
  }

  /** Runs one sync pass while the caller holds the queue. */
  private async runSyncInQueue(): Promise<SyncStatusDto> {
    this.syncing = true;
    this.emit();
    try {
      return await this.runSync();
    } catch (error: unknown) {
      this.recordError(error instanceof Error ? error.message : String(error));
      return this.status();
    } finally {
      this.syncing = false;
      this.emit();
    }
  }

  private recordError(message: string): void {
    try {
      const binding = this.transport.binding();
      const latest = this.store.read();
      if (
        !binding ||
        latest.userId !== binding.userId ||
        latest.deploymentOrigin !== binding.deploymentOrigin
      ) {
        return;
      }
      this.store.update((state) => {
        state.lastError = message;
      });
    } catch {
      // Never overwrite state that could not be read.
    }
  }

  private async post(path: string, body: unknown): Promise<SyncTransportReply> {
    try {
      return await this.transport.post(path, body);
    } catch {
      return { kind: "unavailable" };
    }
  }

  private async runSync(): Promise<SyncStatusDto> {
    const { binding, state } = this.bindIfPossible();
    if (!binding || !state.enabled) return this.status();

    const pullReply = await this.post("/api/v1/sync/pull", { sinceSeq: state.cursor });
    if (pullReply.kind === "rejected") {
      this.recordError("Sign in again to sync.");
      return this.status();
    }
    if (pullReply.kind === "unavailable") {
      this.recordError("Could not reach the sync service. Your files stay local.");
      return this.status();
    }
    const pulled = parsePulled(pullReply.json);
    if (!pulled) {
      this.recordError("Unexpected sync response. Your files stay local.");
      return this.status();
    }

    const working = cloneState(state);
    const deviceId = working.deviceId ?? this.store.ensureDeviceId(() => this.newId());
    working.deviceId = deviceId;

    const remoteExclusions = new Set<string>();
    for (const marker of pulled.exclusions) {
      remoteExclusions.add(`${marker.scope}:${marker.key}`);
      if (marker.scope === "profile") {
        if (!working.excludedProfiles.includes(marker.key))
          working.excludedProfiles.push(marker.key);
      } else if (marker.scope === "script") {
        if (!working.excludedScripts.includes(marker.key)) working.excludedScripts.push(marker.key);
      }
      // Remote exclusion keeps this Mac's local copy and stops future pushes.
      removeTrackedForScope(working, marker.scope, marker.key);
    }

    const scan = await this.scanLocal(working, deviceId);
    const local = scan.docs;
    const base: SyncBaseState[] = Object.values(working.tracked).map((entry) => ({
      docId: entry.docId,
      kind: entry.kind,
      path: entry.path,
      contentHash: entry.contentHash,
      serverSeq: entry.serverSeq,
    }));
    const exclusions: SyncExclusionState[] = [
      ...working.excludedProfiles.map((key) => ({ scope: "profile" as const, key, excludedAt: 0 })),
      ...working.excludedScripts.map((key) => ({ scope: "script" as const, key, excludedAt: 0 })),
    ];
    const plan = planSync({
      local,
      remote: pulled.documents,
      base,
      exclusions,
      pendingConflictDocIds: working.conflicts.map((conflict) => conflict.docId),
    });

    // 1. Confidential purge markers first: never upload a confidential profile.
    const failedExclusions = new Set<string>();
    for (const exclusion of plan.exclusions) {
      const reply = await this.post("/api/v1/sync/exclude", {
        scope: exclusion.scope,
        key: exclusion.key,
      });
      if (reply.kind === "ok") {
        if (exclusion.scope === "profile") {
          if (!working.excludedProfiles.includes(exclusion.key)) {
            working.excludedProfiles.push(exclusion.key);
          }
        } else if (exclusion.scope === "script") {
          if (!working.excludedScripts.includes(exclusion.key)) {
            working.excludedScripts.push(exclusion.key);
          }
        }
        removeTrackedForScope(working, exclusion.scope, exclusion.key);
      } else {
        failedExclusions.add(`${exclusion.scope}:${exclusion.key}`);
      }
    }

    const localById = new Map(local.map((doc) => [doc.docId, doc]));
    const activeSlug = this.getActiveProfileSlug();
    const deferredDocIds = new Set<string>(scan.deferredDocIds);
    const unappliedDocIds = new Set<string>();
    const isDeferred = (kind: SyncKind, path: string, docId: string): boolean => {
      if (deferredDocIds.has(docId)) return true;
      if (activeSlug === null) return false;
      const slug = profileSlugOfSyncPath(kind, path);
      if (slug === activeSlug) {
        deferredDocIds.add(docId);
        return true;
      }
      return false;
    };

    // 2. Apply remote edits, deletes and renames (never while that profile is live).
    const historyProfiles = new Set<string>();
    let meetingApplied = false;
    for (const action of plan.remoteActions) {
      if (!isValidSyncPath(action.kind, action.path)) continue;
      if (isDeferred(action.kind, action.path, action.docId)) continue;
      const applied = await this.applyRemoteAction(action, localById, working);
      if (!applied) {
        unappliedDocIds.add(action.docId);
      } else if (action.kind === "meeting") {
        meetingApplied = true;
      } else if (action.kind === "session") {
        const slug = profileSlugOfSyncPath(action.kind, action.path);
        if (slug) historyProfiles.add(slug);
      }
    }
    let historyRebuildFailed = false;
    for (const slug of historyProfiles) {
      try {
        await rebuildProfileHistoryFromSessions({
          sessionsRoot: this.options.sessionsRoot,
          profilesRoot: this.options.profilesRoot,
          profileSlug: slug,
        });
      } catch {
        historyRebuildFailed = true;
      }
    }
    if (historyProfiles.size > 0) this.onSessionsChanged();
    if (meetingApplied) this.onMeetingsChanged();

    // 3. Record conflicts locally. Conflict copies live outside context/.
    for (const draft of plan.conflicts) {
      if (draft.localPath !== null || draft.remotePath !== null) {
        const anyPath = draft.localPath ?? draft.remotePath ?? draft.path;
        if (isDeferred(draft.kind, anyPath, draft.docId)) continue;
      }
      if (draft.kind === "session" && (await this.tryMergeSessionConflict(draft))) {
        // Recap-only divergence merged cleanly; the next pass pushes the union.
        working.tracked[draft.docId] = {
          docId: draft.docId,
          kind: "session",
          path: draft.remotePath ?? draft.path,
          contentHash: draft.remoteContentHash,
          serverSeq: 0,
        };
        this.onSessionsChanged();
        continue;
      }
      const record = await this.writeConflict(draft);
      if (!working.conflicts.some((conflict) => conflict.docId === record.docId)) {
        working.conflicts.push(record);
      }
    }

    // 4. Push local changes. Optimistic concurrency rejects stale baseHash.
    const plannedPushChanges = plan.pushChanges.filter(
      (change) => !deferredDocIds.has(change.docId) && !unappliedDocIds.has(change.docId),
    );
    const oversizedChanges = plannedPushChanges.filter(
      (change) => !change.deleted && utf8ByteLength(change.content) > MAX_DOC_CONTENT_BYTES,
    );
    const oversizedDocIds = new Set(oversizedChanges.map((change) => change.docId));
    const pushChanges = plannedPushChanges.filter((change) => !oversizedDocIds.has(change.docId));
    let pushFailed = false;
    const preparedPush: typeof pushChanges = [];
    for (const change of pushChanges) {
      if (change.kind === "session" && !change.deleted) {
        const eventsRaw = scan.sessionEvents.get(change.docId) ?? "";
        const bytes = new TextEncoder().encode(eventsRaw);
        let upload: SyncBlobUploadReply;
        try {
          const profileSlug = profileSlugOfSyncPath(change.kind, change.path);
          upload = await this.transport.uploadBlob(change.docId, bytes, profileSlug ?? undefined);
        } catch {
          upload = { kind: "unavailable" };
        }
        if (upload.kind !== "ok") {
          pushFailed = true;
          continue;
        }
        preparedPush.push({ ...change, storageId: upload.storageId });
      } else {
        preparedPush.push(change);
      }
    }
    if (preparedPush.length > 0) {
      const reply = await this.post("/api/v1/sync/push", { deviceId, changes: preparedPush });
      if (reply.kind !== "ok") {
        pushFailed = true;
      } else {
        const parsed = parsePushResults(reply.json);
        if (!parsed) {
          pushFailed = true;
        } else {
          const byDoc = new Map(parsed.results.map((result) => [result.docId, result]));
          for (const change of preparedPush) {
            const result = byDoc.get(change.docId);
            if (!result) {
              pushFailed = true;
              continue;
            }
            if (result.status === "ok") {
              if (change.deleted) {
                delete working.tracked[change.docId];
                if (change.kind === "profile") {
                  const slug = profileSlugOfSyncPath(change.kind, change.path);
                  if (slug && SEED_SLUGS.has(slug) && !working.deletedSeedSlugs.includes(slug)) {
                    working.deletedSeedSlugs.push(slug);
                  }
                }
              } else {
                const document = result.document;
                working.tracked[change.docId] = {
                  docId: change.docId,
                  kind: change.kind,
                  path: document?.path ?? change.path,
                  contentHash: document?.contentHash ?? change.contentHash,
                  serverSeq: document?.serverSeq ?? 0,
                };
              }
            } else if (result.status === "conflict") {
              const remote = result.document;
              if (
                change.kind === "session" &&
                remote &&
                remote.deletedAt === null &&
                !change.deleted
              ) {
                const merged = mergeSessionBundles(change.content, remote.content);
                if (merged) {
                  const eventsRaw = scan.sessionEvents.get(change.docId) ?? "";
                  if (
                    hashSyncContent(eventsRaw) === merged.bundle.eventsHash &&
                    (await this.writeSessionDirectoryAtomic(merged.bundle, eventsRaw))
                  ) {
                    working.tracked[change.docId] = {
                      docId: change.docId,
                      kind: "session",
                      path: remote.path,
                      contentHash: remote.contentHash,
                      serverSeq: 0,
                    };
                    this.onSessionsChanged();
                    continue;
                  }
                }
              }
              const conflict = await this.writeConflict({
                docId: change.docId,
                kind: change.kind,
                path: change.path,
                localPath: change.deleted ? null : change.path,
                localContent: change.deleted ? null : change.content,
                remotePath: remote?.path ?? null,
                remoteKind: remote?.kind ?? null,
                remoteContent: remote && remote.deletedAt === null ? remote.content : null,
                remoteContentHash: remote?.contentHash ?? "",
                remoteDeleted: !remote || remote.deletedAt !== null,
                remoteStorageId: remote?.storageId ?? null,
              });
              if (!working.conflicts.some((entry) => entry.docId === conflict.docId)) {
                working.conflicts.push(conflict);
              }
            } else if (result.status === "excluded") {
              const scope = syncScopeKey(change);
              if (scope.scope === "profile") {
                if (!working.excludedProfiles.includes(scope.key)) {
                  working.excludedProfiles.push(scope.key);
                }
              } else if (scope.scope === "script") {
                if (!working.excludedScripts.includes(scope.key)) {
                  working.excludedScripts.push(scope.key);
                }
              }
              removeTrackedForScope(working, scope.scope, scope.key);
            } else {
              pushFailed = true;
            }
          }
        }
      }
    }

    // 5. Commit base updates/removals for actions that actually landed.
    for (const update of plan.baseUpdates) {
      if (deferredDocIds.has(update.docId) || unappliedDocIds.has(update.docId)) continue;
      const tracked = working.tracked[update.docId];
      if (tracked && tracked.contentHash === update.contentHash && tracked.path === update.path) {
        continue;
      }
      if (isExcludedScope(working, update.kind, update.path)) continue;
      working.tracked[update.docId] = {
        docId: update.docId,
        kind: update.kind,
        path: update.path,
        contentHash: update.contentHash,
        serverSeq: update.serverSeq ?? 0,
      };
    }
    for (const docId of plan.baseRemovals) {
      if (deferredDocIds.has(docId) || unappliedDocIds.has(docId)) continue;
      const tracked = working.tracked[docId];
      if (tracked) {
        const scope = syncScopeKey(tracked);
        if (failedExclusions.has(`${scope.scope}:${scope.key}`)) continue;
        delete working.tracked[docId];
      }
    }
    // A deferred or skipped document must be seen again on the next pass, so
    // the cursor only advances once every pulled document was handled. Never
    // advance to the push response cursor: another Mac may have written
    // between our pull and our push, and that change would be skipped forever.
    if (deferredDocIds.size === 0 && unappliedDocIds.size === 0) {
      working.cursor = Math.max(working.cursor, pulled.cursor);
    }

    // Never commit A's sync state into B's account if the account switched mid-pass.
    const still = this.transport.binding();
    const latest = this.store.read();
    if (
      !still ||
      still.userId !== binding.userId ||
      still.deploymentOrigin !== binding.deploymentOrigin ||
      latest.userId !== binding.userId ||
      latest.deploymentOrigin !== binding.deploymentOrigin
    ) {
      return this.status();
    }

    const now = this.now();
    const warnings: string[] = [];
    if (failedExclusions.size > 0) {
      warnings.push(
        "Some confidential items could not be excluded on the sync service. They will retry on the next sync.",
      );
    }
    if (oversizedChanges.length > 0) {
      const paths = oversizedChanges.map((change) => change.path).join(", ");
      warnings.push(
        `Skipped files larger than ${MAX_DOC_CONTENT_BYTES / 1024} KiB: ${paths}. They stay on this Mac.`,
      );
    }
    if (historyRebuildFailed) {
      warnings.push("Some call summaries synced, but history.md could not be rebuilt yet.");
    }
    if (pushFailed) {
      warnings.push("Some changes could not be sent. They will retry on the next sync.");
    }
    working.lastSyncedAt = warnings.length > 0 ? working.lastSyncedAt : now;
    working.lastError = warnings.length > 0 ? warnings.join(" ") : null;
    // Atomic merge: preserve concurrent enabled/conflicts/deletedSeedSlugs edits
    // recorded while the network pass was in flight.
    this.store.update((current) => {
      current.tracked = working.tracked;
      current.cursor = Math.max(current.cursor, working.cursor);
      current.excludedProfiles = working.excludedProfiles;
      current.excludedScripts = working.excludedScripts;
      current.conflicts = mergeNewConflicts(current.conflicts, state.conflicts, working.conflicts);
      current.deletedSeedSlugs = mergeNewSeedSlugs(
        current.deletedSeedSlugs,
        state.deletedSeedSlugs,
        working.deletedSeedSlugs,
      );
      current.deviceId = working.deviceId ?? current.deviceId;
      current.lastSyncedAt = working.lastSyncedAt;
      current.lastError = working.lastError;
    });
    return this.status();
  }

  private async scanLocal(
    state: SyncState,
    deviceId: string,
  ): Promise<{
    docs: SyncDocumentState[];
    deferredDocIds: Set<string>;
    sessionEvents: Map<string, string>;
  }> {
    const docs: SyncDocumentState[] = [];
    const deferredDocIds = new Set<string>();
    const sessionEvents = new Map<string, string>();

    const summaries = await listProfiles(this.options.profilesRoot);
    for (const summary of summaries) {
      const slug = summary.slug;
      const profilePath = join(this.options.profilesRoot, slug, "profile.md");
      const profile = await readRevisioned(profilePath);
      if (profile) {
        docs.push({
          docId: `profile:${slug}`,
          kind: "profile",
          path: `profiles/${slug}/profile.md`,
          content: profile.content,
          contentHash: hashSyncContent(profile.content),
        });
      }
      const checklistPath = join(this.options.profilesRoot, slug, "checklist.md");
      const checklist = await readRevisioned(checklistPath);
      if (checklist) {
        docs.push({
          docId: `checklist:${slug}`,
          kind: "checklist",
          path: `profiles/${slug}/checklist.md`,
          content: checklist.content,
          contentHash: hashSyncContent(checklist.content),
        });
      }
      const notes = await listNotes(this.options.profilesRoot, slug);
      for (const note of notes) {
        if (!isValidSyncPath("note", `profiles/${slug}/context/${note.filename}`)) continue;
        docs.push({
          docId: `note:${slug}:${note.filename}`,
          kind: "note",
          path: `profiles/${slug}/context/${note.filename}`,
          content: note.content,
          contentHash: hashSyncContent(note.content),
        });
      }
    }

    const scriptFiles = await this.scriptsAdapter.list();
    const validFiles = scriptFiles.filter((file) => isValidScriptSyncFilename(file.filename));
    const trackedScripts = new Map<string, { docId: string; path: string; contentHash: string }>();
    for (const entry of Object.values(state.tracked)) {
      if (entry.kind !== "script") continue;
      trackedScripts.set(entry.docId, {
        docId: entry.docId,
        path: entry.path.replace(/^scripts\//u, ""),
        contentHash: entry.contentHash,
      });
    }
    const ids = resolveScriptDocIds({
      files: validFiles.map((file) => ({
        filename: file.filename,
        contentHash: hashSyncContent(file.content),
      })),
      tracked: trackedScripts,
      newDocId: () => this.newId(),
    });
    for (const file of validFiles) {
      const docId = ids.get(file.filename);
      if (!docId) continue;
      docs.push({
        docId,
        kind: "script",
        path: `scripts/${file.filename}`,
        content: file.content,
        contentHash: hashSyncContent(file.content),
      });
    }

    for (const meeting of await listMeetings(this.options.meetingsRoot)) {
      if (!isValidMeetingSlug(meeting.slug)) continue;
      const read = await readRevisioned(
        join(this.options.meetingsRoot, meeting.slug, "meeting.md"),
      );
      if (!read) continue;
      docs.push({
        docId: `meeting:${meeting.slug}`,
        kind: "meeting",
        path: `meetings/${meeting.slug}/meeting.md`,
        content: read.content,
        contentHash: hashSyncContent(read.content),
      });
    }

    const sessions = await listSessions(this.options.sessionsRoot);
    const includedSessions = new Set<string>();
    for (const summary of sessions) {
      const sessionId = summary.sessionId;
      if (!isValidSessionId(sessionId) || !isValidProfileSlug(summary.profileSlug)) continue;
      if (!(await this.isSessionEligibleForSync(summary))) continue;
      const data = await this.readSessionSyncBundle(sessionId, deviceId, summary);
      if (!data) continue;
      const docId = `session:${sessionId}`;
      docs.push({
        docId,
        kind: "session",
        path: `sessions/${summary.profileSlug}/${sessionId}/session.json`,
        content: data.raw,
        contentHash: hashSyncContent(data.raw),
      });
      sessionEvents.set(docId, data.eventsRaw);
      includedSessions.add(sessionId);
    }
    for (const [docId, tracked] of Object.entries(state.tracked)) {
      if (tracked.kind !== "session") continue;
      const sessionId = sessionIdOfDocId(docId);
      if (!sessionId || includedSessions.has(sessionId)) continue;
      const metadata = await readSessionMetadata(this.options.sessionsRoot, sessionId);
      if (!metadata) continue; // Session deleted locally: propagate the tombstone.
      if (!isSessionTerminal(metadata)) {
        // Open or still digesting/recapping on this Mac: keep the old remote
        // copy untouched until the next close makes it eligible again.
        docs.push({
          docId,
          kind: "session",
          path: tracked.path,
          content: "",
          contentHash: tracked.contentHash,
        });
        deferredDocIds.add(docId);
      }
      // Terminal but ineligible (recorded confidential, or profile
      // confidential/missing): omitted, so a tracked remote copy is deleted.
    }

    return { docs, deferredDocIds, sessionEvents };
  }

  private async isSessionEligibleForSync(metadata: SessionMetadata): Promise<boolean> {
    if (!isSessionTerminal(metadata)) return false;
    if (metadata.confidential === true) return false;
    if (!isValidProfileSlug(metadata.profileSlug)) return false;
    const profilePath = join(this.options.profilesRoot, metadata.profileSlug, "profile.md");
    const profile = await readRevisioned(profilePath);
    if (!profile) return false;
    return !isConfidentialContent(profile.content);
  }

  private async readSessionSyncBundle(
    sessionId: string,
    deviceId: string,
    knownMetadata?: SessionMetadata,
  ): Promise<{ raw: string; bundle: SessionSyncBundle; eventsRaw: string } | null> {
    if (!isValidSessionId(sessionId)) return null;
    const metadata =
      knownMetadata ?? (await readSessionMetadata(this.options.sessionsRoot, sessionId));
    if (!metadata) return null;
    if (!isValidProfileSlug(metadata.profileSlug)) return null;
    const dir = sessionDir(this.options.sessionsRoot, sessionId);
    const eventsRaw = (await readTextOrNull(join(dir, SESSION_EVENTS_FILENAME))) ?? "";
    const digest = await readSessionDigest(this.options.sessionsRoot, sessionId);
    const checklist = await readTextOrNull(join(dir, "checklist.json"));
    const recaps = await this.readSessionRecaps(dir, deviceId);
    const bundle: SessionSyncBundle = {
      version: 1,
      sessionId,
      profileSlug: metadata.profileSlug,
      metadata,
      digest,
      checklist,
      recaps,
      eventsHash: hashSyncContent(eventsRaw),
    };
    return { raw: serializeSessionBundle(bundle), bundle, eventsRaw };
  }

  private async readSessionRecaps(
    sessionDirPath: string,
    deviceId: string,
  ): Promise<SessionSyncRecapEntry[]> {
    const recapsDir = join(sessionDirPath, CALL_RECAP_DIR_NAME);
    let names: string[];
    try {
      names = await readdir(recapsDir);
    } catch {
      return [];
    }
    let index: Record<string, string> = {};
    const indexRaw = await readTextOrNull(join(recapsDir, SESSION_SYNC_RECAP_INDEX_FILENAME));
    if (indexRaw !== null) {
      try {
        const parsed: unknown = JSON.parse(indexRaw);
        if (isRecord(parsed)) {
          for (const [name, id] of Object.entries(parsed)) {
            if (typeof id === "string" && id.length > 0) index[name] = id;
          }
        }
      } catch {
        index = {};
      }
    }
    const entries: SessionSyncRecapEntry[] = [];
    for (const name of names.sort()) {
      const match = /^v([1-9]\d*)\.json$/.exec(name);
      if (!match) continue;
      const content = await readTextOrNull(join(recapsDir, name));
      if (content === null) continue;
      const version = Number(match[1]);
      const id = index[name] ?? `${deviceId}:v${version}:${hashSyncContent(content).slice(0, 12)}`;
      entries.push({ id, content });
    }
    entries.sort((a, b) => a.id.localeCompare(b.id));
    return entries;
  }

  private async writeSessionDirectoryAtomic(
    bundle: SessionSyncBundle,
    eventsRaw: string,
  ): Promise<boolean> {
    if (!isValidSessionId(bundle.sessionId) || !isValidProfileSlug(bundle.profileSlug)) {
      return false;
    }
    if (hashSyncContent(eventsRaw) !== bundle.eventsHash) return false;
    if (
      bundle.metadata.sessionId !== bundle.sessionId ||
      bundle.metadata.profileSlug !== bundle.profileSlug
    ) {
      return false;
    }
    const root = this.options.sessionsRoot;
    const target = sessionDir(root, bundle.sessionId);
    const suffix = `${bundle.sessionId}-${randomBytes(4).toString("hex")}`;
    const tmpDir = join(root, `.sync-tmp-${suffix}`);
    await mkdir(root, { recursive: true });
    await mkdir(tmpDir, { recursive: true });
    let canDeleteTmpDir = true;
    try {
      await writeFile(join(tmpDir, SESSION_EVENTS_FILENAME), eventsRaw, "utf8");
      if (bundle.digest !== null) {
        await writeFile(join(tmpDir, SESSION_DIGEST_FILENAME), bundle.digest, "utf8");
      }
      if (bundle.checklist !== null) {
        await writeFile(join(tmpDir, "checklist.json"), bundle.checklist, "utf8");
      }
      if (bundle.recaps.length > 0) {
        const recapsDir = join(tmpDir, CALL_RECAP_DIR_NAME);
        await mkdir(recapsDir, { recursive: true });
        const used = new Set<number>();
        const index: Record<string, string> = {};
        for (const entry of [...bundle.recaps].sort((a, b) => a.id.localeCompare(b.id))) {
          let version = preferredRecapVersion(entry.id);
          if (version === null || used.has(version)) {
            version = 1;
            while (used.has(version)) version += 1;
          }
          used.add(version);
          const filename = `v${version}.json`;
          await writeFile(
            join(recapsDir, filename),
            reversionRecapContent(entry.content, version),
            "utf8",
          );
          index[filename] = entry.id;
        }
        await writeFile(
          join(recapsDir, SESSION_SYNC_RECAP_INDEX_FILENAME),
          `${JSON.stringify(index, null, 2)}\n`,
          "utf8",
        );
      }
      const events = parseEventLog(eventsRaw).events;
      const transcript = renderTranscriptMarkdown(bundle.metadata, events);
      await writeFile(join(tmpDir, "transcript.md"), transcript, "utf8");
      await writeFile(
        join(tmpDir, SESSION_METADATA_FILENAME),
        `${JSON.stringify(bundle.metadata, null, 2)}\n`,
        "utf8",
      );

      let backupDir: string | null = null;
      const movedEntries: string[] = [];
      try {
        const existing = await readdir(target);
        if (existing.length > 0) {
          backupDir = join(root, `.sync-old-${suffix}`);
          await rename(target, backupDir);
        }
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "ENOENT") throw error;
      }
      try {
        if (backupDir !== null) {
          for (const entry of await readdir(backupDir)) {
            if (SESSION_SYNCED_ENTRIES.has(entry)) continue;
            await rename(join(backupDir, entry), join(tmpDir, entry));
            movedEntries.push(entry);
          }
        }
        await rename(tmpDir, target);
      } catch (error) {
        if (backupDir !== null) {
          let restored = true;
          for (const entry of movedEntries) {
            try {
              await rename(join(tmpDir, entry), join(backupDir, entry));
            } catch {
              restored = false;
            }
          }
          if (restored) {
            try {
              await rename(backupDir, target);
            } catch {
              restored = false;
            }
          }
          if (!restored) canDeleteTmpDir = false;
        }
        throw error;
      }
      if (backupDir !== null) await rm(backupDir, { recursive: true, force: true });
      return true;
    } catch {
      if (canDeleteTmpDir) await rm(tmpDir, { recursive: true, force: true });
      return false;
    }
  }

  private async tryMergeSessionConflict(draft: SyncConflictDraft): Promise<boolean> {
    if (draft.localContent === null || draft.remoteContent === null) return false;
    const merged = mergeSessionBundles(draft.localContent, draft.remoteContent);
    if (!merged) return false;
    const eventsPath = join(
      sessionDir(this.options.sessionsRoot, merged.bundle.sessionId),
      SESSION_EVENTS_FILENAME,
    );
    const eventsRaw = await readTextOrNull(eventsPath);
    if (eventsRaw === null) return false;
    if (hashSyncContent(eventsRaw) !== merged.bundle.eventsHash) return false;
    return this.writeSessionDirectoryAtomic(merged.bundle, eventsRaw);
  }

  private async applyRemoteAction(
    action: RemoteSyncAction,
    localById: Map<string, SyncDocumentState>,
    working: SyncState,
  ): Promise<boolean> {
    if (action.type === "delete") {
      return this.applyRemoteDelete(
        action,
        working,
        localById.get(action.docId)?.contentHash ?? null,
      );
    }
    return this.applyRemoteWrite(action, localById.get(action.docId));
  }

  private async applyRemoteWrite(
    action: RemoteWriteAction,
    expectedLocal: SyncDocumentState | undefined,
  ): Promise<boolean> {
    if (!isValidSyncPath(action.kind, action.path)) return false;
    if (action.kind === "script") {
      const nextFilename = basename(action.path);
      if (!isValidScriptSyncFilename(nextFilename)) return false;
      const previousFilename = action.previousPath ? basename(action.previousPath) : null;
      const expectedLocalHash = expectedLocal?.contentHash ?? null;
      try {
        if (previousFilename && previousFilename !== nextFilename) {
          await this.scriptsAdapter.rename(
            previousFilename,
            nextFilename,
            action.content,
            expectedLocalHash,
          );
        } else {
          await this.scriptsAdapter.write(nextFilename, action.content, expectedLocalHash);
        }
        this.notifyScriptsChanged();
        return true;
      } catch {
        return false;
      }
    }
    if (action.kind === "meeting") {
      return this.applyRemoteMeetingWrite(action, expectedLocal);
    }
    if (action.kind === "session") {
      return this.applyRemoteSessionWrite(action, expectedLocal);
    }

    return withProfileLock(this.options.profilesRoot, async () => {
      if (!isValidSyncPath(action.kind, action.path)) return false;
      const absolute = profileFilePath(this.options.profilesRoot, action.path);
      const current = await readRevisioned(absolute);
      if (expectedLocal) {
        if (!current || hashSyncContent(current.content) !== expectedLocal.contentHash)
          return false;
      } else if (current) {
        return false;
      }
      await writeAtomicRevisioned(absolute, action.content, current?.revision ?? null);
      return true;
    });
  }

  private async applyRemoteMeetingWrite(
    action: RemoteWriteAction,
    expectedLocal: SyncDocumentState | undefined,
  ): Promise<boolean> {
    const slug = meetingSlugFromPath(action.path);
    if (!slug) return false;
    const absolute = join(this.options.meetingsRoot, slug, "meeting.md");
    try {
      const current = await readRevisioned(absolute);
      if (expectedLocal) {
        if (!current || hashSyncContent(current.content) !== expectedLocal.contentHash) {
          return false;
        }
      } else if (current) {
        return false;
      }
      await writeAtomicRevisioned(absolute, action.content, current?.revision ?? null);
      return true;
    } catch {
      return false;
    }
  }

  private async applyRemoteSessionWrite(
    action: RemoteWriteAction,
    expectedLocal: SyncDocumentState | undefined,
  ): Promise<boolean> {
    const sessionId = sessionIdFromPath(action.path);
    const pathSlug = profileSlugOfSyncPath("session", action.path);
    if (!sessionId || !pathSlug) return false;
    const bundle = parseSessionBundle(action.content);
    if (!bundle || bundle.sessionId !== sessionId || bundle.profileSlug !== pathSlug) {
      return false;
    }
    const deviceId = this.store.read().deviceId ?? "local";
    if (expectedLocal) {
      const current = await this.readSessionSyncBundle(sessionId, deviceId);
      if (!current || hashSyncContent(current.raw) !== expectedLocal.contentHash) return false;
    } else {
      const existing = await readSessionMetadata(this.options.sessionsRoot, sessionId);
      if (existing) return false;
    }
    let eventsRaw: string;
    if (action.storageId) {
      let download: SyncBlobDownloadReply;
      try {
        download = await this.transport.downloadBlob(action.storageId);
      } catch {
        download = { kind: "unavailable" };
      }
      if (download.kind !== "ok") return false;
      eventsRaw = new TextDecoder().decode(download.bytes);
    } else if (bundle.eventsHash === hashSyncContent("")) {
      eventsRaw = "";
    } else {
      return false;
    }
    if (hashSyncContent(eventsRaw) !== bundle.eventsHash) return false;
    return this.writeSessionDirectoryAtomic(bundle, eventsRaw);
  }

  private async applyRemoteDelete(
    action: RemoteDeleteAction,
    working: SyncState,
    expectedLocalHash: string | null,
  ): Promise<boolean> {
    if (!isValidSyncPath(action.kind, action.path)) return false;
    if (action.kind === "script") {
      const filename = basename(action.path);
      if (!isValidScriptSyncFilename(filename)) return false;
      try {
        await this.scriptsAdapter.remove(filename, expectedLocalHash);
        this.notifyScriptsChanged();
        return true;
      } catch {
        return false;
      }
    }
    if (action.kind === "meeting") {
      const slug = meetingSlugFromPath(action.path);
      if (!slug) return false;
      const absolute = join(this.options.meetingsRoot, slug, "meeting.md");
      const current = await readRevisioned(absolute);
      if (!matchesExpectedLocalHash(current, expectedLocalHash)) return false;
      await rm(absolute, { force: true });
      await removeDirIfEmpty(join(this.options.meetingsRoot, slug));
      return true;
    }
    if (action.kind === "session") {
      const sessionId = sessionIdFromPath(action.path);
      if (!sessionId) return false;
      const deviceId = this.store.read().deviceId ?? "local";
      const current = await this.readSessionSyncBundle(sessionId, deviceId);
      if (expectedLocalHash !== null) {
        if (!current || hashSyncContent(current.raw) !== expectedLocalHash) return false;
      } else if (current) {
        return false;
      }
      await rm(sessionDir(this.options.sessionsRoot, sessionId), { recursive: true, force: true });
      return true;
    }
    if (action.kind === "profile" && action.deleteProfileSlug) {
      const slug = action.deleteProfileSlug;
      await withProfileLock(this.options.profilesRoot, async () => {
        await this.removeSyncedProfileFiles(slug, working);
      });
      if (SEED_SLUGS.has(slug) && !working.deletedSeedSlugs.includes(slug)) {
        working.deletedSeedSlugs.push(slug);
      }
      return true;
    }
    return withProfileLock(this.options.profilesRoot, async () => {
      const absolute = profileFilePath(this.options.profilesRoot, action.path);
      const current = await readRevisioned(absolute);
      if (!matchesExpectedLocalHash(current, expectedLocalHash)) return false;
      await rm(absolute, { force: true });
      return true;
    });
  }

  /**
   * Removes only unchanged, non-conflicted synced files of a profile whose
   * remote copy was deleted. Local edits, unsynced notes and conflict copies
   * stay on disk, and the folder is removed only when empty.
   */
  private async removeSyncedProfileFiles(slug: string, working: SyncState): Promise<void> {
    const conflicted = new Set<string>();
    for (const conflict of working.conflicts) {
      const localSlug = profileSlugOfSyncPath(conflict.kind, conflict.path);
      const remoteSlug =
        conflict.remotePath && conflict.remoteKind
          ? profileSlugOfSyncPath(conflict.remoteKind, conflict.remotePath)
          : null;
      if (localSlug === slug || remoteSlug === slug) conflicted.add(conflict.docId);
    }
    for (const entry of Object.values(working.tracked)) {
      if (entry.kind === "script" || entry.kind === "meeting" || entry.kind === "session") {
        continue;
      }
      if (profileSlugOfSyncPath(entry.kind, entry.path) !== slug) continue;
      if (conflicted.has(entry.docId)) continue;
      const absolute = profileFilePath(this.options.profilesRoot, entry.path);
      const current = await readRevisioned(absolute);
      if (!current) continue;
      if (hashSyncContent(current.content) !== entry.contentHash) continue;
      await rm(absolute, { force: true });
    }
    await removeDirIfEmpty(join(this.options.profilesRoot, slug, "context"));
    await removeDirIfEmpty(join(this.options.profilesRoot, slug));
  }

  private async writeConflict(draft: SyncConflictDraft): Promise<StoredSyncConflict> {
    const now = this.now();
    const baseName = safeSegment(basename(draft.path));
    const safeDoc = safeSegment(draft.docId);
    const conflictFile = `conflict-${now}-${safeDoc}-${randomBytes(3).toString("hex")}-${baseName}`;
    await mkdir(this.options.conflictsRoot, { recursive: true });
    const target = join(this.options.conflictsRoot, conflictFile);
    await writeAtomicRevisioned(target, draft.remoteContent ?? "", null);
    return {
      id: this.newId(),
      docId: draft.docId,
      kind: draft.kind,
      path: draft.path,
      conflictFile,
      createdAt: now,
      remoteContentHash: draft.remoteContentHash,
      remotePath: draft.remotePath,
      remoteKind: draft.remoteKind,
      remoteDeleted: draft.remoteDeleted,
      ...(draft.remoteStorageId !== undefined ? { remoteStorageId: draft.remoteStorageId } : {}),
      ...(draft.localContent !== null ? { localHash: hashSyncContent(draft.localContent) } : {}),
      localPreview: preview(draft.localContent),
      remotePreview: preview(draft.remoteContent),
    };
  }

  async resolveConflict(conflictId: string, choice: SyncConflictChoice): Promise<SyncStatusDto> {
    return this.enqueue(async () => {
      const state = this.store.read();
      const conflict = state.conflicts.find((entry) => entry.id === conflictId);
      if (!conflict) throw new Error("That sync conflict no longer exists.");
      if (choice !== "local" && choice !== "remote") {
        throw new Error("Unknown conflict choice.");
      }
      const working = cloneState(state);
      working.conflicts = working.conflicts.filter((entry) => entry.id !== conflictId);
      const conflictFilePath = join(this.options.conflictsRoot, conflict.conflictFile);

      if (choice === "remote") {
        const remotePath = conflict.remotePath ?? conflict.path;
        const remoteKind = conflict.remoteKind ?? conflict.kind;
        const conflictCopy = conflict.remoteDeleted ? null : await readRevisioned(conflictFilePath);
        if (!conflict.remoteDeleted && conflictCopy === null) {
          throw new Error("The conflict copy is missing.");
        }
        const localContent = await this.readLocalDocContent(conflict.kind, conflict.path);
        const localHash = localContent === null ? null : hashSyncContent(localContent);
        const expectedLocalHash = conflict.localHash ?? localHash;
        let savedLocalPath: string | null = null;
        if (localContent !== null) {
          savedLocalPath = await this.writeConflictCopy(conflict, localContent);
        }
        let sessionsChanged = false;
        let meetingsChanged = false;
        let historySlug: string | null = null;
        try {
          if (conflict.remoteDeleted) {
            await this.deleteLocalConflictDoc(
              conflict.kind,
              conflict.path,
              working,
              expectedLocalHash,
            );
            delete working.tracked[conflict.docId];
            if (conflict.kind === "session") {
              historySlug = profileSlugOfSyncPath("session", conflict.path);
              sessionsChanged = true;
            } else if (conflict.kind === "meeting") {
              meetingsChanged = true;
            }
          } else {
            const content = conflictCopy!.content;
            if (remoteKind === "session") {
              await this.applyRemoteSessionConflict(conflict, content, expectedLocalHash);
              historySlug = profileSlugOfSyncPath("session", remotePath);
              sessionsChanged = true;
            } else if (remoteKind === "script") {
              await this.writeRemoteConflictScript(
                conflict,
                remotePath,
                content,
                expectedLocalHash,
              );
            } else {
              await this.writeLocalConflictDoc(remoteKind, remotePath, content, expectedLocalHash);
              if (remoteKind === "meeting") meetingsChanged = true;
            }
            working.tracked[conflict.docId] = {
              docId: conflict.docId,
              kind: remoteKind,
              path: remotePath,
              contentHash: conflict.remoteContentHash,
              serverSeq: 0,
            };
          }
        } catch (error) {
          if (savedLocalPath !== null) await rm(savedLocalPath, { force: true });
          throw error;
        }
        if (historySlug) {
          await rebuildProfileHistoryFromSessions({
            sessionsRoot: this.options.sessionsRoot,
            profilesRoot: this.options.profilesRoot,
            profileSlug: historySlug,
          }).catch(() => undefined);
        }
        if (sessionsChanged) this.onSessionsChanged();
        if (meetingsChanged) this.onMeetingsChanged();
        // The remote copy is now live locally; the discarded local bytes stay in sync-conflicts/.
        await rm(conflictFilePath, { force: true });
      } else {
        if (conflict.remoteDeleted) {
          // Recreate on the server on the next pass.
          delete working.tracked[conflict.docId];
        } else {
          // Make the next plan see "local changed, remote unchanged" so our version pushes
          // with the remote hash it was concurrent with.
          working.tracked[conflict.docId] = {
            docId: conflict.docId,
            kind: conflict.remoteKind ?? conflict.kind,
            path: conflict.remotePath ?? conflict.path,
            contentHash: conflict.remoteContentHash,
            serverSeq: 0,
          };
        }
        // Keep conflict.conflictFile: the discarded remote copy stays in sync-conflicts/.
      }

      this.store.write(working);
      this.emit();
      if (working.enabled && this.transport.binding()) return this.runSyncInQueue();
      return this.status();
    });
  }

  private async applyRemoteSessionConflict(
    conflict: StoredSyncConflict,
    content: string,
    expectedLocalHash: string | null,
  ): Promise<void> {
    const sessionId = sessionIdFromPath(conflict.remotePath ?? conflict.path);
    if (!sessionId) throw new Error("The session conflict path is invalid.");
    const bundle = parseSessionBundle(content);
    if (!bundle || bundle.sessionId !== sessionId) {
      throw new Error("The session conflict copy is not a valid session bundle.");
    }
    if (!conflict.remoteStorageId) {
      throw new Error("The session conflict has no events blob to download.");
    }
    const download = await this.transport.downloadBlob(conflict.remoteStorageId);
    if (download.kind !== "ok") {
      throw new Error("The session events blob could not be downloaded.");
    }
    const eventsRaw = new TextDecoder().decode(download.bytes);
    if (hashSyncContent(eventsRaw) !== bundle.eventsHash) {
      throw new Error("The session events blob does not match the conflict copy.");
    }
    const deviceId = this.store.read().deviceId ?? "local";
    if (expectedLocalHash !== null) {
      const current = await this.readSessionSyncBundle(sessionId, deviceId);
      if (!current || hashSyncContent(current.raw) !== expectedLocalHash) {
        throw new Error("The local session changed since the conflict was recorded.");
      }
    } else if (await readSessionMetadata(this.options.sessionsRoot, sessionId)) {
      throw new Error("The local session changed since the conflict was recorded.");
    }
    if (!(await this.writeSessionDirectoryAtomic(bundle, eventsRaw))) {
      throw new Error("Could not write the remote session.");
    }
  }

  private async readLocalDocContent(kind: SyncKind, path: string): Promise<string | null> {
    if (kind === "script") {
      const filename = basename(path);
      if (!isValidScriptSyncFilename(filename)) return null;
      const files = await this.scriptsAdapter.list();
      return files.find((file) => file.filename === filename)?.content ?? null;
    }
    if (kind === "meeting") {
      const slug = meetingSlugFromPath(path);
      if (!slug) return null;
      return readFileOrNull(join(this.options.meetingsRoot, slug, "meeting.md"));
    }
    if (kind === "session") {
      const sessionId = sessionIdFromPath(path);
      if (!sessionId) return null;
      const data = await this.readSessionSyncBundle(
        sessionId,
        this.store.read().deviceId ?? "local",
      );
      return data?.raw ?? null;
    }
    return readFileOrNull(profileFilePath(this.options.profilesRoot, path));
  }

  private async writeConflictCopy(conflict: StoredSyncConflict, content: string): Promise<string> {
    const now = this.now();
    const baseName = safeSegment(basename(conflict.path));
    const safeDoc = safeSegment(conflict.docId);
    const conflictFile = `conflict-${now}-${safeDoc}-${randomBytes(3).toString("hex")}-${baseName}`;
    await mkdir(this.options.conflictsRoot, { recursive: true });
    const target = join(this.options.conflictsRoot, conflictFile);
    await writeAtomicRevisioned(target, content, null);
    return target;
  }

  private async writeRemoteConflictScript(
    conflict: StoredSyncConflict,
    remotePath: string,
    content: string,
    expectedLocalHash: string | null,
  ): Promise<void> {
    const targetFilename = basename(remotePath);
    if (!isValidScriptSyncFilename(targetFilename)) {
      throw new Error("The remote conflict path is not a valid script filename.");
    }
    const localFilename = basename(conflict.path);
    if (conflict.path !== remotePath && isValidScriptSyncFilename(localFilename)) {
      await this.scriptsAdapter.rename(localFilename, targetFilename, content, expectedLocalHash);
    } else {
      await this.scriptsAdapter.write(targetFilename, content, expectedLocalHash);
    }
    this.notifyScriptsChanged();
  }

  private async deleteLocalConflictDoc(
    kind: SyncKind,
    path: string,
    working: SyncState,
    expectedLocalHash: string | null,
  ): Promise<void> {
    if (kind === "script") {
      const filename = basename(path);
      if (isValidScriptSyncFilename(filename)) {
        await this.scriptsAdapter.remove(filename, expectedLocalHash);
        await Promise.resolve();
        this.notifyScriptsChanged();
      }
      return;
    }
    if (kind === "meeting") {
      const slug = meetingSlugFromPath(path);
      if (!slug) throw new Error("The meeting conflict path is invalid.");
      const absolute = join(this.options.meetingsRoot, slug, "meeting.md");
      const current = await readRevisioned(absolute);
      if (!matchesExpectedLocalHash(current, expectedLocalHash)) {
        throw new Error("The local file changed since the conflict was recorded.");
      }
      await rm(absolute, { force: true });
      await removeDirIfEmpty(join(this.options.meetingsRoot, slug));
      return;
    }
    if (kind === "session") {
      const sessionId = sessionIdFromPath(path);
      if (!sessionId) throw new Error("The session conflict path is invalid.");
      const deviceId = this.store.read().deviceId ?? "local";
      const current = await this.readSessionSyncBundle(sessionId, deviceId);
      if (expectedLocalHash === null) {
        if (current) throw new Error("The local session changed since the conflict was recorded.");
        return;
      }
      if (!current || hashSyncContent(current.raw) !== expectedLocalHash) {
        throw new Error("The local session changed since the conflict was recorded.");
      }
      await this.removeSyncedSessionEntries(sessionId);
      return;
    }
    if (kind === "profile") {
      const slug = profileSlugOfSyncPath(kind, path);
      if (!slug) return;
      await withProfileLock(this.options.profilesRoot, async () => {
        const absolute = profileFilePath(this.options.profilesRoot, path);
        const current = await readRevisioned(absolute);
        if (!matchesExpectedLocalHash(current, expectedLocalHash)) {
          throw new Error("The local file changed since the conflict was recorded.");
        }
        await rm(absolute, { force: true });
        await removeDirIfEmpty(join(this.options.profilesRoot, slug, "context"));
        await removeDirIfEmpty(join(this.options.profilesRoot, slug));
      });
      if (SEED_SLUGS.has(slug) && !working.deletedSeedSlugs.includes(slug)) {
        working.deletedSeedSlugs.push(slug);
      }
      return;
    }
    await withProfileLock(this.options.profilesRoot, async () => {
      const absolute = profileFilePath(this.options.profilesRoot, path);
      const current = await readRevisioned(absolute);
      if (!matchesExpectedLocalHash(current, expectedLocalHash)) {
        throw new Error("The local file changed since the conflict was recorded.");
      }
      await rm(absolute, { force: true });
    });
  }

  private async removeSyncedSessionEntries(sessionId: string): Promise<void> {
    const dir = sessionDir(this.options.sessionsRoot, sessionId);
    for (const filename of SESSION_SYNCED_FILES) {
      await rm(join(dir, filename), { force: true });
    }
    await rm(join(dir, CALL_RECAP_DIR_NAME), { recursive: true, force: true });
    await removeDirIfEmpty(dir);
  }

  private async writeLocalConflictDoc(
    kind: SyncKind,
    path: string,
    content: string,
    expectedLocalHash: string | null,
  ): Promise<void> {
    if (kind === "script") {
      const filename = basename(path);
      if (isValidScriptSyncFilename(filename)) {
        await this.scriptsAdapter.write(filename, content, expectedLocalHash);
        this.notifyScriptsChanged();
      }
      return;
    }
    if (kind === "meeting") {
      const slug = meetingSlugFromPath(path);
      if (!slug) throw new Error("The meeting conflict path is invalid.");
      const absolute = join(this.options.meetingsRoot, slug, "meeting.md");
      const current = await readRevisioned(absolute);
      if (!matchesExpectedLocalHash(current, expectedLocalHash)) {
        throw new Error("The local file changed since the conflict was recorded.");
      }
      await writeAtomicRevisioned(absolute, content, current?.revision ?? null);
      return;
    }
    await withProfileLock(this.options.profilesRoot, async () => {
      const absolute = profileFilePath(this.options.profilesRoot, path);
      const current = await readRevisioned(absolute);
      if (!matchesExpectedLocalHash(current, expectedLocalHash)) {
        throw new Error("The local file changed since the conflict was recorded.");
      }
      await writeAtomicRevisioned(absolute, content, current?.revision ?? null);
    });
  }

  async deleteRemote(): Promise<SyncStatusDto> {
    return this.enqueue(async () => {
      const { binding } = this.bindIfPossible();
      if (!binding) return this.status();
      const reply = await this.post("/api/v1/sync/delete-remote", {});
      if (reply.kind !== "ok") {
        this.recordError(
          reply.kind === "rejected"
            ? "Sign in again to delete synced data."
            : "Could not reach the sync service.",
        );
        this.emit();
        return this.status();
      }
      const latest = this.transport.binding();
      if (
        !latest ||
        latest.userId !== binding.userId ||
        latest.deploymentOrigin !== binding.deploymentOrigin
      ) {
        return this.status();
      }
      this.store.update((state) => {
        state.enabled = false;
        state.cursor = 0;
        state.tracked = {};
        state.conflicts = [];
        state.excludedProfiles = [];
        state.excludedScripts = [];
        state.lastSyncedAt = this.now();
        state.lastError = null;
      });
      this.emit();
      return this.status();
    });
  }
}

function toConflictDto(conflict: StoredSyncConflict): SyncConflictDto {
  return {
    id: conflict.id,
    docId: conflict.docId,
    kind: conflict.kind,
    path: conflict.path,
    conflictFile: conflict.conflictFile,
    createdAt: conflict.createdAt,
    remoteContentHash: conflict.remoteContentHash,
    remoteDeleted: conflict.remoteDeleted,
    localPreview: conflict.localPreview,
    remotePreview: conflict.remotePreview,
  };
}

function removeTrackedForScope(
  state: SyncState,
  scope: "profile" | "script" | "meeting",
  key: string,
): void {
  for (const [docId, tracked] of Object.entries(state.tracked)) {
    if (scope === "profile") {
      const slug = profileSlugOfSyncPath(tracked.kind, tracked.path);
      if (
        tracked.kind !== "script" &&
        (slug === key || tracked.path.startsWith(`profiles/${key}/`))
      ) {
        delete state.tracked[docId];
      }
    } else if (scope === "meeting") {
      if (tracked.kind === "meeting" && tracked.path.startsWith(`meetings/${key}/`)) {
        delete state.tracked[docId];
      }
    } else if (tracked.docId === key) {
      delete state.tracked[docId];
    }
  }
}

function isExcludedScope(state: SyncState, kind: SyncKind, path: string): boolean {
  if (kind === "script" || kind === "meeting") return false;
  const slug = profileSlugOfSyncPath(kind, path);
  return slug !== null && state.excludedProfiles.includes(slug);
}

function isSessionTerminal(metadata: SessionMetadata): boolean {
  if (metadata.endedAt === null) return false;
  if (metadata.digest?.status === "pending") return false;
  const recap = callRecapStateOf(metadata);
  return recap.status !== "pending" && recap.status !== "generating";
}

function sessionIdOfDocId(docId: string): string | null {
  if (!docId.startsWith("session:")) return null;
  const id = docId.slice("session:".length);
  return isValidSessionId(id) ? id : null;
}

function sessionIdFromPath(path: string): string | null {
  const segments = path.split("/");
  if (segments.length !== 4 || segments[0] !== "sessions" || segments[3] !== "session.json") {
    return null;
  }
  const id = segments[2];
  return id && isValidSessionId(id) ? id : null;
}

function meetingSlugFromPath(path: string): string | null {
  const segments = path.split("/");
  if (segments.length !== 3 || segments[0] !== "meetings" || segments[2] !== "meeting.md") {
    return null;
  }
  const slug = segments[1];
  return slug && isValidMeetingSlug(slug) ? slug : null;
}

function reversionRecapContent(content: string, version: number): string {
  try {
    const parsed: unknown = JSON.parse(content);
    if (!isRecord(parsed) || parsed.version === version) return content;
    return `${JSON.stringify({ ...parsed, version }, null, 2)}\n`;
  } catch {
    return content;
  }
}

function preferredRecapVersion(id: string): number | null {
  const match = /(?:^|:)v([1-9]\d*):/.exec(id);
  if (!match) return null;
  const version = Number(match[1]);
  return Number.isSafeInteger(version) && version > 0 ? version : null;
}

async function readTextOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    return null;
  }
}

function matchesExpectedLocalHash(
  current: { content: string } | null,
  expectedLocalHash: string | null,
): boolean {
  if (expectedLocalHash === null) return current === null;
  return current !== null && hashSyncContent(current.content) === expectedLocalHash;
}

function mergeNewConflicts(
  current: StoredSyncConflict[],
  initial: StoredSyncConflict[],
  working: StoredSyncConflict[],
): StoredSyncConflict[] {
  const initialIds = new Set(initial.map((conflict) => conflict.id));
  const result = [...current];
  for (const conflict of working) {
    if (initialIds.has(conflict.id)) continue;
    if (!result.some((existing) => existing.id === conflict.id)) result.push(conflict);
  }
  return result;
}

function mergeNewSeedSlugs(current: string[], initial: string[], working: string[]): string[] {
  const result = [...current];
  for (const slug of working) {
    if (initial.includes(slug) || result.includes(slug)) continue;
    result.push(slug);
  }
  return result;
}

async function readFileOrNull(path: string): Promise<string | null> {
  const read = await readRevisioned(path);
  return read?.content ?? null;
}

// Keep the type import used in this module's signature surface.
export type { TrackedDocument };
