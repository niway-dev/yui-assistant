/**
 * Pure Cloud Sync protocol (docs/features/cloud-sync.md): fail-closed confidentiality, path
 * validation, untouched-seed detection, and the three-way diff/merge plan the
 * desktop sync engine executes.
 *
 * Nothing here touches the filesystem or the network, and nothing imports the
 * scripts store: `scripts.test.ts` enforces that the model-facing code (and
 * the pure domain package around it) never loads scripts. Script filenames
 * follow the same rule as profile note filenames, so `isValidNoteFilename` is
 * reused.
 */

import { createHash } from "node:crypto";
import { computeRevision } from "./atomic-file";
import { BASE_INSTRUCTIONS as PROFILE_SEED_INSTRUCTIONS } from "./base-instructions";
import { DEFAULT_PROFILE_SEEDS } from "./bootstrap";
import { parseFrontmatter } from "./frontmatter";
import { isValidMeetingSlug } from "./meeting-slug";
import { isValidNoteFilename, isValidProfileSlug } from "./profile";
import { isValidSessionId } from "./session-store";

export type SyncKind = "profile" | "checklist" | "note" | "script" | "meeting" | "session";
export type SyncExclusionScope = "profile" | "script" | "meeting";

export interface SyncDocumentState {
  docId: string;
  kind: SyncKind;
  path: string;
  content: string;
  contentHash: string;
}

export interface SyncRemoteDocument extends SyncDocumentState {
  serverSeq: number;
  deletedAt: number | null;
  storageId?: string | null;
  updatedAt?: number;
  updatedByDeviceId?: string;
}

export interface SyncBaseState {
  docId: string;
  kind: SyncKind;
  path: string;
  contentHash: string;
  serverSeq?: number | null;
}

export interface SyncExclusionState {
  scope: SyncExclusionScope;
  key: string;
  excludedAt: number;
}

export interface RemoteWriteAction {
  type: "write";
  docId: string;
  kind: SyncKind;
  path: string;
  content: string;
  contentHash: string;
  serverSeq: number;
  previousPath: string | null;
  storageId?: string | null;
}

export interface RemoteDeleteAction {
  type: "delete";
  docId: string;
  kind: SyncKind;
  path: string;
  serverSeq: number;
  /** Set when a whole profile folder should be removed on this Mac. */
  deleteProfileSlug: string | null;
}

export type RemoteSyncAction = RemoteWriteAction | RemoteDeleteAction;

export interface PushSyncChange {
  docId: string;
  kind: SyncKind;
  path: string;
  content: string;
  contentHash: string;
  baseHash: string | null;
  deleted: boolean;
  storageId?: string | null;
}

export interface SyncConflictDraft {
  docId: string;
  kind: SyncKind;
  path: string;
  localPath: string | null;
  localContent: string | null;
  remotePath: string | null;
  remoteKind: SyncKind | null;
  remoteContent: string | null;
  remoteContentHash: string;
  remoteDeleted: boolean;
  remoteStorageId?: string | null;
}

export interface SyncExcludeRequest {
  scope: SyncExclusionScope;
  key: string;
}

export interface SyncBaseUpdate {
  docId: string;
  kind: SyncKind;
  path: string;
  contentHash: string;
  serverSeq: number | null;
}

export interface SyncPlanInput {
  local: readonly SyncDocumentState[];
  remote: readonly SyncRemoteDocument[];
  base: readonly SyncBaseState[];
  exclusions: readonly SyncExclusionState[];
  pendingConflictDocIds?: readonly string[];
}

export interface SyncPlan {
  remoteActions: RemoteSyncAction[];
  pushChanges: PushSyncChange[];
  conflicts: SyncConflictDraft[];
  exclusions: SyncExcludeRequest[];
  baseUpdates: SyncBaseUpdate[];
  baseRemovals: string[];
}

