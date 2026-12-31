import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bootstrapDefaultProfiles,
  DEFAULT_PROFILE_SEEDS,
} from "@invisible-assistant/overlay-core/bootstrap";
import {
  createProfile,
  readHistory,
  readProfileDocument,
  writeHistory,
  writeNote,
  writeProfileDocument,
} from "@invisible-assistant/overlay-core/profile";
import { createScript, listScripts, updateScript } from "@invisible-assistant/overlay-core/scripts";
import {
  hashSyncContent,
  type SyncExclusionState,
  type SyncKind,
  type SyncRemoteDocument,
} from "@invisible-assistant/overlay-core/sync-protocol";
import { createScriptsSyncAdapter } from "./scripts-sync-adapter";
import {
  MAX_DOC_CONTENT_BYTES,
  SyncEngine,
  type SyncTransport,
  type SyncTransportReply,
} from "./sync-engine";
import { SyncStateStore } from "./sync-state-store";

const ORIGIN = "https://askyui.test";

/**
 * In-memory mirror of `apps/cloud/convex/sync.ts` for the desktop engine
 * tests: cursor pulls, baseHash optimistic concurrency, tombstones and
 * exclusion purges without a real deployment.
 */
class FakeSyncServer implements SyncTransport {
  bindingValue: { userId: string; deploymentOrigin: string } | null = {
    userId: "user-1",
    deploymentOrigin: ORIGIN,
  };
  docs = new Map<string, SyncRemoteDocument>();
  exclusions: SyncExclusionState[] = [];
  blobs = new Map<string, { docId: string; bytes: Uint8Array }>();
  seq = 0;
  blobSeq = 0;
  calls: Array<{ path: string; body: unknown }> = [];
  private now = 1_700_000_000_000;

  binding() {
    return this.bindingValue;
  }

  async uploadBlob(docId: string, bytes: Uint8Array) {
    const storageId = `blob-${++this.blobSeq}`;
    this.blobs.set(storageId, { docId, bytes });
    return { kind: "ok" as const, storageId };
  }

  async downloadBlob(storageId: string) {
    const blob = this.blobs.get(storageId);
    return blob ? { kind: "ok" as const, bytes: blob.bytes } : { kind: "missing" as const };
  }

  async post(path: string, body: unknown): Promise<SyncTransportReply> {
    this.calls.push({ path, body });
    if (path === "/api/v1/sync/pull") {
      const sinceSeq = (body as { sinceSeq?: number }).sinceSeq ?? 0;
      return {
        kind: "ok",
        json: {
          documents: [...this.docs.values()]
            .filter((doc) => doc.serverSeq > sinceSeq)
            .map((doc) => ({ ...doc })),
          exclusions: this.exclusions.map((entry) => ({ ...entry })),
          cursor: this.seq,
        },
      };
    }
    if (path === "/api/v1/sync/push") {
      const { deviceId, changes } = body as {
        deviceId: string;
        changes: Array<{
          docId: string;
          kind: SyncKind;
          path: string;
          content: string;
          contentHash: string;
          baseHash: string | null;
          deleted: boolean;
        }>;
      };
      const results = changes.map((change) => {
        const scope = scopeOf(change);
        if (
          this.exclusions.some((entry) => entry.scope === scope.scope && entry.key === scope.key)
        ) {
          return { docId: change.docId, status: "excluded", document: null };
        }
        const existing = this.docs.get(change.docId);
        const live = existing && existing.deletedAt === null ? existing : null;
        if (live) {
          if (change.baseHash !== live.contentHash) {
            return { docId: change.docId, status: "conflict", document: { ...live } };
          }
          this.seq += 1;
          if (change.deleted) {
            const tombstone: SyncRemoteDocument = {
              ...live,
              content: "",
              contentHash: "",
              deletedAt: this.now,
              serverSeq: this.seq,
              updatedAt: this.now,
              updatedByDeviceId: deviceId,
            };
            this.docs.set(change.docId, tombstone);
            return { docId: change.docId, status: "ok", document: { ...tombstone } };
          }
          const updated: SyncRemoteDocument = {
            ...live,
            kind: change.kind,
            path: change.path,
            content: change.content,
            contentHash: change.contentHash,
            serverSeq: this.seq,
            updatedAt: this.now,
            updatedByDeviceId: deviceId,
          };
          this.docs.set(change.docId, updated);
          return { docId: change.docId, status: "ok", document: { ...updated } };
        }
        if (change.baseHash !== null) {
          return {
            docId: change.docId,
            status: "conflict",
            document: existing ? { ...existing } : null,
          };
        }
        if (change.deleted) {
          return {
            docId: change.docId,
            status: "ok",
            document: existing ? { ...existing } : null,
          };
        }
        this.seq += 1;
        const created: SyncRemoteDocument = {
          docId: change.docId,
          kind: change.kind,
          path: change.path,
          content: change.content,
          contentHash: change.contentHash,
          serverSeq: this.seq,
          deletedAt: null,
          updatedAt: this.now,
          updatedByDeviceId: deviceId,
        };
        this.docs.set(change.docId, created);
        return { docId: change.docId, status: "ok", document: { ...created } };
      });
      return { kind: "ok", json: { results, cursor: this.seq } };
    }
    if (path === "/api/v1/sync/exclude") {
      const { scope, key } = body as { scope: "profile" | "script"; key: string };
      let purged = 0;
      for (const [docId, doc] of this.docs) {
        const docScope = scopeOf(doc);
        if (docScope.scope === scope && docScope.key === key) {
          this.docs.delete(docId);
          purged += 1;
        }
      }
      if (!this.exclusions.some((entry) => entry.scope === scope && entry.key === key)) {
        this.exclusions.push({ scope, key, excludedAt: this.now });
      }
      return { kind: "ok", json: { purged } };
    }
    if (path === "/api/v1/sync/delete-remote") {
      const purged = this.docs.size;
      this.docs.clear();
      this.exclusions = [];
      return { kind: "ok", json: { purged } };
    }
    return { kind: "unavailable" };
  }

