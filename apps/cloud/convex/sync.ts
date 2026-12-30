import type { Id } from "./_generated/dataModel";
import type { Infer } from "convex/values";
import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalMutation, internalQuery } from "./_generated/server";
import {
  isSyncExclusionScope,
  isSyncKind,
  isValidExclusionKey,
  isValidSyncDocId,
  isValidSyncPath,
  syncScopeKeyOf,
  type SyncExclusionScope,
  type SyncKind,
} from "./lib/syncValidation";

export const syncKindValidator = v.union(
  v.literal("profile"),
  v.literal("checklist"),
  v.literal("note"),
  v.literal("script"),
  v.literal("meeting"),
  v.literal("session"),
);

export const syncScopeValidator = v.union(
  v.literal("profile"),
  v.literal("script"),
  v.literal("meeting"),
);

export const syncDocumentRecord = v.object({
  docId: v.string(),
  kind: syncKindValidator,
  path: v.string(),
  content: v.string(),
  contentHash: v.string(),
  storageId: v.union(v.id("_storage"), v.null()),
  serverSeq: v.number(),
  deletedAt: v.union(v.number(), v.null()),
  updatedAt: v.number(),
  updatedByDeviceId: v.string(),
});

export type SyncDocumentRecord = Infer<typeof syncDocumentRecord>;

export const syncExclusionRecord = v.object({
  scope: syncScopeValidator,
  key: v.string(),
  excludedAt: v.number(),
});

export type SyncExclusionRecord = Infer<typeof syncExclusionRecord>;

export const syncPushChange = v.object({
  docId: v.string(),
  kind: syncKindValidator,
  path: v.string(),
  content: v.string(),
  contentHash: v.string(),
  baseHash: v.union(v.string(), v.null()),
  deleted: v.boolean(),
  storageId: v.optional(v.union(v.id("_storage"), v.null())),
});

export type SyncPushChange = Infer<typeof syncPushChange>;

export const syncPushResult = v.object({
  docId: v.string(),
  status: v.union(
    v.literal("ok"),
    v.literal("conflict"),
    v.literal("excluded"),
    v.literal("invalid"),
  ),
  document: v.union(syncDocumentRecord, v.null()),
});

export type SyncPushResult = Infer<typeof syncPushResult>;

/** Bound per document; keeps a misbehaving client from filling the database in one call. */
export const MAX_PUSH_CHANGES = 500;
/** UTF-8 bytes, comfortably under Convex's 1 MiB document limit. */
export const MAX_DOC_CONTENT_BYTES = 512 * 1024;
export const MAX_DOCUMENT_BYTES = MAX_DOC_CONTENT_BYTES;
/** Largest `events.jsonl` blob a session may upload; checked at upload and registration. */
export const MAX_BLOB_BYTES = 16 * 1024 * 1024;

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

function toDocumentRecord(doc: Doc<"syncDocuments">): SyncDocumentRecord {
  return {
    docId: doc.docId,
    kind: doc.kind,
    path: doc.path,
    content: doc.content,
    contentHash: doc.contentHash,
    storageId: doc.storageId ?? null,
    serverSeq: doc.serverSeq,
    deletedAt: doc.deletedAt,
    updatedAt: doc.updatedAt,
    updatedByDeviceId: doc.updatedByDeviceId,
  };
}

function toExclusionRecord(doc: Doc<"syncExclusions">): SyncExclusionRecord {
  return { scope: doc.scope, key: doc.key, excludedAt: doc.excludedAt };
}

async function currentSeq(ctx: Pick<QueryCtx, "db">, userId: string): Promise<number> {
  const meta = await ctx.db
    .query("syncMeta")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  return meta?.lastSeq ?? 0;
}

async function saveSeq(
  ctx: Pick<MutationCtx, "db">,
  userId: string,
  lastSeq: number,
): Promise<void> {
  const meta = await ctx.db
    .query("syncMeta")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  if (meta) {
    if (meta.lastSeq !== lastSeq) await ctx.db.patch(meta._id, { lastSeq });
    return;
  }
  if (lastSeq > 0) await ctx.db.insert("syncMeta", { userId, lastSeq });
}

/** Removes an uploaded blob and every ownership row pointing at it. */
async function forgetBlob(
  ctx: Pick<MutationCtx, "db" | "storage">,
  userId: string,
  storageId: Id<"_storage">,
): Promise<void> {
  const rows = await ctx.db
    .query("syncBlobs")
    .withIndex("by_user_storage", (q) => q.eq("userId", userId).eq("storageId", storageId))
    .collect();
  for (const row of rows) await ctx.db.delete(row._id);
  try {
    await ctx.storage.delete(storageId);
  } catch {
    // Already gone: the ownership row is the source of truth.
  }
}

