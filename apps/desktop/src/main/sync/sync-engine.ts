/**
 * Cloud Sync engine for Slice 1 (ADR-0096): profiles (`profile.md`,
 * `checklist.md`, `context/*.md`) and app-wide scripts (`scripts/*.md`).
 *
 * The engine is filesystem-first: local files remain the source of truth and
 * usable offline. Writes are coordinated through the same folder locks as the
 * IPC handlers; confidential profiles fail closed (never uploaded, remote
 * copies purged via `sync/exclude`) and conflict copies always land in
 * `<userData>/sync-conflicts/`, never inside a profile's `context/` folder.
 */

import { randomBytes } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  readRevisioned,
  writeAtomicRevisioned,
} from "@invisible-assistant/overlay-core/atomic-file";
import { DEFAULT_PROFILE_SEEDS } from "@invisible-assistant/overlay-core/bootstrap";
import {
  listNotes,
  listProfiles,
  withProfileLock,
} from "@invisible-assistant/overlay-core/profile";
import {
  hashSyncContent,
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

export interface SyncTransport {
  /** The signed-in account and deployment origin, or `null` when signed out. */
  binding(): { userId: string; deploymentOrigin: string } | null;
  post(path: string, body: unknown): Promise<SyncTransportReply>;
}

export interface SyncEngineOptions {
  profilesRoot: string;
  scriptsRoot: string;
  conflictsRoot: string;
  stateStore: SyncStateStore;
  transport: SyncTransport;
  scriptsAdapter: ScriptsSyncAdapter;
  getActiveProfileSlug?: () => string | null;
  now?: () => number;
  newId?: () => string;
}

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSyncKind(value: unknown): value is SyncKind {
  return value === "profile" || value === "checklist" || value === "note" || value === "script";
}

function parseRemoteDocument(value: unknown): SyncRemoteDocument | null {
  if (!isRecord(value)) return null;
  const { docId, kind, path, content, contentHash, serverSeq, deletedAt } = value;
  if (
    !isValidSyncDocId(docId) ||
    !isSyncKind(kind) ||
    !isValidSyncPath(kind, path) ||
    typeof content !== "string" ||
    typeof contentHash !== "string" ||
    typeof serverSeq !== "number" ||
    (deletedAt !== null && typeof deletedAt !== "number")
  ) {
    return null;
  }
  return { docId, kind, path, content, contentHash, serverSeq, deletedAt };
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
    if ((scope !== "profile" && scope !== "script") || typeof key !== "string") continue;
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

export class SyncEngine {
  private readonly store: SyncStateStore;
  private readonly transport: SyncTransport;
  private readonly scriptsAdapter: ScriptsSyncAdapter;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly getActiveProfileSlug: () => string | null;
  private readonly listeners = new Set<(status: SyncStatusDto) => void>();
  private inFlight: Promise<SyncStatusDto> | null = null;
  private syncing = false;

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
    const state = this.store.read();
    const binding = this.transport.binding();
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
    const { binding, state } = this.bindIfPossible();
    if (binding && state.enabled) return this.sync();
    this.emit();
    return this.status();
  }

  async setEnabled(enabled: boolean): Promise<SyncStatusDto> {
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
    return this.sync();
  }

  async syncNow(): Promise<SyncStatusDto> {
    const { state } = this.bindIfPossible();
    if (!state.enabled) {
      this.emit();
      return this.status();
    }
    return this.sync();
  }

  /** Internal pass; single-flight so two triggers never interleave pushes. */
  private sync(): Promise<SyncStatusDto> {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.runSync()
      .catch((error: unknown) => {
        this.recordError(error instanceof Error ? error.message : String(error));
        return this.status();
      })
      .finally(() => {
        this.syncing = false;
        this.inFlight = null;
        this.emit();
      });
    return this.inFlight;
  }

  private recordError(message: string): void {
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

    this.syncing = true;
    this.emit();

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
    const remoteExclusions = new Set<string>();
    for (const marker of pulled.exclusions) {
      remoteExclusions.add(`${marker.scope}:${marker.key}`);
      if (marker.scope === "profile") {
        if (!working.excludedProfiles.includes(marker.key))
          working.excludedProfiles.push(marker.key);
      } else if (!working.excludedScripts.includes(marker.key)) {
        working.excludedScripts.push(marker.key);
      }
      // Remote exclusion keeps this Mac's local copy and stops future pushes.
      removeTrackedForScope(working, marker.scope, marker.key);
    }

    const local = await this.scanLocal(working);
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
        const list =
          exclusion.scope === "profile" ? working.excludedProfiles : working.excludedScripts;
        if (!list.includes(exclusion.key)) list.push(exclusion.key);
        removeTrackedForScope(working, exclusion.scope, exclusion.key);
      } else {
        failedExclusions.add(`${exclusion.scope}:${exclusion.key}`);
      }
    }

    const localById = new Map(local.map((doc) => [doc.docId, doc]));
    const activeSlug = this.getActiveProfileSlug();
    const deferredDocIds = new Set<string>();
    const unappliedDocIds = new Set<string>();
    const isDeferred = (kind: SyncKind, path: string, docId: string): boolean => {
      if (activeSlug === null) return false;
      const slug = profileSlugOfSyncPath(kind, path);
      if (slug === activeSlug) {
        deferredDocIds.add(docId);
        return true;
      }
      return false;
    };

    // 2. Apply remote edits, deletes and renames (never while that profile is live).
    for (const action of plan.remoteActions) {
      if (!isValidSyncPath(action.kind, action.path)) continue;
      if (isDeferred(action.kind, action.path, action.docId)) continue;
      const applied = await this.applyRemoteAction(action, localById, working);
      if (!applied) unappliedDocIds.add(action.docId);
    }

    // 3. Record conflicts locally. Conflict copies live outside context/.
    for (const draft of plan.conflicts) {
      if (draft.localPath !== null || draft.remotePath !== null) {
        const anyPath = draft.localPath ?? draft.remotePath ?? draft.path;
        if (isDeferred(draft.kind, anyPath, draft.docId)) continue;
      }
      const record = await this.writeConflict(draft);
      if (!working.conflicts.some((conflict) => conflict.docId === record.docId)) {
        working.conflicts.push(record);
      }
    }

    // 4. Push local changes. Optimistic concurrency rejects stale baseHash.
    const deviceId = working.deviceId ?? this.store.ensureDeviceId(() => this.newId());
    working.deviceId = deviceId;
    const pushChanges = plan.pushChanges.filter(
      (change) => !deferredDocIds.has(change.docId) && !unappliedDocIds.has(change.docId),
    );
    let pushFailed = false;
    let pushedCursor = 0;
    if (pushChanges.length > 0) {
      const reply = await this.post("/api/v1/sync/push", { deviceId, changes: pushChanges });
      if (reply.kind !== "ok") {
        pushFailed = true;
      } else {
        const parsed = parsePushResults(reply.json);
        if (!parsed) {
          pushFailed = true;
        } else {
          const byDoc = new Map(parsed.results.map((result) => [result.docId, result]));
          for (const change of pushChanges) {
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
              });
              if (!working.conflicts.some((entry) => entry.docId === conflict.docId)) {
                working.conflicts.push(conflict);
              }
            } else if (result.status === "excluded") {
              const scope = syncScopeKey(change);
              const list =
                scope.scope === "profile" ? working.excludedProfiles : working.excludedScripts;
              if (!list.includes(scope.key)) list.push(scope.key);
              removeTrackedForScope(working, scope.scope, scope.key);
            } else {
              pushFailed = true;
            }
          }
          pushedCursor = parsed.cursor;
        }
      }
    }

    // 5. Commit base updates/removals for actions that actually landed.
    for (const update of plan.baseUpdates) {
      if (deferredDocIds.has(update.docId) || unappliedDocIds.has(update.docId)) continue;
      if (working.tracked[update.docId]?.contentHash === update.contentHash) continue;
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
    // the cursor only advances once every pulled document was handled.
    if (deferredDocIds.size === 0 && unappliedDocIds.size === 0) {
      working.cursor = Math.max(working.cursor, pulled.cursor, pushedCursor);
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
    working.lastSyncedAt = pushFailed ? working.lastSyncedAt : now;
    working.lastError = pushFailed
      ? "Some changes could not be sent. They will retry on the next sync."
      : null;
    this.store.write(working);
    return this.status();
  }

  private async scanLocal(state: SyncState): Promise<SyncDocumentState[]> {
    const docs: SyncDocumentState[] = [];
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
    return docs;
  }

  private async applyRemoteAction(
    action: RemoteSyncAction,
    localById: Map<string, SyncDocumentState>,
    working: SyncState,
  ): Promise<boolean> {
    if (action.type === "delete") {
      return this.applyRemoteDelete(action, working);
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
      try {
        if (previousFilename && previousFilename !== nextFilename) {
          await this.scriptsAdapter.rename(previousFilename, nextFilename, action.content);
        } else {
          await this.scriptsAdapter.write(nextFilename, action.content);
        }
        return true;
      } catch {
        return false;
      }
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

  private async applyRemoteDelete(
    action: RemoteDeleteAction,
    working: SyncState,
  ): Promise<boolean> {
    if (!isValidSyncPath(action.kind, action.path)) return false;
    if (action.kind === "script") {
      const filename = basename(action.path);
      if (!isValidScriptSyncFilename(filename)) return false;
      try {
        await this.scriptsAdapter.remove(filename);
        return true;
      } catch {
        return false;
      }
    }
    if (action.kind === "profile" && action.deleteProfileSlug) {
      const slug = action.deleteProfileSlug;
      await withProfileLock(this.options.profilesRoot, async () => {
        await rm(join(this.options.profilesRoot, slug), { recursive: true, force: true });
      });
      if (SEED_SLUGS.has(slug) && !working.deletedSeedSlugs.includes(slug)) {
        working.deletedSeedSlugs.push(slug);
      }
      return true;
    }
    return withProfileLock(this.options.profilesRoot, async () => {
      const absolute = profileFilePath(this.options.profilesRoot, action.path);
      await rm(absolute, { force: true });
      return true;
    });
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
      localPreview: preview(draft.localContent),
      remotePreview: preview(draft.remoteContent),
    };
  }

  async resolveConflict(conflictId: string, choice: SyncConflictChoice): Promise<SyncStatusDto> {
    const state = this.store.read();
    const conflict = state.conflicts.find((entry) => entry.id === conflictId);
    if (!conflict) throw new Error("That sync conflict no longer exists.");
    if (choice !== "local" && choice !== "remote") {
      throw new Error("Unknown conflict choice.");
    }
    const working = cloneState(state);
    working.conflicts = working.conflicts.filter((entry) => entry.id !== conflictId);

    if (choice === "remote") {
      const remotePath = conflict.remotePath ?? conflict.path;
      const remoteKind = conflict.remoteKind ?? conflict.kind;
      if (conflict.remoteDeleted) {
        await this.deleteLocalConflictDoc(conflict.kind, conflict.path, working);
        delete working.tracked[conflict.docId];
      } else {
        const content = await readFileOrNull(
          join(this.options.conflictsRoot, conflict.conflictFile),
        );
        if (content === null) throw new Error("The conflict copy is missing.");
        await this.writeLocalConflictDoc(remoteKind, remotePath, content);
        working.tracked[conflict.docId] = {
          docId: conflict.docId,
          kind: remoteKind,
          path: remotePath,
          contentHash: conflict.remoteContentHash,
          serverSeq: 0,
        };
      }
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
    }

    this.store.write(working);
    await rm(join(this.options.conflictsRoot, conflict.conflictFile), { force: true });
    this.emit();
    if (working.enabled && this.transport.binding()) return this.sync();
    return this.status();
  }

  private async deleteLocalConflictDoc(
    kind: SyncKind,
    path: string,
    working: SyncState,
  ): Promise<void> {
    if (kind === "script") {
      const filename = basename(path);
      if (isValidScriptSyncFilename(filename)) await this.scriptsAdapter.remove(filename);
      return;
    }
    if (kind === "profile") {
      const slug = profileSlugOfSyncPath(kind, path);
      if (!slug) return;
      await withProfileLock(this.options.profilesRoot, async () => {
        await rm(join(this.options.profilesRoot, slug), { recursive: true, force: true });
      });
      if (SEED_SLUGS.has(slug) && !working.deletedSeedSlugs.includes(slug)) {
        working.deletedSeedSlugs.push(slug);
      }
      return;
    }
    await withProfileLock(this.options.profilesRoot, async () => {
      await rm(profileFilePath(this.options.profilesRoot, path), { force: true });
    });
  }

  private async writeLocalConflictDoc(
    kind: SyncKind,
    path: string,
    content: string,
  ): Promise<void> {
    if (kind === "script") {
      const filename = basename(path);
      if (isValidScriptSyncFilename(filename)) await this.scriptsAdapter.write(filename, content);
      return;
    }
    await withProfileLock(this.options.profilesRoot, async () => {
      const absolute = profileFilePath(this.options.profilesRoot, path);
      const current = await readRevisioned(absolute);
      await writeAtomicRevisioned(absolute, content, current?.revision ?? null);
    });
  }

  async deleteRemote(): Promise<SyncStatusDto> {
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

function removeTrackedForScope(state: SyncState, scope: "profile" | "script", key: string): void {
  for (const [docId, tracked] of Object.entries(state.tracked)) {
    if (scope === "profile") {
      const slug = profileSlugOfSyncPath(tracked.kind, tracked.path);
      if (
        tracked.kind !== "script" &&
        (slug === key || tracked.path.startsWith(`profiles/${key}/`))
      ) {
        delete state.tracked[docId];
      }
    } else if (tracked.docId === key) {
      delete state.tracked[docId];
    }
  }
}

function isExcludedScope(state: SyncState, kind: SyncKind, path: string): boolean {
  if (kind === "script") return false;
  const slug = profileSlugOfSyncPath(kind, path);
  return slug !== null && state.excludedProfiles.includes(slug);
}

async function readFileOrNull(path: string): Promise<string | null> {
  const read = await readRevisioned(path);
  return read?.content ?? null;
}

// Keep the type import used in this module's signature surface.
export type { TrackedDocument };
