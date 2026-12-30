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
);

export const syncScopeValidator = v.union(v.literal("profile"), v.literal("script"));

export const syncDocumentRecord = v.object({
  docId: v.string(),
  kind: syncKindValidator,
  path: v.string(),
  content: v.string(),
  contentHash: v.string(),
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
      if (
        !isSyncKind(change.kind) ||
        !isValidSyncDocId(change.docId) ||
        !isValidSyncPath(change.kind, change.path) ||
        utf8ByteLength(change.content) > MAX_DOC_CONTENT_BYTES
      ) {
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
          results.push({
            docId: change.docId,
            status: "conflict",
            document: toDocumentRecord(live),
          });
          continue;
        }
        seq += 1;
        if (change.deleted) {
          const patch = {
            deletedAt: now,
            content: "",
            contentHash: "",
            serverSeq: seq,
            updatedAt: now,
            updatedByDeviceId: deviceId,
          };
          await ctx.db.patch(live._id, patch);
          results.push({
            docId: change.docId,
            status: "ok",
            document: toDocumentRecord({ ...live, ...patch }),
          });
        } else {
          const patch = {
            kind: change.kind,
            path: change.path,
            content: change.content,
            contentHash: change.contentHash,
            serverSeq: seq,
            updatedAt: now,
            updatedByDeviceId: deviceId,
          };
          await ctx.db.patch(live._id, patch);
          results.push({
            docId: change.docId,
            status: "ok",
            document: toDocumentRecord({ ...live, ...patch }),
          });
        }
        continue;
      }

      if (change.baseHash !== null) {
        results.push({
          docId: change.docId,
          status: "conflict",
          document: existing ? toDocumentRecord(existing) : null,
        });
        continue;
      }

      if (change.deleted) {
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
        serverSeq: seq,
        deletedAt: null,
        updatedAt: now,
        updatedByDeviceId: deviceId,
      };
      if (existing) {
        await ctx.db.patch(existing._id, row);
        results.push({
          docId: change.docId,
          status: "ok",
          document: toDocumentRecord({ ...existing, ...row }),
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
    for (const doc of documents) {
      if (!isSyncKind(doc.kind)) continue;
      const docScope = syncScopeKeyOf({
        docId: doc.docId,
        kind: doc.kind as SyncKind,
        path: doc.path,
      });
      if (docScope.scope !== scope || docScope.key !== key) continue;
      // Hard delete: no tombstone may propagate a deletion to another Mac.
      await ctx.db.delete(doc._id);
      purged += 1;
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

/** The separate "delete remote data" control: empties every synced document for the user. */
export const deleteRemote = internalMutation({
  args: { userId: v.string() },
  returns: v.object({ purged: v.number() }),
  handler: async (ctx, { userId }) => {
    const documents = await ctx.db
      .query("syncDocuments")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const doc of documents) await ctx.db.delete(doc._id);
    const exclusions = await ctx.db
      .query("syncExclusions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const exclusion of exclusions) await ctx.db.delete(exclusion._id);
    return { purged: documents.length };
  },
});

export function isValidExclusionInput(scope: unknown, key: unknown): scope is SyncExclusionScope {
  return isSyncExclusionScope(scope) && isValidExclusionKey(scope, key);
}
