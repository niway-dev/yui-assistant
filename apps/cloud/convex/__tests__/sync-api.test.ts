import { describe, expect, it } from "vitest";

import {
  browser,
  deleteAuthUser,
  deployment,
  EMAIL_ENV,
  seedUser,
  setupTestDeployment,
  signInWithMagicLink,
  SITE,
  type Browser,
  type Deployment,
} from "../../tests/helpers";

setupTestDeployment({ ...EMAIL_ENV, CORS_ORIGIN: SITE });

interface SyncDoc {
  docId: string;
  kind: "profile" | "checklist" | "note" | "script";
  path: string;
  content: string;
  contentHash: string;
  serverSeq: number;
  deletedAt: number | null;
  updatedAt: number;
  updatedByDeviceId: string;
}

interface PushResult {
  docId: string;
  status: "ok" | "conflict" | "excluded" | "invalid";
  document: SyncDoc | null;
}

async function signedIn(t: Deployment, email: string) {
  const { client, signedToken } = await signInWithMagicLink(t, email);
  const authorization = `Bearer ${signedToken}`;
  const response = await client.request("/api/v1/account", { headers: { authorization } });
  expect(response.status).toBe(200);
  const account = (await response.json()) as { user: { id: string } };
  return { client, authorization, userId: account.user.id };
}

function change(
  overrides: Partial<{
    docId: string;
    kind: "profile" | "checklist" | "note" | "script";
    path: string;
    content: string;
    contentHash: string;
    baseHash: string | null;
    deleted: boolean;
  }> = {},
) {
  return {
    docId: "profile:interview",
    kind: "profile" as const,
    path: "profiles/interview/profile.md",
    content: "---\nname: Interview\nconfidential: false\n---\n\nhello",
    contentHash: "hash-1",
    baseHash: null,
    deleted: false,
    ...overrides,
  };
}

async function post<T>(
  client: Browser,
  authorization: string,
  path: string,
  body: object,
): Promise<{ status: number; json: T }> {
  const response = await client.request(path, {
    method: "POST",
    headers: { authorization },
    body,
  });
  return { status: response.status, json: (await response.json()) as T };
}