/** Deletes a blob ownership row and its stored file. */
async function deleteBlobRow(
  ctx: Pick<MutationCtx, "db" | "storage">,
  row: Doc<"syncBlobs">,
): Promise<void> {
  await ctx.db.delete(row._id);
  try {
    await ctx.storage.delete(row.storageId);
  } catch {
    // Already gone: the ownership row is the source of truth.
  }
}

/** True when a blob docId belongs to the profile/script/meeting scope being excluded. */
function docIdBelongsToScope(docId: string, scope: SyncExclusionScope, key: string): boolean {
  if (scope === "profile") {
    return (
      docId === `profile:${key}` || docId === `checklist:${key}` || docId.startsWith(`note:${key}:`)
    );
  }
  if (scope === "meeting") return docId === `meeting:${key}`;
  return docId === key;
}

/** True when `storageId` was uploaded for `docId` by `userId` and not yet consumed by another doc. */
async function ownedBlobRow(
  ctx: Pick<MutationCtx, "db">,
  userId: string,
  storageId: Id<"_storage">,
  docId: string,
): Promise<Doc<"syncBlobs"> | null> {
  const rows = await ctx.db
    .query("syncBlobs")
    .withIndex("by_user_storage", (q) => q.eq("userId", userId).eq("storageId", storageId))
    .collect();
  return rows.find((row) => row.docId === docId) ?? null;
}

export const pull = internalQuery({
  args: { userId: v.string(), sinceSeq: v.number() },
  returns: v.object({
    documents: v.array(syncDocumentRecord),
    exclusions: v.array(syncExclusionRecord),
    cursor: v.number(),
  }),
  handler: async (ctx, { userId, sinceSeq }) => {
    const cursor = await currentSeq(ctx, userId);
    const documents = await ctx.db
      .query("syncDocuments")
      .withIndex("by_user_seq", (q) => q.eq("userId", userId).gt("serverSeq", sinceSeq))
      .collect();
    const exclusions = await ctx.db
      .query("syncExclusions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return {
      documents: documents.map(toDocumentRecord),
      exclusions: exclusions.map(toExclusionRecord),
      cursor: Math.max(cursor, sinceSeq),
    };
  },
});

/** Records an uploaded blob's owner before a push attaches it to a session document. */
export const registerBlob = internalMutation({
  args: {
    userId: v.string(),
    docId: v.string(),
    profileSlug: v.optional(v.string()),
    storageId: v.id("_storage"),
    size: v.number(),
    now: v.number(),
  },
  returns: v.object({ storageId: v.id("_storage") }),
  handler: async (ctx, { userId, docId, profileSlug, storageId, size, now }) => {
    if (!isValidSyncDocId(docId)) throw new Error("sync.registerBlob: invalid docId");
    if (profileSlug !== undefined && !isValidExclusionKey("profile", profileSlug)) {
      throw new Error("sync.registerBlob: invalid profileSlug");
    }
    if (!Number.isFinite(size) || size < 0 || size > MAX_BLOB_BYTES) {
      throw new Error("sync.registerBlob: blob exceeds the size cap");
    }
    const existing = await ctx.db
      .query("syncBlobs")
      .withIndex("by_user_storage", (q) => q.eq("userId", userId).eq("storageId", storageId))
      .collect();
    if (existing.length === 0) {
      await ctx.db.insert("syncBlobs", {
        userId,
        docId,
        ...(profileSlug !== undefined ? { profileSlug } : {}),
        storageId,
        size,
        createdAt: now,
      });
    }
    return { storageId };
  },
});

/** Download authorization: only the user who uploaded the blob may read it. */
export const blobOwner = internalQuery({
  args: { userId: v.string(), storageId: v.id("_storage") },
  returns: v.union(v.object({ docId: v.string(), size: v.number() }), v.null()),
  handler: async (ctx, { userId, storageId }) => {
    const row = await ctx.db
      .query("syncBlobs")
      .withIndex("by_user_storage", (q) => q.eq("userId", userId).eq("storageId", storageId))
      .first();
    return row ? { docId: row.docId, size: row.size } : null;
  },
});

