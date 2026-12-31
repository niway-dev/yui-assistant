import { describe, expect, it } from "vitest";

import {
  browser,
  deleteAuthUser,
  deployment,
  EMAIL_ENV,
  PROXY_SECRET,
  seedUser,
  setupTestDeployment,
  signInWithMagicLink,
  SITE,
  type Deployment,
} from "../../tests/helpers";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { MAX_BLOB_BYTES } from "../sync";

setupTestDeployment({ ...EMAIL_ENV, CORS_ORIGIN: SITE });

interface PushResult {
  docId: string;
  status: "ok" | "conflict" | "excluded" | "invalid";
  document: { storageId: string | null; contentHash: string } | null;
}

async function signedIn(t: Deployment, email: string) {
  const { client, signedToken } = await signInWithMagicLink(t, email);
  const authorization = `Bearer ${signedToken}`;
  const response = await client.request("/api/v1/account", { headers: { authorization } });
  expect(response.status).toBe(200);
  const account = (await response.json()) as { user: { id: string } };
  return { client, authorization, userId: account.user.id };
}

const EVENTS = new TextEncoder().encode(
  '{"t":1,"kind":"speech","speaker":"them","text":"hello"}\n',
);

function rawHeaders(authorization: string, contentType?: string): Record<string, string> {
  return {
    authorization,
    origin: SITE,
    "x-yui-proxy-secret": PROXY_SECRET,
    ...(contentType ? { "content-type": contentType } : {}),
  };
}

async function uploadBlob(
  t: Deployment,
  authorization: string,
  docId: string,
  bytes: Uint8Array = EVENTS,
  profileSlug?: string,
): Promise<Response> {
  const query = new URLSearchParams({ docId });
  if (profileSlug !== undefined) query.set("profileSlug", profileSlug);
  return t.fetch(`/api/v1/sync/blob/upload?${query.toString()}`, {
    method: "POST",
    headers: rawHeaders(authorization, "application/octet-stream"),
    body: bytes.slice().buffer as ArrayBuffer,
  });
}

async function downloadBlob(
  t: Deployment,
  authorization: string,
  storageId: string,
): Promise<Response> {
  return t.fetch(`/api/v1/sync/blob/download?storageId=${encodeURIComponent(storageId)}`, {
    method: "GET",
    headers: rawHeaders(authorization),
  });
}

async function uploadStorageId(
  t: Deployment,
  authorization: string,
  docId: string,
  bytes: Uint8Array = EVENTS,
  profileSlug?: string,
): Promise<string> {
  const response = await uploadBlob(t, authorization, docId, bytes, profileSlug);
  expect(response.status).toBe(200);
  const json = (await response.json()) as { storageId: string };
  return json.storageId;
}

function sessionChange(
  storageId: string | null,
  overrides: Partial<{
    docId: string;
    path: string;
    content: string;
    contentHash: string;
    baseHash: string | null;
    deleted: boolean;
    kind: string;
  }> = {},
) {
  return {
    docId: "session:s1",
    kind: "session",
    path: "sessions/interview/s1/session.json",
    content: '{"version":1,"sessionId":"s1"}',
    contentHash: "hash-1",
    baseHash: null,
    deleted: false,
    storageId,
    ...overrides,
  };
}

async function push(
  client: ReturnType<typeof browser>,
  authorization: string,
  changes: object[],
): Promise<{ status: number; results: PushResult[] }> {
  const response = await client.request("/api/v1/sync/push", {
    method: "POST",
    headers: { authorization },
    body: { deviceId: "mac-1", changes },
  });
  const json = (await response.json()) as { results?: PushResult[] };
  return { status: response.status, results: json.results ?? [] };
}

async function blobExists(t: Deployment, storageId: string): Promise<boolean> {
  return t.run(async (ctx) => (await ctx.storage.get(storageId as Id<"_storage">)) !== null);
}

