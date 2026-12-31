/** Cloud Sync endpoints (`/api/v1/sync/*`, docs/features/cloud-sync.md). */
import { oc } from "@orpc/contract";
import { implement, ORPCError } from "@orpc/server";
import { z } from "zod";

import { getSession } from "../../auth";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import type { ActionCtx } from "../../_generated/server";
import { MAX_BLOB_BYTES, MAX_DOC_CONTENT_BYTES, MAX_PUSH_CHANGES } from "../../sync";
import { jsonError, jsonResponse } from "../http";
import {
  isSyncKind,
  isValidExclusionKey,
  isValidSyncDocId,
  isValidSyncPath,
} from "../syncValidation";
import { authMiddleware, type ApiContext } from "./context";

const syncKindSchema = z.enum(["profile", "checklist", "note", "script", "meeting", "session"]);
const syncScopeSchema = z.enum(["profile", "script", "meeting"]);

const syncDocumentSchema = z.object({
  docId: z.string(),
  kind: syncKindSchema,
  path: z.string(),
  content: z.string(),
  contentHash: z.string(),
  storageId: z.string().nullable(),
  serverSeq: z.number(),
  deletedAt: z.number().nullable(),
  updatedAt: z.number(),
  updatedByDeviceId: z.string(),
});

const syncExclusionSchema = z.object({
  scope: syncScopeSchema,
  key: z.string(),
  excludedAt: z.number(),
});

const pushChangeSchema = z.object({
  docId: z.string(),
  kind: syncKindSchema,
  path: z.string(),
  content: z.string().max(MAX_DOC_CONTENT_BYTES),
  contentHash: z.string(),
  baseHash: z.string().nullable(),
  deleted: z.boolean(),
  storageId: z.string().nullable().optional(),
});

const pushResultSchema = z.object({
  docId: z.string(),
  status: z.enum(["ok", "conflict", "excluded", "invalid"]),
  document: syncDocumentSchema.nullable(),
});

type SyncDocumentDto = z.infer<typeof syncDocumentSchema>;
type SyncExclusionDto = z.infer<typeof syncExclusionSchema>;
type SyncPushResultDto = z.infer<typeof pushResultSchema>;

export const syncContract = {
  pull: oc
    .route({ method: "POST", path: "/sync/pull" })
    .input(z.object({ sinceSeq: z.number().int().min(0).optional() }))
    .output(
      z.object({
        documents: z.array(syncDocumentSchema),
        exclusions: z.array(syncExclusionSchema),
        cursor: z.number(),
      }),
    ),

  push: oc
    .route({ method: "POST", path: "/sync/push" })
    .input(
      z.object({
        deviceId: z.string().min(1).max(128),
        changes: z.array(pushChangeSchema).max(MAX_PUSH_CHANGES),
      }),
    )
    .output(z.object({ results: z.array(pushResultSchema), cursor: z.number() })),

  exclude: oc
    .route({ method: "POST", path: "/sync/exclude" })
    .input(z.object({ scope: syncScopeSchema, key: z.string().min(1).max(512) }))
    .output(z.object({ purged: z.number() })),

  deleteRemote: oc
    .route({ method: "POST", path: "/sync/delete-remote" })
    .input(z.object({}).optional())
    .output(z.object({ purged: z.number() })),
};

const impl = implement(syncContract).$context<ApiContext>();

export const syncRouter = impl.router({
  pull: impl.pull.use(authMiddleware).handler(
    async ({
      input,
      context,
    }): Promise<{
      documents: SyncDocumentDto[];
      exclusions: SyncExclusionDto[];
      cursor: number;
    }> =>
      context.ctx.runQuery(internal.sync.pull, {
        userId: context.userId,
        sinceSeq: input?.sinceSeq ?? 0,
      }),
  ),

  push: impl.push
    .use(authMiddleware)
    .handler(
      async ({ input, context }): Promise<{ results: SyncPushResultDto[]; cursor: number }> => {
        for (const change of input.changes) {
          if (
            !isSyncKind(change.kind) ||
            !isValidSyncDocId(change.docId) ||
            !isValidSyncPath(change.kind, change.path)
          ) {
            throw new ORPCError("BAD_REQUEST", { message: "Invalid sync document path or id." });
          }
        }
        return context.ctx.runMutation(internal.sync.push, {
          userId: context.userId,
          deviceId: input.deviceId,
          changes: input.changes.map(({ storageId, ...rest }) => ({
            ...rest,
            ...(storageId != null ? { storageId: storageId as Id<"_storage"> } : {}),
          })),
          now: Date.now(),
        });
      },
    ),

  exclude: impl.exclude
    .use(authMiddleware)
    .handler(async ({ input, context }): Promise<{ purged: number }> => {
      if (!isValidExclusionKey(input.scope, input.key)) {
        throw new ORPCError("BAD_REQUEST", { message: "Invalid exclusion key." });
      }
      return context.ctx.runMutation(internal.sync.exclude, {
        userId: context.userId,
        scope: input.scope,
        key: input.key,
        now: Date.now(),
      });
    }),

  deleteRemote: impl.deleteRemote
    .use(authMiddleware)
    .handler(async ({ context }): Promise<{ purged: number }> =>
      context.ctx.runMutation(internal.sync.deleteRemote, { userId: context.userId }),
    ),
});