/** Full SHA-256 content fingerprint used for sync documents. */
export function hashSyncContent(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/** The same 16-hex revision `atomic-file.ts` exposes, for callers that need only a display revision. */
export function syncRevision(content: string): string {
  return computeRevision(content);
}

const OPEN_FENCE = "---";

/**
 * Fail-closed `confidential` check. Unlike `parseFrontmatter`'s managed
 * boolean (which leaves `confidential: yes` as an unknown line and therefore
 * reads as `false`), anything that is not an unquoted, unambiguous `false`
 * keeps the profile local. An unclosed frontmatter block, an ambiguous key,
 * or a malformed value is treated as confidential.
 */
export function isConfidentialContent(raw: string): boolean {
  const withoutBom = raw.startsWith("\uFEFF") ? raw.slice(1) : raw;
  const lines = withoutBom.split("\n");
  const first = lines[0] ?? "";
  const firstTrimmed = first.replace(/\r$/, "").trim();

  if (!firstTrimmed.startsWith(OPEN_FENCE)) return false;
  if (firstTrimmed !== OPEN_FENCE) return true;

  let closing = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index]!.replace(/\r$/, "").trim() === OPEN_FENCE) {
      closing = index;
      break;
    }
  }
  if (closing === -1) return true;

  for (let index = 1; index < closing; index += 1) {
    const line = lines[index]!.replace(/\r$/, "");
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (/^confidential\b/iu.test(trimmed)) {
      const match = /^confidential\s*:\s*(.*)$/iu.exec(trimmed);
      if (!match) return true;
      const value = match[1]!.trim().toLowerCase();
      if (value !== "false") return true;
    }
  }
  return false;
}

/* eslint-disable no-control-regex -- control characters are exactly what is being forbidden */
const DOC_ID_PATTERN = /^[^\u0000-\u001f/\\]+$/u;
/* eslint-enable no-control-regex */

export function isValidSyncDocId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 512 &&
    value !== "." &&
    value !== ".." &&
    !value.includes("..") &&
    DOC_ID_PATTERN.test(value)
  );
}

/** One path segment ending in `.md` — scripts use the identical rule (`isValidScriptFilename`). */
export function isValidScriptSyncFilename(value: string): boolean {
  return isValidNoteFilename(value);
}

function segmentsOf(path: string): string[] | null {
  if (typeof path !== "string" || path.length === 0 || path.length > 1024) return null;
  if (path.startsWith("/") || path.endsWith("/") || path.includes("\\")) return null;
  const segments = path.split("/");
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
    return null;
  }
  return segments;
}

/** Validates a server- or client-supplied sync path against its kind; prevents path traversal. */
export function isValidSyncPath(kind: SyncKind, path: unknown): path is string {
  if (typeof path !== "string") return false;
  const segments = segmentsOf(path);
  if (segments === null) return false;
  if (kind === "script") {
    return (
      segments.length === 2 && segments[0] === "scripts" && isValidScriptSyncFilename(segments[1]!)
    );
  }
  if (kind === "meeting") {
    return (
      segments.length === 3 &&
      segments[0] === "meetings" &&
      isValidMeetingSlug(segments[1]) &&
      segments[2] === "meeting.md"
    );
  }
  if (kind === "session") {
    return (
      segments.length === 4 &&
      segments[0] === "sessions" &&
      isValidProfileSlug(segments[1]!) &&
      isValidSessionId(segments[2]) &&
      segments[3] === "session.json"
    );
  }
  if (segments.length < 3 || segments[0] !== "profiles") return false;
  if (!isValidProfileSlug(segments[1]!)) return false;
  if (kind === "profile") {
    return segments.length === 3 && segments[2] === "profile.md";
  }
  if (kind === "checklist") {
    return segments.length === 3 && segments[2] === "checklist.md";
  }
  return segments.length === 4 && segments[2] === "context" && isValidNoteFilename(segments[3]!);
}