  seed(
    doc: Omit<SyncRemoteDocument, "serverSeq" | "deletedAt" | "updatedAt" | "updatedByDeviceId">,
  ) {
    this.seq += 1;
    const stored: SyncRemoteDocument = {
      ...doc,
      serverSeq: this.seq,
      deletedAt: null,
      updatedAt: this.now,
      updatedByDeviceId: "other-mac",
    };
    this.docs.set(doc.docId, stored);
    return stored;
  }

  remoteWrite(docId: string, content: string, path?: string) {
    const existing = this.docs.get(docId);
    if (!existing) throw new Error(`no remote doc ${docId}`);
    this.seq += 1;
    const updated: SyncRemoteDocument = {
      ...existing,
      content,
      contentHash: hashSyncContent(content),
      path: path ?? existing.path,
      serverSeq: this.seq,
      deletedAt: null,
      updatedAt: this.now,
      updatedByDeviceId: "other-mac",
    };
    this.docs.set(docId, updated);
    return updated;
  }

  remoteDelete(docId: string) {
    const existing = this.docs.get(docId);
    if (!existing) throw new Error(`no remote doc ${docId}`);
    this.seq += 1;
    const tombstone: SyncRemoteDocument = {
      ...existing,
      content: "",
      contentHash: "",
      deletedAt: this.now,
      serverSeq: this.seq,
      updatedAt: this.now,
      updatedByDeviceId: "other-mac",
    };
    this.docs.set(docId, tombstone);
    return tombstone;
  }
}

function scopeOf(doc: { docId: string; kind: SyncKind; path: string }) {
  if (doc.kind === "script") return { scope: "script" as const, key: doc.docId };
  return { scope: "profile" as const, key: doc.path.split("/")[1] ?? doc.docId };
}

interface Machine {
  root: string;
  profilesRoot: string;
  scriptsRoot: string;
  conflictsRoot: string;
  stateStore: SyncStateStore;
  engine: SyncEngine;
  setActiveProfile: (slug: string | null) => void;
  setNow: (ms: number) => void;
}

let roots: string[] = [];