/**
 * Binary endpoints for session `events.jsonl` blobs (`/api/v1/sync/blob/*`).
 * Each request is authenticated with the same session/bearer check as the
 * JSON routes; uploads are capped at `MAX_BLOB_BYTES` and ownership is
 * recorded server-side so another account can never attach or download one.
 */
export async function handleSyncBlobRequest(
  ctx: ActionCtx,
  request: Request,
  headers: Headers,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/v1/sync/blob/")) return null;

  const session = await getSession(ctx, headers);
  if (!session?.user) return jsonError(401, "UNAUTHORIZED", "Sign in to sync.");
  const userId = session.user.id;

  if (url.pathname === "/api/v1/sync/blob/upload") {
    if (request.method.toUpperCase() !== "POST") {
      return jsonError(405, "METHOD_NOT_ALLOWED", "Use POST to upload a blob.");
    }
    const docId = url.searchParams.get("docId") ?? "";
    if (!isValidSyncDocId(docId)) {
      return jsonError(400, "BAD_REQUEST", "Invalid sync document id.");
    }
    const rawProfileSlug = url.searchParams.get("profileSlug");
    const profileSlug = rawProfileSlug === null ? undefined : rawProfileSlug;
    if (profileSlug !== undefined && !isValidExclusionKey("profile", profileSlug)) {
      return jsonError(400, "BAD_REQUEST", "Invalid profile slug.");
    }
    const declaredLength = request.headers.get("content-length");
    if (declaredLength !== null && Number(declaredLength) > MAX_BLOB_BYTES) {
      return jsonError(413, "PAYLOAD_TOO_LARGE", "The sync blob is too large.");
    }
    let buffer: ArrayBuffer;
    try {
      buffer = await request.arrayBuffer();
    } catch {
      return jsonError(400, "BAD_REQUEST", "Could not read the upload body.");
    }
    const size = buffer.byteLength;
    if (size > MAX_BLOB_BYTES) {
      return jsonError(413, "PAYLOAD_TOO_LARGE", "The sync blob is too large.");
    }
    const storageId = await ctx.storage.store(
      new Blob([buffer], { type: "application/octet-stream" }),
    );
    try {
      await ctx.runMutation(internal.sync.registerBlob, {
        userId,
        docId,
        ...(profileSlug !== undefined ? { profileSlug } : {}),
        storageId,
        size,
        now: Date.now(),
      });
    } catch (error) {
      try {
        await ctx.storage.delete(storageId);
      } catch {
        // Already gone.
      }
      if (error instanceof Error && /size cap/i.test(error.message)) {
        return jsonError(413, "PAYLOAD_TOO_LARGE", "The sync blob is too large.");
      }
      return jsonError(400, "BAD_REQUEST", "Could not store the blob.");
    }
    return jsonResponse({ storageId, size });
  }

  if (url.pathname === "/api/v1/sync/blob/download") {
    if (request.method.toUpperCase() !== "GET") {
      return jsonError(405, "METHOD_NOT_ALLOWED", "Use GET to download a blob.");
    }
    const rawStorageId = url.searchParams.get("storageId") ?? "";
    if (rawStorageId.length === 0 || rawStorageId.length > 128) {
      return jsonError(404, "NOT_FOUND", "Not found.");
    }
    const storageId = rawStorageId as Id<"_storage">;
    let owner: { docId: string; size: number } | null;
    try {
      owner = await ctx.runQuery(internal.sync.blobOwner, { userId, storageId });
    } catch {
      return jsonError(404, "NOT_FOUND", "Not found.");
    }
    if (!owner) return jsonError(404, "NOT_FOUND", "Not found.");
    let blob: Blob | null;
    try {
      blob = await ctx.storage.get(storageId);
    } catch {
      blob = null;
    }
    if (!blob) return jsonError(404, "NOT_FOUND", "Not found.");
    return new Response(await blob.arrayBuffer(), {
      status: 200,
      headers: {
        "content-type": "application/octet-stream",
        "cache-control": "private, no-store",
      },
    });
  }

  return jsonError(404, "NOT_FOUND", "Not found.");
}