export function profileSlugOfSyncPath(kind: SyncKind, path: string): string | null {
  if (kind === "script" || kind === "meeting") return null;
  const segments = segmentsOf(path);
  if (segments === null) return null;
  const root = kind === "session" ? "sessions" : "profiles";
  if (segments[0] !== root || !isValidProfileSlug(segments[1]!)) {
    return null;
  }
  return segments[1]!;
}

export interface SyncScopeKey {
  scope: SyncExclusionScope;
  key: string;
}

/** Which exclusion marker governs a document: profile slug for profile/checklist/note, docId for a script. */
export function syncScopeKey(doc: { docId: string; kind: SyncKind; path: string }): SyncScopeKey {
  if (doc.kind === "script") return { scope: "script", key: doc.docId };
  if (doc.kind === "meeting") {
    const slug = segmentsOf(doc.path)?.[1];
    return { scope: "meeting", key: slug ?? doc.docId };
  }
  const slug = profileSlugOfSyncPath(doc.kind, doc.path);
  return { scope: "profile", key: slug ?? doc.docId };
}

function seedForSlug(slug: string) {
  return DEFAULT_PROFILE_SEEDS.find((seed) => seed.slug === slug) ?? null;
}

/**
 * True when a document is still the untouched default seed `bootstrap.ts`
 * writes for `interview` / `meeting`. On a first sync such a seed silently
 * adopts the other Mac's version instead of creating a conflict.
 */
export function isUntouchedSeedDocument(docId: string, content: string): boolean {
  const match = /^(profile|checklist):(.+)$/u.exec(docId);
  if (!match) return false;
  const kind = match[1]!;
  const slug = match[2]!;
  if (!seedForSlug(slug)) return false;
  if (kind === "checklist") return content === "";
  if (kind !== "profile") return false;

  const parsed = parseFrontmatter(content);
  if (!parsed.hadFrontmatterBlock) return false;
  const seed = seedForSlug(slug)!;
  const { managed, unknownLines } = parsed.frontmatter;
  if (unknownLines.length > 0) return false;
  if (managed.name !== seed.displayName) return false;
  if (managed.confidential !== false) return false;
  if (managed.model !== undefined) return false;
  if (managed.icon !== undefined) return false;
  if (managed.audioSaving !== undefined) return false;
  return parsed.body === defaultSeedInstructions();
}

function defaultSeedInstructions(): string {
  // The same constant `createProfile` seeds a new profile with, kept in one place.
  return PROFILE_SEED_INSTRUCTIONS;
}

function localMatchesBase(
  local: SyncDocumentState | undefined,
  base: SyncBaseState | undefined,
): boolean {
  if (!base) return local === undefined;
  if (!local) return false;
  return local.contentHash === base.contentHash && local.path === base.path;
}

/**
 * Pure three-way plan. Deterministic: same inputs produce the same actions.
 * Confidential profiles never upload, and appear in `exclusions` until the
 * server already has their exclusion marker.
 */