export const push = internalMutation({
  args: {
    userId: v.string(),
    deviceId: v.string(),
    changes: v.array(syncPushChange),
    now: v.number(),
  },
  returns: v.object({ results: v.array(syncPushResult), cursor: v.number() }),
  handler: async (ctx, { userId, deviceId, changes, now }) => {
    let seq = await currentSeq(ctx, userId);
    const results: SyncPushResult[] = [];

    for (const change of changes.slice(0, MAX_PUSH_CHANGES)) {
      let providedStorageId: Id<"_storage"> | null = null;
      if (change.storageId != null) {
        if (change.kind !== "session" || change.deleted) {
          results.push({ docId: change.docId, status: "invalid", document: null });
          continue;
        }
        const row = await ownedBlobRow(ctx, userId, change.storageId, change.docId);
        if (!row) {
          results.push({ docId: change.docId, status: "invalid", document: null });
          continue;
        }
        providedStorageId = change.storageId;
      }

      if (
        !isSyncKind(change.kind) ||
        !isValidSyncDocId(change.docId) ||
        !isValidSyncPath(change.kind, change.path) ||
        utf8ByteLength(change.content) > MAX_DOC_CONTENT_BYTES
      ) {
        if (providedStorageId) await forgetBlob(ctx, userId, providedStorageId);
        results.push({ docId: change.docId, status: "invalid", document: null });
        continue;
      }

      const scope = syncScopeKeyOf(change);
      const exclusion = await ctx.db
        .query("syncExclusions")
        .withIndex("by_user_scope_key", (q) =>
          q.eq("userId", userId).eq("scope", scope.scope).eq("key", scope.key),
        )
        .unique();
      if (exclusion) {
        if (providedStorageId) await forgetBlob(ctx, userId, providedStorageId);
        results.push({ docId: change.docId, status: "excluded", document: null });
        continue;
      }

      const existing = await ctx.db
        .query("syncDocuments")
        .withIndex("by_user_doc", (q) => q.eq("userId", userId).eq("docId", change.docId))
        .unique();
      const live = existing && existing.deletedAt === null ? existing : null;

      if (live) {
        if (change.baseHash !== live.contentHash) {
          if (providedStorageId) await forgetBlob(ctx, userId, providedStorageId);
          results.push({
            docId: change.docId,
            status: "conflict",
            document: toDocumentRecord(live),
          });
          continue;
        }
        seq += 1;
        const previousStorageId = live.storageId ?? null;
        if (change.deleted) {
          const patch = {
            deletedAt: now,
            content: "",
            contentHash: "",
            storageId: undefined,
            serverSeq: seq,
            updatedAt: now,
            updatedByDeviceId: deviceId,
          };
          await ctx.db.patch(live._id, patch);
          if (previousStorageId && previousStorageId !== providedStorageId) {
            await forgetBlob(ctx, userId, previousStorageId);
          }
          if (providedStorageId) await forgetBlob(ctx, userId, providedStorageId);
          results.push({
            docId: change.docId,
            status: "ok",
            document: toDocumentRecord({ ...live, ...patch }),
          });
        } else {
          const nextStorageId = providedStorageId ?? previousStorageId;
          const patch = {
            kind: change.kind,
            path: change.path,
            content: change.content,
            contentHash: change.contentHash,
            storageId: nextStorageId ?? undefined,
            serverSeq: seq,
            updatedAt: now,
            updatedByDeviceId: deviceId,
          };
          await ctx.db.patch(live._id, patch);
          if (previousStorageId && previousStorageId !== nextStorageId) {
            await forgetBlob(ctx, userId, previousStorageId);
          }
          results.push({
            docId: change.docId,
            status: "ok",
            document: toDocumentRecord({ ...live, ...patch }),
          });
        }
        continue;
      }

      if (change.baseHash !== null) {
        if (providedStorageId) await forgetBlob(ctx, userId, providedStorageId);
        results.push({
          docId: change.docId,
          status: "conflict",
          document: existing ? toDocumentRecord(existing) : null,
        });
        continue;
      }

      if (change.deleted) {
        if (providedStorageId) await forgetBlob(ctx, userId, providedStorageId);
        results.push({
          docId: change.docId,
          status: "ok",
          document: existing ? toDocumentRecord(existing) : null,
        });
        continue;
      }

      seq += 1;
      const row = {
        userId,
        docId: change.docId,
        kind: change.kind,
        path: change.path,
        content: change.content,
        contentHash: change.contentHash,
        ...(providedStorageId ? { storageId: providedStorageId } : {}),
        serverSeq: seq,
        deletedAt: null,
        updatedAt: now,
        updatedByDeviceId: deviceId,
      };
      if (existing) {
        const previousStorageId = existing.storageId ?? null;
        await ctx.db.patch(existing._id, {
          ...row,
          storageId: providedStorageId ?? undefined,
        });
        if (previousStorageId && previousStorageId !== providedStorageId) {
          await forgetBlob(ctx, userId, previousStorageId);
        }
        results.push({
          docId: change.docId,
          status: "ok",
          document: toDocumentRecord({
            ...existing,
            ...row,
            storageId: providedStorageId ?? undefined,
          }),
        });
      } else {
        const id = await ctx.db.insert("syncDocuments", row);
        results.push({
          docId: change.docId,
          status: "ok",
          document: toDocumentRecord({ ...row, _id: id, _creationTime: 0 } as Doc<"syncDocuments">),
        });
      }
    }

    await saveSeq(ctx, userId, seq);
    return { results, cursor: seq };
  },
});