describe("Cloud Sync API (docs/features/cloud-sync.md)", () => {
  it("requires a session for every sync route", async () => {
    const t = deployment();
    const anon = browser(t);
    const attempts: Array<{ path: string; body: object }> = [
      { path: "/api/v1/sync/pull", body: { sinceSeq: 0 } },
      { path: "/api/v1/sync/push", body: { deviceId: "d1", changes: [change()] } },
      { path: "/api/v1/sync/exclude", body: { scope: "profile", key: "interview" } },
      { path: "/api/v1/sync/delete-remote", body: {} },
    ];
    for (const attempt of attempts) {
      const response = await anon.request(attempt.path, {
        method: "POST",
        body: attempt.body,
      });
      expect(response.status, attempt.path).toBe(401);
    }
  });

  it("pushes, pulls by cursor, enforces baseHash and isolates accounts", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    const grace = await signedIn(t, "grace@example.com");

    const first = await post<{ results: PushResult[]; cursor: number }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/push",
      { deviceId: "mac-1", changes: [change()] },
    );
    expect(first.status).toBe(200);
    expect(first.json.results[0]).toMatchObject({ docId: "profile:interview", status: "ok" });
    expect(first.json.cursor).toBeGreaterThan(0);

    const pulled = await post<{ documents: SyncDoc[]; exclusions: unknown[]; cursor: number }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/pull",
      { sinceSeq: 0 },
    );
    expect(pulled.status).toBe(200);
    expect(pulled.json.documents).toHaveLength(1);
    expect(pulled.json.documents[0]).toMatchObject({
      docId: "profile:interview",
      contentHash: "hash-1",
      deletedAt: null,
    });
    const cursor = pulled.json.cursor;

    const nothingNew = await post<{ documents: SyncDoc[]; cursor: number }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/pull",
      { sinceSeq: cursor },
    );
    expect(nothingNew.json.documents).toEqual([]);

    const updated = await post<{ results: PushResult[] }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/push",
      {
        deviceId: "mac-2",
        changes: [change({ content: "v2", contentHash: "hash-2", baseHash: "hash-1" })],
      },
    );
    expect(updated.json.results[0]?.status).toBe("ok");

    const stale = await post<{ results: PushResult[] }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/push",
      {
        deviceId: "mac-3",
        changes: [change({ content: "mine", contentHash: "hash-3", baseHash: "hash-1" })],
      },
    );
    expect(stale.json.results[0]).toMatchObject({
      status: "conflict",
      document: { content: "v2", contentHash: "hash-2" },
    });

    const gracePull = await post<{ documents: SyncDoc[] }>(
      grace.client,
      grace.authorization,
      "/api/v1/sync/pull",
      { sinceSeq: 0 },
    );
    expect(gracePull.json.documents).toEqual([]);
  });

  it("handles a case-only script rename as one docId path update, not create+delete", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    const script = change({
      docId: "script-1",
      kind: "script",
      path: "scripts/Intro.md",
      content: "# Hi",
      contentHash: "s-hash",
      baseHash: null,
    });
    await post(ada.client, ada.authorization, "/api/v1/sync/push", {
      deviceId: "mac-1",
      changes: [script],
    });

    const renamed = await post<{ results: PushResult[] }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/push",
      {
        deviceId: "mac-1",
        changes: [{ ...script, path: "scripts/intro.md", baseHash: "s-hash" }],
      },
    );
    expect(renamed.json.results[0]).toMatchObject({
      status: "ok",
      document: { docId: "script-1", path: "scripts/intro.md", deletedAt: null },
    });

    const pulled = await post<{ documents: SyncDoc[] }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/pull",
      { sinceSeq: 0 },
    );
    expect(pulled.json.documents).toHaveLength(1);
    expect(pulled.json.documents[0]).toMatchObject({
      docId: "script-1",
      path: "scripts/intro.md",
    });
  });

  it("purges a confidential profile and rejects future pushes without a tombstone", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    await post(ada.client, ada.authorization, "/api/v1/sync/push", {
      deviceId: "mac-1",
      changes: [
        change(),
        change({
          docId: "note:interview:cv.md",
          kind: "note",
          path: "profiles/interview/context/cv.md",
          content: "my CV",
          contentHash: "n1",
        }),
        change({
          docId: "profile:other",
          kind: "profile",
          path: "profiles/other/profile.md",
          content: "other",
          contentHash: "o1",
        }),
      ],
    });

    const excluded = await post<{ purged: number }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/exclude",
      { scope: "profile", key: "interview" },
    );
    expect(excluded.status).toBe(200);
    expect(excluded.json.purged).toBe(2);

    const pulled = await post<{
      documents: SyncDoc[];
      exclusions: { scope: string; key: string }[];
    }>(ada.client, ada.authorization, "/api/v1/sync/pull", { sinceSeq: 0 });
    expect(pulled.json.documents.map((doc) => doc.docId)).toEqual(["profile:other"]);
    expect(pulled.json.exclusions).toEqual([
      expect.objectContaining({ scope: "profile", key: "interview" }),
    ]);

    const rejected = await post<{ results: PushResult[] }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/push",
      { deviceId: "mac-2", changes: [change({ content: "again", contentHash: "h9" })] },
    );
    expect(rejected.json.results[0]?.status).toBe("excluded");

    const after = await post<{ documents: SyncDoc[] }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/pull",
      { sinceSeq: 0 },
    );
    expect(after.json.documents.map((doc) => doc.docId)).toEqual(["profile:other"]);
  });

  it("rejects traversal-shaped paths and ids as bad requests", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    const badPaths = [
      "profiles/../etc/profile.md",
      "profiles/interview/context/../../secret.md",
      "profiles/interview/profile.txt",
      "scripts/../escape.md",
      "/profiles/interview/profile.md",
    ];
    for (const path of badPaths) {
      const response = await browser(t).request("/api/v1/sync/push", {
        method: "POST",
        headers: { authorization: ada.authorization },
        body: { deviceId: "mac-1", changes: [change({ path })] },
      });
      expect(response.status, path).toBe(400);
    }
  });

  it("rejects a document over the 512 KiB content cap", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    const response = await browser(t).request("/api/v1/sync/push", {
      method: "POST",
      headers: { authorization: ada.authorization },
      body: {
        deviceId: "mac-1",
        changes: [change({ content: "x".repeat(512 * 1024 + 1) })],
      },
    });
    expect(response.status).toBe(400);
  });

  it("deletes remote data separately and cascades sync tables on user deletion", async () => {
    const t = deployment();
    const ada = await signedIn(t, "ada@example.com");
    const graceSeed = await seedUser(t, "grace@example.com", "Grace Hopper");

    const grace = await signedIn(t, "grace@example.com");
    await post(ada.client, ada.authorization, "/api/v1/sync/push", {
      deviceId: "mac-1",
      changes: [change()],
    });
    await post(grace.client, grace.authorization, "/api/v1/sync/push", {
      deviceId: "mac-g",
      changes: [change({ docId: "profile:grace", path: "profiles/grace/profile.md" })],
    });

    const deleted = await post<{ purged: number }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/delete-remote",
      {},
    );
    expect(deleted.json.purged).toBe(1);
    const empty = await post<{ documents: SyncDoc[]; exclusions: unknown[] }>(
      ada.client,
      ada.authorization,
      "/api/v1/sync/pull",
      { sinceSeq: 0 },
    );
    expect(empty.json.documents).toEqual([]);
    expect(empty.json.exclusions).toEqual([]);

    await post(ada.client, ada.authorization, "/api/v1/sync/push", {
      deviceId: "mac-1",
      changes: [change()],
    });
    await post(ada.client, ada.authorization, "/api/v1/sync/exclude", {
      scope: "profile",
      key: "interview",
    });

    await deleteAuthUser(t, ada.userId);
    const remaining = await t.run(async (ctx) => ({
      docs: await ctx.db.query("syncDocuments").collect(),
      exclusions: await ctx.db.query("syncExclusions").collect(),
      meta: await ctx.db.query("syncMeta").collect(),
    }));
    expect(remaining.docs.map((doc) => doc.userId)).not.toContain(ada.userId);
    expect(remaining.exclusions.map((row) => row.userId)).not.toContain(ada.userId);
    expect(remaining.meta.map((row) => row.userId)).not.toContain(ada.userId);
    expect(remaining.docs.every((doc) => doc.userId === graceSeed._id)).toBe(true);
  });
});