export function planSync(input: SyncPlanInput): SyncPlan {
  const localMap = new Map<string, SyncDocumentState>();
  for (const doc of input.local) {
    if (!isValidSyncDocId(doc.docId) || !isValidSyncPath(doc.kind, doc.path)) continue;
    localMap.set(doc.docId, doc);
  }
  const remoteMap = new Map<string, SyncRemoteDocument>();
  for (const doc of input.remote) {
    if (!isValidSyncDocId(doc.docId) || !isValidSyncPath(doc.kind, doc.path)) continue;
    remoteMap.set(doc.docId, doc);
  }
  const baseMap = new Map<string, SyncBaseState>();
  for (const base of input.base) {
    if (!isValidSyncDocId(base.docId)) continue;
    baseMap.set(base.docId, base);
  }

  const excluded = new Set<string>();
  for (const marker of input.exclusions) {
    excluded.add(`${marker.scope}:${marker.key}`);
  }
  const pendingConflicts = new Set(input.pendingConflictDocIds ?? []);

  const confidentialProfiles = new Set<string>();
  for (const doc of localMap.values()) {
    if (doc.kind !== "profile") continue;
    if (!isConfidentialContent(doc.content)) continue;
    const slug = profileSlugOfSyncPath(doc.kind, doc.path);
    if (slug) confidentialProfiles.add(slug);
  }

  const plan: SyncPlan = {
    remoteActions: [],
    pushChanges: [],
    conflicts: [],
    exclusions: [],
    baseUpdates: [],
    baseRemovals: [],
  };

  for (const slug of [...confidentialProfiles].sort()) {
    const marker = `profile:${slug}`;
    if (!excluded.has(marker)) {
      plan.exclusions.push({ scope: "profile", key: slug });
    }
    excluded.add(marker);
  }

  const allDocIds = new Set([
    ...localMap.keys(),
    ...remoteMap.keys(),
    ...baseMap.keys(),
    ...pendingConflicts,
  ]);

  for (const docId of [...allDocIds].sort()) {
    if (pendingConflicts.has(docId)) continue;

    const local = localMap.get(docId);
    const remote = remoteMap.get(docId);
    const base = baseMap.get(docId);
    const scopeDoc =
      local ?? remote ?? (base ? { ...base, content: "", contentHash: base.contentHash } : null);
    if (!scopeDoc) continue;
    const scope = syncScopeKey(scopeDoc);
    if (excluded.has(`${scope.scope}:${scope.key}`)) {
      if (base) plan.baseRemovals.push(docId);
      continue;
    }

    const remoteLive = remote && remote.deletedAt === null ? remote : undefined;
    const remoteTombstone = remote && remote.deletedAt !== null ? remote : undefined;

    const localChanged = !localMatchesBase(local, base);
    const remoteChanged = remoteLive
      ? base === undefined ||
        remoteLive.contentHash !== base.contentHash ||
        remoteLive.path !== base.path
      : remoteTombstone !== undefined;

    if (base === undefined && local === undefined && remoteTombstone !== undefined) {
      // A stale tombstone for a document this Mac never tracked: nothing to do locally.
      continue;
    }

    if (!localChanged && !remoteChanged) {
      if (
        local &&
        remoteLive &&
        local.contentHash === remoteLive.contentHash &&
        local.path === remoteLive.path
      ) {
        plan.baseUpdates.push({
          docId,
          kind: local.kind,
          path: local.path,
          contentHash: local.contentHash,
          serverSeq: remoteLive.serverSeq,
        });
      }
      continue;
    }

    if (localChanged && !remoteChanged) {
      if (local) {
        plan.pushChanges.push({
          docId,
          kind: local.kind,
          path: local.path,
          content: local.content,
          contentHash: local.contentHash,
          baseHash: base?.contentHash ?? null,
          deleted: false,
        });
      } else if (base) {
        plan.pushChanges.push({
          docId,
          kind: base.kind,
          path: base.path,
          content: "",
          contentHash: "",
          baseHash: base.contentHash,
          deleted: true,
        });
      }
      continue;
    }

    if (!localChanged && remoteChanged) {
      if (remoteLive) {
        const previousPath = local?.path ?? base?.path ?? null;
        plan.remoteActions.push({
          type: "write",
          docId,
          kind: remoteLive.kind,
          path: remoteLive.path,
          content: remoteLive.content,
          contentHash: remoteLive.contentHash,
          serverSeq: remoteLive.serverSeq,
          previousPath,
          storageId: remoteLive.storageId ?? null,
        });
        plan.baseUpdates.push({
          docId,
          kind: remoteLive.kind,
          path: remoteLive.path,
          contentHash: remoteLive.contentHash,
          serverSeq: remoteLive.serverSeq,
        });
      } else if (remoteTombstone && base) {
        plan.remoteActions.push({
          type: "delete",
          docId,
          kind: base.kind,
          path: base.path,
          serverSeq: remoteTombstone.serverSeq,
          deleteProfileSlug:
            base.kind === "profile" ? profileSlugOfSyncPath(base.kind, base.path) : null,
        });
        plan.baseRemovals.push(docId);
      }
      continue;
    }

    // Both sides changed since the base.
    if (local && remoteLive) {
      const localUntouched = isUntouchedSeedDocument(docId, local.content);
      const remoteUntouched = isUntouchedSeedDocument(docId, remoteLive.content);

      if (local.contentHash === remoteLive.contentHash && local.path === remoteLive.path) {
        plan.baseUpdates.push({
          docId,
          kind: local.kind,
          path: local.path,
          contentHash: local.contentHash,
          serverSeq: remoteLive.serverSeq,
        });
        continue;
      }

      if (local.contentHash === remoteLive.contentHash && local.path !== remoteLive.path) {
        // Same bytes, two different renames: a path conflict, not a content conflict.
        plan.conflicts.push({
          docId,
          kind: local.kind,
          path: local.path,
          localPath: local.path,
          localContent: local.content,
          remotePath: remoteLive.path,
          remoteKind: remoteLive.kind,
          remoteContent: remoteLive.content,
          remoteContentHash: remoteLive.contentHash,
          remoteDeleted: false,
          remoteStorageId: remoteLive.storageId ?? null,
        });
        continue;
      }

      if (localUntouched && remoteUntouched) {
        // Both untouched seeds (for example two bootstrap vintages): adopt remote silently.
        plan.remoteActions.push({
          type: "write",
          docId,
          kind: remoteLive.kind,
          path: remoteLive.path,
          content: remoteLive.content,
          contentHash: remoteLive.contentHash,
          serverSeq: remoteLive.serverSeq,
          previousPath: local.path,
          storageId: remoteLive.storageId ?? null,
        });
        plan.baseUpdates.push({
          docId,
          kind: remoteLive.kind,
          path: remoteLive.path,
          contentHash: remoteLive.contentHash,
          serverSeq: remoteLive.serverSeq,
        });
        continue;
      }

      if (localUntouched) {
        plan.remoteActions.push({
          type: "write",
          docId,
          kind: remoteLive.kind,
          path: remoteLive.path,
          content: remoteLive.content,
          contentHash: remoteLive.contentHash,
          serverSeq: remoteLive.serverSeq,
          previousPath: local.path,
          storageId: remoteLive.storageId ?? null,
        });
        plan.baseUpdates.push({
          docId,
          kind: remoteLive.kind,
          path: remoteLive.path,
          contentHash: remoteLive.contentHash,
          serverSeq: remoteLive.serverSeq,
        });
        continue;
      }

      if (remoteUntouched) {
        plan.pushChanges.push({
          docId,
          kind: local.kind,
          path: local.path,
          content: local.content,
          contentHash: local.contentHash,
          baseHash: remoteLive.contentHash,
          deleted: false,
        });
        continue;
      }

      plan.conflicts.push({
        docId,
        kind: local.kind,
        path: local.path,
        localPath: local.path,
        localContent: local.content,
        remotePath: remoteLive.path,
        remoteKind: remoteLive.kind,
        remoteContent: remoteLive.content,
        remoteContentHash: remoteLive.contentHash,
        remoteDeleted: false,
        remoteStorageId: remoteLive.storageId ?? null,
      });
      continue;
    }

    if (!local && remoteLive) {
      const remoteUntouched = isUntouchedSeedDocument(docId, remoteLive.content);
      if (remoteUntouched) {
        // Deleting an untouched seed beats the seed itself; propagate the deletion.
        plan.pushChanges.push({
          docId,
          kind: remoteLive.kind,
          path: remoteLive.path,
          content: "",
          contentHash: "",
          baseHash: remoteLive.contentHash,
          deleted: true,
        });
        continue;
      }
      plan.conflicts.push({
        docId,
        kind: remoteLive.kind,
        path: remoteLive.path,
        localPath: null,
        localContent: null,
        remotePath: remoteLive.path,
        remoteKind: remoteLive.kind,
        remoteContent: remoteLive.content,
        remoteContentHash: remoteLive.contentHash,
        remoteDeleted: false,
        remoteStorageId: remoteLive.storageId ?? null,
      });
      continue;
    }

    if (local && !remoteLive) {
      const localUntouched = isUntouchedSeedDocument(docId, local.content);
      if (remoteTombstone && localUntouched) {
        plan.remoteActions.push({
          type: "delete",
          docId,
          kind: local.kind,
          path: local.path,
          serverSeq: remoteTombstone.serverSeq,
          deleteProfileSlug:
            local.kind === "profile" ? profileSlugOfSyncPath(local.kind, local.path) : null,
        });
        plan.baseRemovals.push(docId);
        continue;
      }
      plan.conflicts.push({
        docId,
        kind: local.kind,
        path: local.path,
        localPath: local.path,
        localContent: local.content,
        remotePath: remoteTombstone?.path ?? null,
        remoteKind: remoteTombstone?.kind ?? null,
        remoteContent: null,
        remoteContentHash: remoteTombstone?.contentHash ?? "",
        remoteDeleted: true,
      });
      continue;
    }

    // Both deleted: converged.
    if (base) plan.baseRemovals.push(docId);
  }

  // Keep the sorted, deterministic order for callers comparing plans in tests.
  plan.conflicts.sort((a, b) => a.docId.localeCompare(b.docId));
  plan.exclusions.sort((a, b) => `${a.scope}:${a.key}`.localeCompare(`${b.scope}:${b.key}`));
  return plan;
}