/** `false -> true` confidentiality (or another explicit exclusion): purge remote docs, keep a marker. */
export const exclude = internalMutation({
  args: {
    userId: v.string(),
    scope: syncScopeValidator,
    key: v.string(),
    now: v.number(),
  },
  returns: v.object({ purged: v.number() }),
  handler: async (ctx, { userId, scope, key, now }) => {
    if (!isValidExclusionKey(scope, key)) {
      throw new Error("sync.exclude: invalid exclusion key");
    }
    const documents = await ctx.db
      .query("syncDocuments")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    let purged = 0;
    const purgedDocIds = new Set<string>();
    for (const doc of documents) {
      if (!isSyncKind(doc.kind)) continue;
      const docScope = syncScopeKeyOf({
        docId: doc.docId,
        kind: doc.kind as SyncKind,
        path: doc.path,
      });
      if (docScope.scope !== scope || docScope.key !== key) continue;
      if (doc.storageId) await forgetBlob(ctx, userId, doc.storageId);
      // Hard delete: no tombstone may propagate a deletion to another Mac.
      await ctx.db.delete(doc._id);
      purgedDocIds.add(doc.docId);
      purged += 1;
    }
    // Failed/interrupted pushes leave uploaded blobs whose doc never attached:
    // remove every remaining blob row for the purged docs and the scope's docId prefixes.
    const blobs = await ctx.db
      .query("syncBlobs")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const blob of blobs) {
      const matchesProfile = scope === "profile" && blob.profileSlug === key;
      if (
        !matchesProfile &&
        !purgedDocIds.has(blob.docId) &&
        !docIdBelongsToScope(blob.docId, scope, key)
      ) {
        continue;
      }
      await deleteBlobRow(ctx, blob);
    }
    const existing = await ctx.db
      .query("syncExclusions")
      .withIndex("by_user_scope_key", (q) =>
        q
          .eq("userId", userId)
          .eq("scope", scope as SyncExclusionScope)
          .eq("key", key),
      )
      .unique();
    if (!existing) {
      await ctx.db.insert("syncExclusions", {
        userId,
        scope: scope as SyncExclusionScope,
        key,
        excludedAt: now,
      });
    }
    return { purged };
  },
});

/** The separate "delete remote data" control: empties every synced document and blob for the user. */
export const deleteRemote = internalMutation({
  args: { userId: v.string() },
  returns: v.object({ purged: v.number() }),
  handler: async (ctx, { userId }) => {
    const documents = await ctx.db
      .query("syncDocuments")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const doc of documents) {
      if (doc.storageId) await forgetBlob(ctx, userId, doc.storageId);
      await ctx.db.delete(doc._id);
    }
    const blobs = await ctx.db
      .query("syncBlobs")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const blob of blobs) {
      await ctx.db.delete(blob._id);
      try {
        await ctx.storage.delete(blob.storageId);
      } catch {
        // Already removed with its document above.
      }
    }
    const exclusions = await ctx.db
      .query("syncExclusions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const exclusion of exclusions) await ctx.db.delete(exclusion._id);
    return { purged: documents.length };
  },
});

const ORPHAN_BLOB_GRACE_MS = 60 * 60 * 1000;

/**
 * Hourly cleanup for uploads that never attached to a session document (a push
 * failed, conflicted or the upload was abandoned). Attached blobs are kept
 * while their document references them; unattached rows older than one hour
 * are deleted together with their Convex `_storage` file.
 */
export const pruneOrphanedBlobs = internalMutation({
  args: {},
  returns: v.object({ pruned: v.number() }),
  handler: async (ctx) => {
    const cutoff = Date.now() - ORPHAN_BLOB_GRACE_MS;
    const blobs = await ctx.db.query("syncBlobs").collect();
    const attachedByUser = new Map<string, Set<Id<"_storage">>>();
    let pruned = 0;
    for (const blob of blobs) {
      if (blob.createdAt >= cutoff) continue;
      let attached = attachedByUser.get(blob.userId);
      if (!attached) {
        const documents = await ctx.db
          .query("syncDocuments")
          .withIndex("by_user", (q) => q.eq("userId", blob.userId))
          .collect();
        attached = new Set<Id<"_storage">>();
        for (const doc of documents) {
          if (doc.storageId) attached.add(doc.storageId);
        }
        attachedByUser.set(blob.userId, attached);
      }
      if (attached.has(blob.storageId)) continue;
      await deleteBlobRow(ctx, blob);
      pruned += 1;
    }
    return { pruned };
  },
});

export function isValidExclusionInput(scope: unknown, key: unknown): scope is SyncExclusionScope {
  return isSyncExclusionScope(scope) && isValidExclusionKey(scope, key);
}