describe("Cloud Sync sessions and blobs (Slice 2)", () => {
  it("requires auth, enforces ownership and caps upload size", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    const grace = await signedIn(t, "grace@example.com");

    const anonymousUpload = await t.fetch("/api/v1/sync/blob/upload?docId=session:s1", {
      method: "POST",
      headers: {
        origin: SITE,
        "content-type": "application/octet-stream",
        "x-yui-proxy-secret": PROXY_SECRET,
      },
      body: EVENTS,
    });
    expect(anonymousUpload.status).toBe(401);
    const anonymousDownload = await t.fetch("/api/v1/sync/blob/download?storageId=x", {
      method: "GET",
      headers: { origin: SITE, "x-yui-proxy-secret": PROXY_SECRET },
    });
    expect(anonymousDownload.status).toBe(401);

    const storageId = await uploadStorageId(t, ada.authorization, "session:s1");
    const download = await downloadBlob(t, ada.authorization, storageId);
    expect(download.status).toBe(200);
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(EVENTS);

    // Another account can neither download nor attach the blob.
    expect((await downloadBlob(t, grace.authorization, storageId)).status).toBe(404);
    const graceStorageId = await uploadStorageId(t, grace.authorization, "session:s1");
    const stolen = await push(ada.client, ada.authorization, [sessionChange(graceStorageId)]);
    expect(stolen.status).toBe(200);
    expect(stolen.results[0]?.status).toBe("invalid");

    // Invalid docId and oversized body are refused.
    const badDoc = await uploadBlob(t, ada.authorization, "../escape");
    expect(badDoc.status).toBe(400);
    const huge = new Uint8Array(MAX_BLOB_BYTES + 1);
    const tooLarge = await uploadBlob(t, ada.authorization, "session:s1", huge);
    expect(tooLarge.status).toBe(413);
  });

  it("attaches blobs to session documents, replaces old blobs and cleans orphans on conflict", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    const firstStorage = await uploadStorageId(t, ada.authorization, "session:s1");
    const created = await push(ada.client, ada.authorization, [sessionChange(firstStorage)]);
    expect(created.results[0]).toEqual(
      expect.objectContaining({
        status: "ok",
        document: expect.objectContaining({ storageId: firstStorage }),
      }),
    );
    const pulled = await ada.client.request("/api/v1/sync/pull", {
      method: "POST",
      headers: { authorization: ada.authorization },
      body: { sinceSeq: 0 },
    });
    const pulledJson = (await pulled.json()) as {
      documents: Array<{ docId: string; storageId: string | null }>;
    };
    expect(pulledJson.documents[0]).toMatchObject({
      docId: "session:s1",
      storageId: firstStorage,
    });

    const secondStorage = await uploadStorageId(t, ada.authorization, "session:s1");
    const updated = await push(ada.client, ada.authorization, [
      sessionChange(secondStorage, {
        content: '{"version":1,"sessionId":"s1","v":2}',
        contentHash: "hash-2",
        baseHash: "hash-1",
      }),
    ]);
    expect(updated.results[0]?.status).toBe("ok");
    expect(await blobExists(t, firstStorage)).toBe(false);
    expect(await blobExists(t, secondStorage)).toBe(true);

    // A stale push rejects with conflict and discards its uploaded orphan blob.
    const orphan = await uploadStorageId(t, ada.authorization, "session:s1");
    const conflicted = await push(ada.client, ada.authorization, [
      sessionChange(orphan, {
        content: '{"version":1,"sessionId":"s1","v":3}',
        contentHash: "hash-3",
        baseHash: "hash-1",
      }),
    ]);
    expect(conflicted.results[0]?.status).toBe("conflict");
    expect(await blobExists(t, orphan)).toBe(false);
    const blobRows = await t.run((ctx) => ctx.db.query("syncBlobs").collect());
    expect(blobRows.map((row) => row.storageId)).toEqual([secondStorage]);
  });

  it("cascades session blobs on delete tombstone, confidential exclude, deleteRemote and user deletion", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    const graceSeed = await seedUser(t, "grace@example.com", "Grace Hopper");

    // Delete tombstone removes the live blob.
    const tombstoneBlob = await uploadStorageId(t, ada.authorization, "session:s1");
    await push(ada.client, ada.authorization, [sessionChange(tombstoneBlob)]);
    const deleted = await push(ada.client, ada.authorization, [
      sessionChange(null, {
        content: "",
        contentHash: "",
        baseHash: "hash-1",
        deleted: true,
      }),
    ]);
    expect(deleted.results[0]?.status).toBe("ok");
    expect(await blobExists(t, tombstoneBlob)).toBe(false);

    // Confidential profile exclude purges the session row and its blob.
    const excludedBlob = await uploadStorageId(t, ada.authorization, "session:s2");
    await push(ada.client, ada.authorization, [
      sessionChange(excludedBlob, {
        docId: "session:s2",
        path: "sessions/interview/s2/session.json",
        content: '{"version":1,"sessionId":"s2"}',
        contentHash: "hash-s2",
        baseHash: null,
      }),
    ]);
    const excluded = await ada.client.request("/api/v1/sync/exclude", {
      method: "POST",
      headers: { authorization: ada.authorization },
      body: { scope: "profile", key: "interview" },
    });
    expect(excluded.status).toBe(200);
    expect(await blobExists(t, excludedBlob)).toBe(false);
    const remainingDocs = await t.run((ctx) => ctx.db.query("syncDocuments").collect());
    expect(remainingDocs).toEqual([]);
    const remainingBlobs = await t.run((ctx) => ctx.db.query("syncBlobs").collect());
    expect(remainingBlobs).toEqual([]);

    // deleteRemote also empties any blob left under another scope.
    const remoteBlob = await uploadStorageId(t, ada.authorization, "session:s3");
    await push(ada.client, ada.authorization, [
      sessionChange(remoteBlob, {
        docId: "session:s3",
        path: "sessions/other/s3/session.json",
        content: '{"version":1,"sessionId":"s3"}',
        contentHash: "hash-s3",
        baseHash: null,
      }),
    ]);
    const remoteDeleted = await ada.client.request("/api/v1/sync/delete-remote", {
      method: "POST",
      headers: { authorization: ada.authorization },
      body: {},
    });
    expect(remoteDeleted.status).toBe(200);
    expect(await blobExists(t, remoteBlob)).toBe(false);

    // Deleting the user cascades the session document and blob.
    const userBlob = await uploadStorageId(t, ada.authorization, "session:s4");
    await push(ada.client, ada.authorization, [
      sessionChange(userBlob, {
        docId: "session:s4",
        path: "sessions/other/s4/session.json",
        content: '{"version":1,"sessionId":"s4"}',
        contentHash: "hash-s4",
        baseHash: null,
      }),
    ]);
    await deleteAuthUser(t, ada.userId);
    expect(await blobExists(t, userBlob)).toBe(false);
    const afterDelete = await t.run(async (ctx) => ({
      docs: await ctx.db.query("syncDocuments").collect(),
      blobs: await ctx.db.query("syncBlobs").collect(),
    }));
    expect(afterDelete.docs).toEqual([]);
    expect(afterDelete.blobs).toEqual([]);

    const grace = await signedIn(t, "grace@example.com");
    const graceBlob = await uploadStorageId(t, grace.authorization, "session:g1");
    expect(await blobExists(t, graceBlob)).toBe(true);
    expect(graceSeed._id).toBeDefined();
  });

  it("validates meeting and session paths", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    const meeting = await push(ada.client, ada.authorization, [
      {
        docId: "meeting:kickoff",
        kind: "meeting",
        path: "meetings/kickoff/meeting.md",
        content: "---\nname: Kickoff\n---\n",
        contentHash: "m1",
        baseHash: null,
        deleted: false,
      },
    ]);
    expect(meeting.status).toBe(200);
    expect(meeting.results[0]?.status).toBe("ok");

    for (const bad of [
      sessionChange(null, { path: "sessions/interview/../session.json" }),
      sessionChange(null, { path: "sessions/../s1/session.json" }),
      sessionChange(null, { path: "sessions/interview/s1/events.jsonl" }),
      {
        docId: "meeting:kickoff",
        kind: "meeting",
        path: "meetings/../meeting.md",
        content: "x",
        contentHash: "h",
        baseHash: null,
        deleted: false,
      },
    ]) {
      const response = await push(ada.client, ada.authorization, [bad]);
      expect(response.status).toBe(400);
    }
  });

  it("deletes unattached blobs for an excluded profile while keeping other profiles", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");

    const orphanSession = await uploadStorageId(
      t,
      ada.authorization,
      "session:orphan",
      EVENTS,
      "interview",
    );
    const orphanNote = await uploadStorageId(t, ada.authorization, "note:interview:cv.md");
    const attached = await uploadStorageId(t, ada.authorization, "session:s1");
    await push(ada.client, ada.authorization, [
      sessionChange(attached, {
        docId: "session:s1",
        path: "sessions/interview/s1/session.json",
        content: '{"version":1,"sessionId":"s1"}',
        contentHash: "hash-s1",
        baseHash: null,
      }),
    ]);
    const secondOrphan = await uploadStorageId(t, ada.authorization, "session:s1");
    const otherStorage = await uploadStorageId(t, ada.authorization, "session:other");
    await push(ada.client, ada.authorization, [
      sessionChange(otherStorage, {
        docId: "session:other",
        path: "sessions/other/other/session.json",
        content: '{"version":1,"sessionId":"other"}',
        contentHash: "hash-other",
        baseHash: null,
      }),
    ]);

    const excluded = await ada.client.request("/api/v1/sync/exclude", {
      method: "POST",
      headers: { authorization: ada.authorization },
      body: { scope: "profile", key: "interview" },
    });
    expect(excluded.status).toBe(200);
    expect(await blobExists(t, orphanSession)).toBe(false);
    expect(await blobExists(t, orphanNote)).toBe(false);
    expect(await blobExists(t, attached)).toBe(false);
    expect(await blobExists(t, secondOrphan)).toBe(false);
    expect(await blobExists(t, otherStorage)).toBe(true);
    const remainingBlobs = await t.run((ctx) => ctx.db.query("syncBlobs").collect());
    expect(remainingBlobs.map((row) => row.storageId)).toEqual([otherStorage]);
  });

  it("prunes unattached blobs older than an hour and keeps attached or recent blobs", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");

    const oldOrphan = await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["old"]));
      await ctx.db.insert("syncBlobs", {
        userId: ada.userId,
        docId: "session:old",
        storageId,
        size: 3,
        createdAt: Date.now() - 2 * 60 * 60 * 1000,
      });
      return storageId;
    });
    const freshOrphan = await uploadStorageId(t, ada.authorization, "session:fresh");

    const attached = await uploadStorageId(t, ada.authorization, "session:attached");
    await push(ada.client, ada.authorization, [
      sessionChange(attached, {
        docId: "session:attached",
        path: "sessions/interview/attached/session.json",
        content: '{"version":1,"sessionId":"attached"}',
        contentHash: "hash-attached",
        baseHash: null,
      }),
    ]);
    await t.run(async (ctx) => {
      const rows = await ctx.db.query("syncBlobs").collect();
      for (const row of rows) {
        if (row.storageId === attached) {
          await ctx.db.patch(row._id, { createdAt: Date.now() - 2 * 60 * 60 * 1000 });
        }
      }
    });

    const result = await t.mutation(internal.sync.pruneOrphanedBlobs, {});
    expect(result.pruned).toBe(1);
    expect(await blobExists(t, oldOrphan)).toBe(false);
    expect(await blobExists(t, freshOrphan)).toBe(true);
    expect(await blobExists(t, attached)).toBe(true);
    const rows = await t.run((ctx) => ctx.db.query("syncBlobs").collect());
    expect(rows.map((row) => row.storageId).sort()).toEqual([freshOrphan, attached].sort());
  });
});