/** Assigns a stable docId to a script by matching tracked paths, including case-only renames. */
export function resolveScriptDocIds(input: {
  files: readonly { filename: string; contentHash: string }[];
  tracked: ReadonlyMap<string, { docId: string; path: string; contentHash: string }>;
  newDocId: () => string;
}): Map<string, string> {
  const byPath = new Map<string, { docId: string; path: string; contentHash: string }>();
  for (const entry of input.tracked.values()) byPath.set(entry.path, entry);

  const result = new Map<string, string>();
  const unmatchedFiles: { filename: string; contentHash: string }[] = [];
  const used = new Set<string>();

  for (const file of input.files) {
    const exact = byPath.get(file.filename);
    if (exact) {
      result.set(file.filename, exact.docId);
      used.add(exact.docId);
      continue;
    }
    unmatchedFiles.push(file);
  }

  const caseOnly = new Map<string, SyncBaseState>();
  for (const entry of byPath.values()) {
    if (used.has(entry.docId)) continue;
    caseOnly.set(entry.path.toLowerCase(), entry as SyncBaseState);
  }

  const stillUnmatched: typeof unmatchedFiles = [];
  for (const file of unmatchedFiles) {
    const match = caseOnly.get(file.filename.toLowerCase());
    if (match && !used.has(match.docId)) {
      result.set(file.filename, match.docId);
      used.add(match.docId);
      continue;
    }
    stillUnmatched.push(file);
  }

  const missingTracked = [...input.tracked.values()].filter((entry) => !used.has(entry.docId));

  if (missingTracked.length === 1 && stillUnmatched.length === 1) {
    result.set(stillUnmatched[0]!.filename, missingTracked[0]!.docId);
    used.add(missingTracked[0]!.docId);
    return result;
  }

  for (const file of stillUnmatched) {
    const sameContent = missingTracked.find(
      (entry) => !used.has(entry.docId) && entry.contentHash === file.contentHash,
    );
    if (sameContent) {
      result.set(file.filename, sameContent.docId);
      used.add(sameContent.docId);
    } else {
      result.set(file.filename, input.newDocId());
    }
  }
  return result;
}