async function machine(
  server: FakeSyncServer,
  options: { userId?: string; onScriptsChanged?: () => void } = {},
): Promise<Machine> {
  const root = await mkdtemp(join(tmpdir(), "yui-sync-engine-"));
  roots.push(root);
  const profilesRoot = join(root, "profiles");
  const scriptsRoot = join(root, "scripts");
  const sessionsRoot = join(root, "sessions");
  const meetingsRoot = join(root, "meetings");
  const conflictsRoot = join(root, "sync-conflicts");
  const stateStore = new SyncStateStore(join(root, "sync-state.json"));
  let activeProfile: string | null = null;
  let nowValue = 1_700_000_100_000;
  let id = 0;
  const engine = new SyncEngine({
    profilesRoot,
    scriptsRoot,
    sessionsRoot,
    meetingsRoot,
    conflictsRoot,
    stateStore,
    transport: server,
    scriptsAdapter: createScriptsSyncAdapter(scriptsRoot),
    getActiveProfileSlug: () => activeProfile,
    onScriptsChanged: options.onScriptsChanged,
    now: () => nowValue,
    newId: () => `id-${++id}`,
  });
  if (options.userId) {
    const existing = server.bindingValue;
    if (!existing) throw new Error("server binding missing");
    server.bindingValue = { ...existing, userId: options.userId };
  }
  return {
    root,
    profilesRoot,
    scriptsRoot,
    conflictsRoot,
    stateStore,
    engine,
    setActiveProfile: (slug) => {
      activeProfile = slug;
    },
    setNow: (ms) => {
      nowValue = ms;
    },
  };
}

async function editProfile(
  profilesRoot: string,
  slug: string,
  instructions: string,
  confidential = false,
) {
  const doc = await readProfileDocument(profilesRoot, slug);
  if (!doc) throw new Error(`profile ${slug} missing`);
  await writeProfileDocument(
    profilesRoot,
    slug,
    {
      name: doc.name,
      confidential,
      instructions,
      unknownFrontmatterLines: doc.unknownFrontmatterLines,
    },
    doc.revision,
  );
}

beforeEach(() => {
  roots = [];
});

afterEach(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

describe("SyncEngine (Slice 1)", () => {
  it("stays off until opted in and syncs profiles, checklists, notes and scripts but never history.md", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    await writeNote(mac.profilesRoot, "interview", "cv.md", "my CV", null);
    const history = await readHistory(mac.profilesRoot, "interview");
    await writeHistory(mac.profilesRoot, "interview", "history body", history.revision);
    await createScript(mac.scriptsRoot, { title: "Intro", content: "# Hi", now: 1 });

    expect((await mac.engine.getStatus()).enabled).toBe(false);
    await mac.engine.syncNow();
    expect(server.calls).toEqual([]);

    const status = await mac.engine.setEnabled(true);
    expect(status.enabled).toBe(true);
    const paths = [...server.docs.values()].map((doc) => doc.path).sort();
    expect(paths).toEqual([
      "profiles/interview/checklist.md",
      "profiles/interview/context/cv.md",
      "profiles/interview/profile.md",
      "scripts/Intro.md",
    ]);
    expect(paths.some((path) => path.includes("history.md"))).toBe(false);
  });

  it("writes a conflict copy to sync-conflicts, never context/, and resolves both sides", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    await mac.engine.setEnabled(true);
    const localDocId = "profile:interview";
    const original = server.docs.get(localDocId)!;
    expect(original.contentHash).toBe(hashSyncContent(original.content));

    // Both Macs edit from the same base.
    await editProfile(mac.profilesRoot, "interview", "my local edit");
    server.remoteWrite(localDocId, original.content.replace("Describe here", "the other Mac edit"));

    const status = await mac.engine.syncNow();
    expect(status.conflicts).toHaveLength(1);
    const conflict = status.conflicts[0]!;
    expect(conflict.path).toBe("profiles/interview/profile.md");
    const conflictFiles = await readdir(mac.conflictsRoot);
    expect(conflictFiles).toContain(conflict.conflictFile);
    const contextEntries = await readdir(join(mac.profilesRoot, "interview", "context"));
    expect(contextEntries).toEqual([]);
    expect((await readProfileDocument(mac.profilesRoot, "interview"))!.instructions).toBe(
      "my local edit",
    );

    // Keep this Mac: pushes the local content over the remote revision.
    const resolved = await mac.engine.resolveConflict(conflict.id, "local");
    expect(resolved.conflicts).toEqual([]);
    expect(server.docs.get(localDocId)?.content).toContain("my local edit");
    expect(existsSync(join(mac.conflictsRoot, conflict.conflictFile))).toBe(true);

    // Create another conflict and resolve to remote.
    const currentBase = server.docs.get(localDocId)!;
    await editProfile(mac.profilesRoot, "interview", "local again");
    server.remoteWrite(localDocId, currentBase.content.replace("my local edit", "remote again"));
    const next = await mac.engine.syncNow();
    expect(next.conflicts).toHaveLength(1);
    const remoteResolved = await mac.engine.resolveConflict(next.conflicts[0]!.id, "remote");
    expect(remoteResolved.conflicts).toEqual([]);
    expect((await readProfileDocument(mac.profilesRoot, "interview"))!.instructions).toContain(
      "remote again",
    );
    const conflictCopies = await Promise.all(
      (await readdir(mac.conflictsRoot)).map((name) =>
        readFile(join(mac.conflictsRoot, name), "utf8"),
      ),
    );
    expect(conflictCopies.some((text) => text.includes("local again"))).toBe(true);
  });

  it("purges a profile when it becomes confidential and preserves the second Mac's local copy", async () => {
    const server = new FakeSyncServer();
    const macA = await machine(server);
    const macB = await machine(server);
    for (const mac of [macA, macB]) {
      await createProfile(mac.profilesRoot, { name: "Secret" });
      const doc = await readProfileDocument(mac.profilesRoot, "secret");
      await writeProfileDocument(
        mac.profilesRoot,
        "secret",
        {
          name: doc!.name,
          confidential: false,
          instructions: "shared note",
          unknownFrontmatterLines: [],
        },
        doc!.revision,
      );
      await writeNote(mac.profilesRoot, "secret", "plan.md", "plan", null);
    }
    await macA.engine.setEnabled(true);
    await macB.engine.setEnabled(true);
    expect(server.docs.size).toBeGreaterThan(0);

    await editProfile(macA.profilesRoot, "secret", "shared note", true);
    const afterA = await macA.engine.syncNow();
    expect(afterA.excludedProfiles).toContain("secret");
    expect([...server.docs.values()].some((doc) => doc.path.startsWith("profiles/secret/"))).toBe(
      false,
    );
    expect(server.exclusions).toEqual([
      expect.objectContaining({ scope: "profile", key: "secret" }),
    ]);
    // The local confidential profile stays on Mac A.
    expect((await readProfileDocument(macA.profilesRoot, "secret"))!.confidential).toBe(true);

    const afterB = await macB.engine.syncNow();
    expect(afterB.excludedProfiles).toContain("secret");
    expect(await readProfileDocument(macB.profilesRoot, "secret")).not.toBeNull();
    // The exclusion is not a delete tombstone: no delete actions happened on Mac B.
    expect(await readdir(join(macB.profilesRoot, "secret"))).toContain("profile.md");

    await editProfile(macB.profilesRoot, "secret", "edited after exclusion", false);
    await macB.engine.syncNow();
    expect([...server.docs.values()].some((doc) => doc.path.startsWith("profiles/secret/"))).toBe(
      false,
    );
  });

  it("adopts an untouched seed silently and tombstones a deleted seed", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    server.seed({
      docId: "profile:interview",
      kind: "profile",
      path: "profiles/interview/profile.md",
      content: "---\nname: Interview\nconfidential: false\n---\n\nremote custom",
      contentHash: hashSyncContent(
        "---\nname: Interview\nconfidential: false\n---\n\nremote custom",
      ),
    });
    const status = await mac.engine.setEnabled(true);
    expect(status.conflicts).toEqual([]);
    const adopted = await readFile(join(mac.profilesRoot, "interview", "profile.md"), "utf8");
    expect(adopted).toContain("remote custom");

    const other = await machine(server);
    await createProfile(other.profilesRoot, { name: "Meeting" });
    await other.engine.setEnabled(true);
    const meetingDoc = [...server.docs.values()].find((doc) => doc.docId === "profile:meeting");
    expect(meetingDoc).toBeDefined();
    server.remoteDelete("profile:meeting");
    await other.engine.syncNow();
    expect(existsSync(join(other.profilesRoot, "meeting", "profile.md"))).toBe(false);
    expect(existsSync(join(other.profilesRoot, "meeting", "checklist.md"))).toBe(false);
    expect(other.stateStore.read().deletedSeedSlugs).toContain("meeting");
    const seeded = await bootstrapDefaultProfiles(other.profilesRoot, {
      excludedSlugs: other.stateStore.read().deletedSeedSlugs,
    });
    expect(seeded.created).not.toContain("meeting");
    expect(DEFAULT_PROFILE_SEEDS.map((seed) => seed.slug)).toEqual(["interview", "meeting"]);
  });

  it("keeps one docId across a case-only script rename, locally and remotely", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createScript(mac.scriptsRoot, { title: "Intro", content: "# Hi", now: 1 });
    await mac.engine.setEnabled(true);
    const trackedScript = Object.values(mac.stateStore.read().tracked).find(
      (entry) => entry.kind === "script",
    )!;
    expect(trackedScript.path).toBe("scripts/Intro.md");

    const [script] = await listScripts(mac.scriptsRoot);
    await updateScript(mac.scriptsRoot, {
      filename: script!.filename,
      title: "intro",
      content: "# Hi",
      expectedRevision: script!.revision,
      now: 2,
    });
    await mac.engine.syncNow();
    const scriptDocs = [...server.docs.values()].filter((doc) => doc.kind === "script");
    expect(scriptDocs).toHaveLength(1);
    expect(scriptDocs[0]!.docId).toBe(trackedScript.docId);
    expect(scriptDocs[0]!.path).toBe("scripts/intro.md");
    expect(mac.stateStore.read().tracked[trackedScript.docId]?.path).toBe("scripts/intro.md");

    // A remote case-only rename applies in place too and updates the tracked path.
    server.remoteWrite(trackedScript.docId, "# Hi", "scripts/INTRO.md");
    await mac.engine.syncNow();
    const files = await readdir(mac.scriptsRoot);
    expect(files).toContain("INTRO.md");
    expect(files).not.toContain("intro.md");
    expect(files).not.toContain("Intro.md");
    expect(mac.stateStore.read().tracked[trackedScript.docId]?.path).toBe("scripts/INTRO.md");
  });

  it("defers applying remote profile edits while that profile is active in a session", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    await mac.engine.setEnabled(true);
    const remote = server.docs.get("profile:interview")!;
    server.remoteWrite(
      "profile:interview",
      remote.content.replace("Describe here", "edited on another Mac"),
    );

    mac.setActiveProfile("interview");
    await mac.engine.syncNow();
    expect((await readProfileDocument(mac.profilesRoot, "interview"))!.instructions).toContain(
      "Describe here",
    );

    mac.setActiveProfile(null);
    await mac.engine.syncNow();
    expect((await readProfileDocument(mac.profilesRoot, "interview"))!.instructions).toContain(
      "edited on another Mac",
    );
  });

  it("ignores a malicious remote path and never writes outside profilesRoot", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    server.seed({
      docId: "evil",
      kind: "note",
      path: "profiles/interview/context/../../escape.md",
      content: "pwned",
      contentHash: hashSyncContent("pwned"),
    });
    await mac.engine.setEnabled(true);
    expect(existsSync(join(mac.root, "escape.md"))).toBe(false);
    expect(existsSync(join(mac.profilesRoot, "escape.md"))).toBe(false);
  });

  it("resets account-bound state and does not upload User A's files for User B", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    await mac.engine.setEnabled(true);
    expect(mac.stateStore.read().userId).toBe("user-1");
    expect(mac.stateStore.read().tracked).not.toEqual({});

    server.bindingValue = { userId: "user-2", deploymentOrigin: ORIGIN };
    const callsBefore = server.calls.length;
    const status = await mac.engine.handleAccountChange();
    expect(status.enabled).toBe(false);
    expect(mac.stateStore.read().tracked).toEqual({});
    expect(mac.stateStore.read().enabled).toBe(false);
    expect(server.calls.length).toBe(callsBefore);
  });

  it("deletes remote data without deleting local files and turns sync off", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    await mac.engine.setEnabled(true);
    const status = await mac.engine.deleteRemote();
    expect(status.enabled).toBe(false);
    expect(server.docs.size).toBe(0);
    expect(await readProfileDocument(mac.profilesRoot, "interview")).not.toBeNull();
  });

  it("keeps local edits when offline and retries them on the next sync", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    await mac.engine.setEnabled(true);
    await editProfile(mac.profilesRoot, "interview", "offline edit");

    const online = server.post.bind(server);
    server.post = async () => ({ kind: "unavailable" });
    const offline = await mac.engine.syncNow();
    expect(offline.lastError).toMatch(/Could not reach/);
    expect(server.docs.get("profile:interview")?.content).not.toContain("offline edit");
    expect((await readProfileDocument(mac.profilesRoot, "interview"))!.instructions).toBe(
      "offline edit",
    );

    server.post = online;
    await mac.engine.syncNow();
    expect(server.docs.get("profile:interview")?.content).toContain("offline edit");
  });

  it("never advances the cursor past changes another Mac pushed before ours", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    await mac.engine.setEnabled(true);
    await mac.engine.syncNow();
    await editProfile(mac.profilesRoot, "interview", "local edit");

    let injected = false;
    const originalPost = server.post.bind(server);
    server.post = async (path, body) => {
      if (path === "/api/v1/sync/push" && !injected) {
        injected = true;
        const content = "---\nname: Meeting\nconfidential: false\n---\n\nfrom another Mac";
        server.seed({
          docId: "profile:meeting",
          kind: "profile",
          path: "profiles/meeting/profile.md",
          content,
          contentHash: hashSyncContent(content),
        });
      }
      return originalPost(path, body);
    };

    await mac.engine.syncNow();
    expect(injected).toBe(true);
    await mac.engine.syncNow();
    expect(await readFile(join(mac.profilesRoot, "meeting", "profile.md"), "utf8")).toContain(
      "from another Mac",
    );
  });

  it("preserves unsynced local files when a profile is deleted remotely", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    await mac.engine.setEnabled(true);
    await writeNote(mac.profilesRoot, "interview", "draft.md", "local draft", null);
    server.remoteDelete("profile:interview");

    await mac.engine.syncNow();
    expect(existsSync(join(mac.profilesRoot, "interview", "profile.md"))).toBe(false);
    expect(existsSync(join(mac.profilesRoot, "interview", "checklist.md"))).toBe(false);
    expect(
      await readFile(join(mac.profilesRoot, "interview", "context", "draft.md"), "utf8"),
    ).toContain("local draft");
  });

  it("reports a failed exclusion without advancing lastSyncedAt", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    const first = await mac.engine.setEnabled(true);
    expect(first.lastSyncedAt).not.toBeNull();

    mac.setNow(1_700_000_200_000);
    await editProfile(mac.profilesRoot, "interview", "now confidential", true);
    const online = server.post.bind(server);
    server.post = async (path, body) =>
      path === "/api/v1/sync/exclude" ? { kind: "unavailable" } : online(path, body);

    const status = await mac.engine.syncNow();
    expect(status.lastError).toMatch(/confidential|exclude/i);
    expect(status.lastSyncedAt).toBe(first.lastSyncedAt);
  });

  it("skips oversized local documents and still pushes the rest", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Big" });
    const huge = "x".repeat(MAX_DOC_CONTENT_BYTES + 1);
    await writeNote(mac.profilesRoot, "big", "huge.md", huge, null);
    await createScript(mac.scriptsRoot, { title: "Small", content: "# small", now: 1 });

    const status = await mac.engine.setEnabled(true);
    expect(status.lastError).toMatch(/larger than 512 KiB/);
    expect(status.lastSyncedAt).toBeNull();
    const paths = [...server.docs.values()].map((doc) => doc.path);
    expect(paths).toContain("scripts/Small.md");
    expect(paths).toContain("profiles/big/profile.md");
    expect(paths.some((path) => path.endsWith("huge.md"))).toBe(false);
    expect(await readFile(join(mac.profilesRoot, "big", "context", "huge.md"), "utf8")).toBe(huge);
  });

  it("does not let an in-flight sync clobber concurrent opt-out or seed tombstones", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    await mac.engine.setEnabled(true);
    await mac.engine.syncNow();
    await editProfile(mac.profilesRoot, "interview", "concurrent edit");

    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const online = server.post.bind(server);
    let paused = false;
    server.post = async (path, body) => {
      if (path === "/api/v1/sync/pull" && !paused) {
        paused = true;
        await gate;
      }
      return online(path, body);
    };

    const syncing = mac.engine.syncNow();
    await vi.waitFor(() => expect(paused).toBe(true));
    mac.stateStore.recordDeletedSeedSlug("meeting");
    const disabling = mac.engine.setEnabled(false);
    release();
    await Promise.all([syncing, disabling]);

    const state = mac.stateStore.read();
    expect(state.enabled).toBe(false);
    expect(state.deletedSeedSlugs).toContain("meeting");
    expect(server.docs.get("profile:interview")?.content).toContain("concurrent edit");
  });

  it("resolves a renamed script conflict to remote without leaving the old file", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createScript(mac.scriptsRoot, { title: "Intro", content: "# base", now: 1 });
    await mac.engine.setEnabled(true);
    const tracked = Object.values(mac.stateStore.read().tracked).find(
      (entry) => entry.kind === "script",
    )!;
    const [script] = await listScripts(mac.scriptsRoot);
    await updateScript(mac.scriptsRoot, {
      filename: script!.filename,
      title: "Intro",
      content: "# local",
      expectedRevision: script!.revision,
      now: 2,
    });
    server.remoteWrite(tracked.docId, "# remote", "scripts/Opening.md");

    const conflicted = await mac.engine.syncNow();
    expect(conflicted.conflicts).toHaveLength(1);
    const conflict = conflicted.conflicts[0]!;
    expect(conflict.path).toBe("scripts/Intro.md");

    const resolved = await mac.engine.resolveConflict(conflict.id, "remote");
    expect(resolved.conflicts).toEqual([]);
    const files = await readdir(mac.scriptsRoot);
    expect(files).toContain("Opening.md");
    expect(files).not.toContain("Intro.md");
    expect(await readFile(join(mac.scriptsRoot, "Opening.md"), "utf8")).toBe("# remote");
    expect(mac.stateStore.read().tracked[tracked.docId]?.path).toBe("scripts/Opening.md");
    const copies = await Promise.all(
      (await readdir(mac.conflictsRoot)).map((name) =>
        readFile(join(mac.conflictsRoot, name), "utf8"),
      ),
    );
    expect(copies.some((text) => text.includes("# local"))).toBe(true);
  });

  it("notifies script changes when remote script writes and deletes apply", async () => {
    let changes = 0;
    const server = new FakeSyncServer();
    const mac = await machine(server, {
      onScriptsChanged: () => {
        changes += 1;
      },
    });
    await createScript(mac.scriptsRoot, { title: "Intro", content: "# Hi", now: 1 });
    await mac.engine.setEnabled(true);
    const tracked = Object.values(mac.stateStore.read().tracked).find(
      (entry) => entry.kind === "script",
    )!;
    changes = 0;
    server.remoteWrite(tracked.docId, "# Remote", "scripts/Remote.md");
    await mac.engine.syncNow();
    expect(changes).toBeGreaterThan(0);
    const beforeDelete = changes;
    server.remoteDelete(tracked.docId);
    await mac.engine.syncNow();
    expect(changes).toBeGreaterThan(beforeDelete);
  });

  it("coalesces syncNow calls made during an in-flight pass into one follow-up pass", async () => {
    const server = new FakeSyncServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    await mac.engine.setEnabled(true);

    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let pullCalls = 0;
    let paused = false;
    const online = server.post.bind(server);
    server.post = async (path, body) => {
      if (path === "/api/v1/sync/pull") {
        pullCalls += 1;
        if (!paused) {
          paused = true;
          await gate;
        }
      }
      return online(path, body);
    };

    const first = mac.engine.syncNow();
    await vi.waitFor(() => expect(paused).toBe(true));
    const second = mac.engine.syncNow();
    const third = mac.engine.syncNow();
    release();
    await Promise.all([first, second, third]);
    expect(pullCalls).toBe(2);
  });
});
