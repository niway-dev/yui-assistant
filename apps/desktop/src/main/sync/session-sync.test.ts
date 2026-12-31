import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallRecapFile } from "@invisible-assistant/overlay-core/call-recap";
import {
  listCallRecapVersions,
  readCallRecapVersion,
  writeCallRecapVersion,
} from "@invisible-assistant/overlay-core/call-recap-store";
import { parseHistoryEntries } from "@invisible-assistant/overlay-core/digest";
import type { DigestRunOutcome } from "@invisible-assistant/overlay-core/digest";
import {
  createMeeting,
  deleteMeeting,
  readMeeting,
  renameMeeting,
} from "@invisible-assistant/overlay-core/meetings";
import {
  createProfile,
  readChecklist,
  readHistory,
  readProfileDocument,
  writeChecklist,
  writeProfileDocument,
} from "@invisible-assistant/overlay-core/profile";
import type { ReasoningSessionResult } from "@invisible-assistant/overlay-core/reasoning-session";
import {
  appendSessionEvent,
  closeSession,
  createSession,
  listSessions,
  readSessionDigest,
  continueSession,
  readSessionEvents,
  readSessionMetadata,
  sessionDir,
  updateSessionMetadata,
  writeSessionDigest,
} from "@invisible-assistant/overlay-core/session-store";
import {
  mergeSessionBundles,
  parseSessionBundle,
  serializeSessionBundle,
  type SessionSyncBundle,
} from "@invisible-assistant/overlay-core/session-sync";
import {
  type SyncExclusionState,
  type SyncKind,
  type SyncRemoteDocument,
} from "@invisible-assistant/overlay-core/sync-protocol";
import type { SessionSettings } from "@shared/types";
import { SessionChecklistStore } from "../checklist/session-checklist-store";
import { CallRecapRunner } from "../call-recap/call-recap-runner";
import { fakeDigestProviderResolver, SessionManager } from "../session/session-manager";
import {
  MAX_DOC_CONTENT_BYTES,
  SyncEngine,
  type SyncBlobDownloadReply,
  type SyncBlobUploadReply,
  type SyncTransport,
  type SyncTransportReply,
} from "./sync-engine";
import { SyncStateStore } from "./sync-state-store";

// The code under test needs no window; loading its imports must not need Electron.
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

const ORIGIN = "https://askyui.test";

class FakeSessionServer implements SyncTransport {
  bindingValue: { userId: string; deploymentOrigin: string } | null = {
    userId: "user-1",
    deploymentOrigin: ORIGIN,
  };
  docs = new Map<string, SyncRemoteDocument>();
  exclusions: SyncExclusionState[] = [];
  blobs = new Map<string, { docId: string; bytes: Uint8Array }>();
  seq = 0;
  blobSeq = 0;
  private now = 1_700_000_000_000;

  binding() {
    return this.bindingValue;
  }

  async uploadBlob(docId: string, bytes: Uint8Array): Promise<SyncBlobUploadReply> {
    const storageId = `blob-${++this.blobSeq}`;
    this.blobs.set(storageId, { docId, bytes });
    return { kind: "ok", storageId };
  }

  async downloadBlob(storageId: string): Promise<SyncBlobDownloadReply> {
    const blob = this.blobs.get(storageId);
    return blob ? { kind: "ok", bytes: blob.bytes } : { kind: "missing" };
  }

  async post(path: string, body: unknown): Promise<SyncTransportReply> {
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
          storageId?: string | null;
        }>;
      };
      const results = changes.map((change) => {
        const dropUploaded = (storageId: string | null | undefined) => {
          if (storageId) this.blobs.delete(storageId);
        };
        const scope = scopeOf(change);
        if (
          this.exclusions.some((entry) => entry.scope === scope.scope && entry.key === scope.key)
        ) {
          dropUploaded(change.storageId);
          return { docId: change.docId, status: "excluded", document: null };
        }
        if (change.storageId) {
          const uploaded = this.blobs.get(change.storageId);
          if (!uploaded || uploaded.docId !== change.docId) {
            return { docId: change.docId, status: "invalid", document: null };
          }
        }
        const existing = this.docs.get(change.docId);
        const live = existing && existing.deletedAt === null ? existing : null;
        if (live) {
          if (change.baseHash !== live.contentHash) {
            dropUploaded(change.storageId);
            return { docId: change.docId, status: "conflict", document: { ...live } };
          }
          this.seq += 1;
          const previousStorage = live.storageId ?? null;
          if (change.deleted) {
            if (previousStorage) this.blobs.delete(previousStorage);
            dropUploaded(change.storageId);
            const tombstone: SyncRemoteDocument = {
              ...live,
              content: "",
              contentHash: "",
              storageId: null,
              deletedAt: this.now,
              serverSeq: this.seq,
              updatedAt: this.now,
              updatedByDeviceId: deviceId,
            };
            this.docs.set(change.docId, tombstone);
            return { docId: change.docId, status: "ok", document: { ...tombstone } };
          }
          const nextStorage = change.storageId ?? previousStorage;
          if (previousStorage && previousStorage !== nextStorage) {
            this.blobs.delete(previousStorage);
          }
          const updated: SyncRemoteDocument = {
            ...live,
            kind: change.kind,
            path: change.path,
            content: change.content,
            contentHash: change.contentHash,
            storageId: nextStorage,
            serverSeq: this.seq,
            updatedAt: this.now,
            updatedByDeviceId: deviceId,
          };
          this.docs.set(change.docId, updated);
          return { docId: change.docId, status: "ok", document: { ...updated } };
        }
        if (change.baseHash !== null) {
          dropUploaded(change.storageId);
          return {
            docId: change.docId,
            status: "conflict",
            document: existing ? { ...existing } : null,
          };
        }
        if (change.deleted) {
          dropUploaded(change.storageId);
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
          storageId: change.storageId ?? null,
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
      const { scope, key } = body as { scope: "profile" | "script" | "meeting"; key: string };
      let purged = 0;
      for (const [docId, doc] of this.docs) {
        const docScope = scopeOf(doc);
        if (docScope.scope === scope && docScope.key === key) {
          if (doc.storageId) this.blobs.delete(doc.storageId);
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
      this.blobs.clear();
      this.exclusions = [];
      return { kind: "ok", json: { purged } };
    }
    return { kind: "unavailable" };
  }
}

function scopeOf(doc: { docId: string; kind: SyncKind; path: string }) {
  if (doc.kind === "script") return { scope: "script" as const, key: doc.docId };
  if (doc.kind === "meeting") {
    return { scope: "meeting" as const, key: doc.path.split("/")[1] ?? doc.docId };
  }
  return { scope: "profile" as const, key: doc.path.split("/")[1] ?? doc.docId };
}

interface Machine {
  root: string;
  profilesRoot: string;
  scriptsRoot: string;
  sessionsRoot: string;
  meetingsRoot: string;
  conflictsRoot: string;
  stateStore: SyncStateStore;
  engine: SyncEngine;
  setActiveProfile: (slug: string | null) => void;
}

let roots: string[] = [];

async function machine(
  server: FakeSessionServer,
  callbacks: { onSessionsChanged?: () => void; onMeetingsChanged?: () => void } = {},
): Promise<Machine> {
  const root = await mkdtemp(join(tmpdir(), "yui-session-sync-"));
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
    scriptsAdapter: {
      list: async () => [],
      write: async () => undefined,
      remove: async () => undefined,
      rename: async () => undefined,
    },
    getActiveProfileSlug: () => activeProfile,
    onSessionsChanged: callbacks.onSessionsChanged,
    onMeetingsChanged: callbacks.onMeetingsChanged,
    now: () => nowValue,
    newId: () => `id-${++id}`,
  });
  return {
    root,
    profilesRoot,
    scriptsRoot,
    sessionsRoot,
    meetingsRoot,
    conflictsRoot,
    stateStore,
    engine,
    setActiveProfile: (slug) => {
      activeProfile = slug;
    },
  };
}

function recapFile(version: number, summary: string, createdAt: number): CallRecapFile {
  return {
    version,
    createdAt,
    engine: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "fake" },
    coversParts: [0],
    segmentKeys: [],
    markerKeys: [],
    body: {
      summary,
      decisions: [],
      open_items: [],
      action_items: [],
      questions_asked_to_yui: [],
      checklist: [],
    },
  };
}

async function addRecap(
  target: Machine,
  sessionId: string,
  version: number,
  summary: string,
  completedAt: number,
): Promise<void> {
  await writeCallRecapVersion(
    target.sessionsRoot,
    sessionId,
    recapFile(version, summary, completedAt),
  );
  await updateSessionMetadata(target.sessionsRoot, sessionId, (current) => ({
    ...current,
    recap: { latestVersion: version, status: "complete", attempts: 1, completedAt },
  }));
}

async function recapSummaries(target: Machine, sessionId: string): Promise<string[]> {
  const versions = await listCallRecapVersions(target.sessionsRoot, sessionId);
  const summaries: string[] = [];
  for (const version of versions) {
    const recap = await readCallRecapVersion(target.sessionsRoot, sessionId, version);
    if (recap && "summary" in recap.body) summaries.push(recap.body.summary);
  }
  return summaries.sort();
}

async function seedClosedSession(
  target: Machine,
  options: {
    sessionId: string;
    profileSlug?: string;
    startedAt?: number;
    eventsText?: string;
    digestStatus?: "complete" | "pending" | "failed" | "refused";
    digestText?: string;
    ownerDeviceId?: string;
    confidential?: boolean;
    checklistJson?: string;
    recaps?: Array<{ version: number; summary: string }>;
  },
): Promise<string> {
  const sessionId = options.sessionId;
  const profileSlug = options.profileSlug ?? "interview";
  const startedAt = options.startedAt ?? 1_000;
  const ownerDeviceId = options.ownerDeviceId ?? "mac-a";
  await createSession(target.sessionsRoot, {
    profileSlug,
    sessionId,
    startedAt,
    ownerDeviceId,
    ...(options.confidential ? { confidential: true } : {}),
  });
  await appendSessionEvent(target.sessionsRoot, sessionId, {
    t: startedAt + 1,
    kind: "speech",
    speaker: "them",
    text: options.eventsText ?? "hello there",
  });
  await closeSession(target.sessionsRoot, sessionId, startedAt + 10, undefined, ownerDeviceId);
  if (options.checklistJson !== undefined) {
    await writeFile(
      join(sessionDir(target.sessionsRoot, sessionId), "checklist.json"),
      options.checklistJson,
      "utf8",
    );
  }
  if (options.recaps) {
    let latest = 0;
    for (const recap of options.recaps) {
      latest = Math.max(latest, recap.version);
      await writeCallRecapVersion(
        target.sessionsRoot,
        sessionId,
        recapFile(recap.version, recap.summary, startedAt + recap.version * 10),
      );
    }
    await updateSessionMetadata(target.sessionsRoot, sessionId, (current) => ({
      ...current,
      recap: {
        latestVersion: latest,
        status: "complete",
        attempts: 1,
        completedAt: startedAt + 100,
      },
    }));
  }
  const status = options.digestStatus ?? "complete";
  if (status === "complete") {
    const digestText = options.digestText ?? `Digest for ${sessionId}`;
    await writeSessionDigest(target.sessionsRoot, sessionId, digestText);
    await updateSessionMetadata(target.sessionsRoot, sessionId, (current) => ({
      ...current,
      digest: { status: "complete", attempts: 1, completedAt: startedAt + 20 },
    }));
  } else {
    await updateSessionMetadata(target.sessionsRoot, sessionId, (current) => ({
      ...current,
      digest: { status, attempts: status === "pending" ? 0 : 1 },
    }));
  }
  return sessionId;
}

async function exist(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const OK_RESULT: ReasoningSessionResult = {
  ok: true,
  port: { sendToProvider: () => (async function* () {})() },
  modelId: "fake",
  reasoningMode: "gemini",
};

const DEFAULT_SETTINGS = {
  audioMode: "both",
  captureDisplayId: null,
  transcriptionMode: "local-parakeet",
  answers: {
    version: 1,
    tier: "LOCAL",
    vendor: "LLAMA_CPP",
    modelId: "qwen",
    localModelId: "qwen",
  },
} as unknown as SessionSettings;

beforeEach(() => {
  roots = [];
});

afterEach(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

describe("Cloud Sync sessions and meetings (Slice 2)", () => {
  it("leaves another Mac's failed summary alone on both retry actions", async () => {
    const mac = await machine(new FakeSessionServer());
    await createProfile(mac.profilesRoot, { name: "Interview" });
    const foreign = await seedClosedSession(mac, {
      sessionId: "foreign",
      digestStatus: "failed",
      ownerDeviceId: "mac-a",
    });
    const manager = new SessionManager({
      sessionsRoot: mac.sessionsRoot,
      profilesRoot: mac.profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULT_SETTINGS,
      getOwnerDeviceId: () => "mac-b",
    });
    const allow = vi.fn(() => true);

    expect(await manager.redigestFailedSessions(allow)).toEqual([]);
    expect(await manager.resummarize([foreign], allow)).toEqual([]);
    expect(allow).not.toHaveBeenCalled();
  });

  it("never re-runs another Mac's pending digest or recap, and stamps ownerDeviceId on close", async () => {
    const server = new FakeSessionServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    const foreign = await seedClosedSession(mac, {
      sessionId: "foreign",
      digestStatus: "pending",
      ownerDeviceId: "mac-a",
    });
    const own = await seedClosedSession(mac, {
      sessionId: "own",
      digestStatus: "pending",
      ownerDeviceId: "mac-b",
    });

    const runDigest = vi.fn(
      async (_sessionId: string) => ({ kind: "skipped", reason: "not-found" }) as DigestRunOutcome,
    );
    const manager = new SessionManager({
      sessionsRoot: mac.sessionsRoot,
      profilesRoot: mac.profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULT_SETTINGS,
      getOwnerDeviceId: () => "mac-b",
      runDigest,
    });

    const resumed = await manager.resumePendingDigests();
    expect(resumed).toEqual([own]);
    await vi.waitFor(() => expect(runDigest).toHaveBeenCalledTimes(1));
    expect(runDigest.mock.calls[0]?.[0]).toBe(own);
    expect((await readSessionMetadata(mac.sessionsRoot, foreign))?.digest.status).toBe("pending");
    expect((await readSessionMetadata(mac.sessionsRoot, foreign))?.ownerDeviceId).toBe("mac-a");

    const started = await manager.startSession("interview");
    expect((await readSessionMetadata(mac.sessionsRoot, started.sessionId))?.ownerDeviceId).toBe(
      "mac-b",
    );
    await manager.closeSession();
    expect((await readSessionMetadata(mac.sessionsRoot, started.sessionId))?.ownerDeviceId).toBe(
      "mac-b",
    );

    await updateSessionMetadata(mac.sessionsRoot, foreign, (current) => ({
      ...current,
      recap: { latestVersion: 0, status: "pending", attempts: 0 },
    }));
    const runRecap = vi.fn(async () => ({
      kind: "skipped" as const,
      reason: "not-pending" as const,
    }));
    const recaps = new CallRecapRunner({
      sessionsRoot: mac.sessionsRoot,
      profilesRoot: mac.profilesRoot,
      resolveProvider: async () => {
        throw new Error("not used");
      },
      getLocalDeviceId: () => "mac-b",
      runRecap,
    });
    expect(await recaps.ensurePending()).toEqual([]);
    expect(runRecap).not.toHaveBeenCalled();
  });

  it("syncs meetings both ways and propagates renames and deletes", async () => {
    const server = new FakeSessionServer();
    const macA = await machine(server);
    const macB = await machine(server);
    await createMeeting(macA.meetingsRoot, { name: "Kickoff", createdAt: 10 });

    await macA.engine.setEnabled(true);
    const meetingDoc = server.docs.get("meeting:kickoff");
    expect(meetingDoc?.path).toBe("meetings/kickoff/meeting.md");
    await macB.engine.setEnabled(true);
    expect((await readMeeting(macB.meetingsRoot, "kickoff"))?.name).toBe("Kickoff");

    await renameMeeting(macA.meetingsRoot, "kickoff", "Kickoff Renamed");
    await macA.engine.syncNow();
    await macB.engine.syncNow();
    expect((await readMeeting(macB.meetingsRoot, "kickoff"))?.name).toBe("Kickoff Renamed");

    await deleteMeeting(macA.meetingsRoot, macA.sessionsRoot, "kickoff", { confirmed: true });
    await macA.engine.syncNow();
    await macB.engine.syncNow();
    expect(await readMeeting(macB.meetingsRoot, "kickoff")).toBeNull();
  });

  it("syncs finalized sessions through _storage blobs, rebuilds history, and never uploads media", async () => {
    const server = new FakeSessionServer();
    const macA = await machine(server);
    const macB = await machine(server);
    await createProfile(macA.profilesRoot, { name: "Interview" });

    const bigText = "x".repeat(600 * 1024);
    const sessionId = await seedClosedSession(macA, {
      sessionId: "big-session",
      eventsText: bigText,
      digestText: "## Agreements\nShip Slice 2",
      checklistJson: JSON.stringify({ version: 1, items: [] }),
      recaps: [{ version: 1, summary: "recap one" }],
    });
    const pendingId = await seedClosedSession(macA, {
      sessionId: "still-pending",
      digestStatus: "pending",
    });
    const dirA = sessionDir(macA.sessionsRoot, sessionId);
    await mkdir(join(dirA, "audio"), { recursive: true });
    await mkdir(join(dirA, "screenshots"), { recursive: true });
    await writeFile(join(dirA, "audio", "track.opus"), Buffer.from([1, 2, 3]));
    await writeFile(join(dirA, "screenshots", "shot.png"), Buffer.from([4, 5, 6]));

    await macA.engine.setEnabled(true);
    const doc = server.docs.get("session:big-session");
    expect(doc?.path).toBe("sessions/interview/big-session/session.json");
    expect(doc?.storageId).toBeDefined();
    expect(server.blobs.size).toBe(1);
    const blob = server.blobs.get(doc!.storageId!)!;
    expect(blob.bytes.byteLength).toBeGreaterThan(MAX_DOC_CONTENT_BYTES);
    expect(doc!.content.length).toBeLessThan(MAX_DOC_CONTENT_BYTES);
    expect(doc!.content).not.toContain(bigText);
    expect([...server.docs.values()].some((entry) => entry.path.includes("audio/"))).toBe(false);
    expect([...server.docs.values()].some((entry) => entry.path.includes("screenshots/"))).toBe(
      false,
    );
    expect(server.docs.has(`session:${pendingId}`)).toBe(false);

    await macB.engine.setEnabled(true);
    const eventsB = await readSessionEvents(macB.sessionsRoot, sessionId);
    expect(eventsB).toHaveLength(1);
    expect(eventsB[0]).toMatchObject({ kind: "speech", text: bigText });
    expect(await readSessionDigest(macB.sessionsRoot, sessionId)).toContain("Ship Slice 2");
    expect(
      await readFile(join(sessionDir(macB.sessionsRoot, sessionId), "transcript.md"), "utf8"),
    ).toContain(`# Session ${sessionId}`);
    expect(await exist(join(sessionDir(macB.sessionsRoot, sessionId), "audio"))).toBe(false);
    expect(await exist(join(sessionDir(macB.sessionsRoot, sessionId), "screenshots"))).toBe(false);
    const historyB = await readHistory(macB.profilesRoot, "interview");
    const entriesB = parseHistoryEntries(historyB.content);
    expect(entriesB).toHaveLength(1);
    expect(entriesB[0]?.text).toContain("Ship Slice 2");
    expect(await recapSummaries(macB, sessionId)).toEqual(["recap one"]);
  });

  it("pulls a session atomically so SessionChecklistStore never seeds from a half-pulled folder", async () => {
    const server = new FakeSessionServer();
    const macA = await machine(server);
    const macB = await machine(server);
    await createProfile(macA.profilesRoot, { name: "Interview" });
    const profileChecklist = await readChecklist(macA.profilesRoot, "interview");
    await writeChecklist(
      macA.profilesRoot,
      "interview",
      [{ id: "p-item", text: "profile item" }],
      profileChecklist.revision,
    );
    const checklistJson = `${JSON.stringify({
      version: 1,
      items: [{ id: "s-1", text: "remote session item", done: true, source: "session" }],
    })}\n`;
    const sessionId = await seedClosedSession(macA, {
      sessionId: "atomic",
      checklistJson,
    });
    await macA.engine.setEnabled(true);
    expect(server.docs.get("session:atomic")).toBeDefined();

    let releaseDownload!: () => void;
    const downloadGate = new Promise<void>((resolve) => {
      releaseDownload = resolve;
    });
    let signalStarted!: () => void;
    const downloadStarted = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    let gateArmed = true;
    const originalDownload = server.downloadBlob.bind(server);
    server.downloadBlob = async (storageId) => {
      if (gateArmed) {
        gateArmed = false;
        signalStarted();
        await downloadGate;
      }
      return originalDownload(storageId);
    };

    const storeB = new SessionChecklistStore({
      sessionsRoot: macB.sessionsRoot,
      profilesRoot: macB.profilesRoot,
    });
    const syncing = macB.engine.setEnabled(true);
    try {
      await downloadStarted;
      expect(await storeB.get(sessionId)).toBeNull();
      expect((await listSessions(macB.sessionsRoot)).map((s) => s.sessionId)).not.toContain(
        sessionId,
      );
      const entries = await readdir(macB.sessionsRoot).catch(() => [] as string[]);
      expect(entries).not.toContain(sessionId);
    } finally {
      releaseDownload();
    }
    await syncing;
    expect(await storeB.get(sessionId)).toEqual([
      { id: "s-1", text: "remote session item", done: true, source: "session" },
    ]);
    expect(
      await readFile(join(sessionDir(macB.sessionsRoot, sessionId), "checklist.json"), "utf8"),
    ).toBe(checklistJson);
  });

  it("purges session blobs when a profile becomes confidential and never uploads recorded-confidential sessions", async () => {
    const server = new FakeSessionServer();
    const macA = await machine(server);
    await createProfile(macA.profilesRoot, { name: "Secret" });
    await seedClosedSession(macA, { sessionId: "public", profileSlug: "secret" });
    await macA.engine.setEnabled(true);
    expect(server.docs.has("session:public")).toBe(true);
    expect(server.blobs.size).toBe(1);

    const profile = await readProfileDocument(macA.profilesRoot, "secret");
    await writeProfileDocument(
      macA.profilesRoot,
      "secret",
      {
        name: profile!.name,
        confidential: true,
        instructions: profile!.instructions,
        unknownFrontmatterLines: [],
      },
      profile!.revision,
    );
    const afterMark = await macA.engine.syncNow();
    expect(afterMark.excludedProfiles).toContain("secret");
    expect(server.docs.has("session:public")).toBe(false);
    expect([...server.docs.values()].some((doc) => doc.path.includes("secret"))).toBe(false);
    expect(server.blobs.size).toBe(0);
    expect(await exist(sessionDir(macA.sessionsRoot, "public"))).toBe(true);

    // A session recorded while confidential stays local even after the profile is unmarked.
    const freshServer = new FakeSessionServer();
    const mac = await machine(freshServer);
    await createProfile(mac.profilesRoot, { name: "Interview", confidential: true });
    await seedClosedSession(mac, { sessionId: "recorded-secret", confidential: true });
    const unmarkProfile = await readProfileDocument(mac.profilesRoot, "interview");
    await writeProfileDocument(
      mac.profilesRoot,
      "interview",
      {
        name: unmarkProfile!.name,
        confidential: false,
        instructions: unmarkProfile!.instructions,
        unknownFrontmatterLines: [],
      },
      unmarkProfile!.revision,
    );
    await seedClosedSession(mac, { sessionId: "normal", confidential: false });
    await mac.engine.setEnabled(true);
    expect(freshServer.docs.has("session:normal")).toBe(true);
    expect(freshServer.docs.has("session:recorded-secret")).toBe(false);
    expect(freshServer.blobs.size).toBe(1);
  });

  it("merges device-scoped recap versions from two Macs without overwriting v2.json", async () => {
    const server = new FakeSessionServer();
    const macA = await machine(server);
    const macB = await machine(server);
    await createProfile(macA.profilesRoot, { name: "Interview" });
    const sessionId = await seedClosedSession(macA, {
      sessionId: "recap-merge",
      recaps: [{ version: 1, summary: "base recap" }],
    });
    await macA.engine.setEnabled(true);
    await macB.engine.setEnabled(true);
    expect(await recapSummaries(macB, sessionId)).toEqual(["base recap"]);

    await addRecap(macA, sessionId, 2, "A recap", 1_000_200);
    await addRecap(macB, sessionId, 2, "B recap", 1_000_300);

    await macA.engine.syncNow();
    const bFirst = await macB.engine.syncNow();
    expect(bFirst.conflicts).toEqual([]);
    expect(await recapSummaries(macB, sessionId)).toEqual(["A recap", "B recap", "base recap"]);

    await macB.engine.syncNow();
    const aAfter = await macA.engine.syncNow();
    expect(aAfter.conflicts).toEqual([]);
    expect(await recapSummaries(macA, sessionId)).toEqual(["A recap", "B recap", "base recap"]);
    expect(await recapSummaries(macB, sessionId)).toEqual(["A recap", "B recap", "base recap"]);

    const remoteBundle = JSON.parse(
      [...server.docs.values()].find((d) => d.docId === "session:recap-merge")!.content,
    ) as {
      recaps: Array<{ id: string; content: string }>;
    };
    expect(remoteBundle.recaps).toHaveLength(3);
    expect(new Set(remoteBundle.recaps.map((entry) => entry.id)).size).toBe(3);
  });

  it("tracks one per-session conflict and resolves remote using the events blob", async () => {
    const server = new FakeSessionServer();
    const macA = await machine(server);
    const macB = await machine(server);
    await createProfile(macA.profilesRoot, { name: "Interview" });
    const sessionId = await seedClosedSession(macA, { sessionId: "conflict-call" });
    await macA.engine.setEnabled(true);
    await macB.engine.setEnabled(true);

    await writeSessionDigest(macA.sessionsRoot, sessionId, "A summary");
    await writeSessionDigest(macB.sessionsRoot, sessionId, "B summary");
    await macA.engine.syncNow();
    const conflicted = await macB.engine.syncNow();
    expect(conflicted.conflicts).toHaveLength(1);
    expect(conflicted.conflicts[0]).toMatchObject({
      kind: "session",
      path: `sessions/interview/${sessionId}/session.json`,
    });
    expect(await readSessionDigest(macB.sessionsRoot, sessionId)).toBe("B summary");

    const resolved = await macB.engine.resolveConflict(conflicted.conflicts[0]!.id, "remote");
    expect(resolved.conflicts).toEqual([]);
    expect(await readSessionDigest(macB.sessionsRoot, sessionId)).toBe("A summary");
    expect((await readSessionEvents(macB.sessionsRoot, sessionId)).length).toBe(1);
    const conflictFiles = await readdir(macB.conflictsRoot);
    const copies = await Promise.all(
      conflictFiles.map((name) => readFile(join(macB.conflictsRoot, name), "utf8")),
    );
    expect(copies.some((text) => text.includes("B summary"))).toBe(true);
  });

  it("does not delete a synced session when it is resumed locally, and defers remote changes while open", async () => {
    const server = new FakeSessionServer();
    const macA = await machine(server);
    const macB = await machine(server);
    await createProfile(macA.profilesRoot, { name: "Interview" });
    const now = Date.now();
    const sessionId = await seedClosedSession(macA, {
      sessionId: "resumed",
      startedAt: now - 60_000,
    });
    await macA.engine.setEnabled(true);
    await macB.engine.setEnabled(true);
    const remoteBefore = server.docs.get(`session:${sessionId}`)!.contentHash;

    const metadataB = await readSessionMetadata(macB.sessionsRoot, sessionId);
    expect(metadataB?.endedAt).not.toBeNull();
    // Reopen the synced session on Mac B (the session-store path SessionManager uses).
    await continueSession(macB.sessionsRoot, sessionId, now);
    await macB.engine.syncNow();
    expect(server.docs.get(`session:${sessionId}`)?.contentHash).toBe(remoteBefore);
    expect(server.docs.has(`session:${sessionId}`)).toBe(true);
  });

  it("preserves local-only audio and screenshots across remote updates and recap auto-merges", async () => {
    const server = new FakeSessionServer();
    const macA = await machine(server);
    const macB = await machine(server);
    await createProfile(macA.profilesRoot, { name: "Interview" });
    const sessionId = await seedClosedSession(macA, {
      sessionId: "media-update",
      digestText: "initial digest",
      recaps: [{ version: 1, summary: "base recap" }],
    });
    await macA.engine.setEnabled(true);
    await macB.engine.setEnabled(true);

    const dirB = sessionDir(macB.sessionsRoot, sessionId);
    await mkdir(join(dirB, "audio", "part-1"), { recursive: true });
    await mkdir(join(dirB, "screenshots"), { recursive: true });
    await writeFile(join(dirB, "audio", "part-1", "audio.mka"), "audio bytes");
    await writeFile(join(dirB, "screenshots", "shot.png"), Buffer.from([4, 5, 6]));

    // Remote-only update replaces the synced session files.
    await writeSessionDigest(macA.sessionsRoot, sessionId, "updated digest");
    await macA.engine.syncNow();
    await macB.engine.syncNow();
    expect(await readSessionDigest(macB.sessionsRoot, sessionId)).toBe("updated digest");
    expect(await readFile(join(dirB, "audio", "part-1", "audio.mka"), "utf8")).toBe("audio bytes");
    expect(await readFile(join(dirB, "screenshots", "shot.png"))).toEqual(Buffer.from([4, 5, 6]));

    // Concurrent recaps auto-merge without touching local-only media.
    await addRecap(macA, sessionId, 2, "A recap", 2_000);
    await addRecap(macB, sessionId, 2, "B recap", 2_100);
    await macA.engine.syncNow();
    const merged = await macB.engine.syncNow();
    expect(merged.conflicts).toEqual([]);
    expect(await recapSummaries(macB, sessionId)).toEqual(["A recap", "B recap", "base recap"]);
    expect((await readSessionMetadata(macB.sessionsRoot, sessionId))?.recap?.latestVersion).toBe(3);
    expect(await readFile(join(dirB, "audio", "part-1", "audio.mka"), "utf8")).toBe("audio bytes");
    expect(await readFile(join(dirB, "screenshots", "shot.png"))).toEqual(Buffer.from([4, 5, 6]));
  });

  it("normalizes renumbered recap versions during merge and advances latestVersion", () => {
    const recap = (version: number, summary: string) =>
      `${JSON.stringify({ version, body: { summary } }, null, 2)}\n`;
    const bundle = (recaps: SessionSyncBundle["recaps"]) =>
      serializeSessionBundle({
        version: 1,
        sessionId: "renumbered",
        profileSlug: "interview",
        metadata: {
          sessionId: "renumbered",
          profileSlug: "interview",
          startedAt: 1,
          endedAt: 2,
          digest: { status: "complete", attempts: 1 },
          recap: { latestVersion: 2, status: "complete", attempts: 1, completedAt: 5 },
        },
        digest: "digest",
        checklist: null,
        recaps,
        eventsHash: "events-hash",
      });
    const localRaw = bundle([
      { id: "mac-a:v1:aaa", content: recap(1, "base") },
      { id: "mac-b:v2:bbb", content: recap(2, "A recap") },
    ]);
    const remoteRaw = bundle([
      { id: "mac-a:v1:aaa", content: recap(1, "base") },
      // Same recap id renumbered to v3 on disk: must not be a content conflict.
      { id: "mac-b:v2:bbb", content: recap(3, "A recap") },
      { id: "mac-c:v2:ccc", content: recap(2, "B recap") },
    ]);

    const merged = mergeSessionBundles(localRaw, remoteRaw);
    expect(merged).not.toBeNull();
    const parsed = parseSessionBundle(merged!.content);
    expect(parsed?.recaps).toHaveLength(3);
    expect(parsed?.metadata.recap?.latestVersion).toBe(3);
    expect(mergeSessionBundles(merged!.content, remoteRaw)).not.toBeNull();
    expect(mergeSessionBundles(localRaw, merged!.content)).not.toBeNull();
  });

  it("checks the local session hash before resolving a remote deletion and preserves local-only media", async () => {
    const server = new FakeSessionServer();
    const macA = await machine(server);
    let sessionChanges = 0;
    const macB = await machine(server, {
      onSessionsChanged: () => {
        sessionChanges += 1;
      },
    });
    await createProfile(macA.profilesRoot, { name: "Interview" });
    const sessionId = await seedClosedSession(macA, {
      sessionId: "remote-deleted",
      digestText: "original digest",
    });
    await macA.engine.setEnabled(true);
    await macB.engine.setEnabled(true);

    const dirB = sessionDir(macB.sessionsRoot, sessionId);
    await mkdir(join(dirB, "audio", "part-1"), { recursive: true });
    await mkdir(join(dirB, "screenshots"), { recursive: true });
    await writeFile(join(dirB, "audio", "part-1", "audio.mka"), "audio bytes");
    await writeFile(join(dirB, "screenshots", "shot.png"), Buffer.from([7, 8, 9]));

    await writeSessionDigest(macB.sessionsRoot, sessionId, "B local edit");
    await rm(sessionDir(macA.sessionsRoot, sessionId), { recursive: true, force: true });
    await macA.engine.syncNow();
    const conflicted = await macB.engine.syncNow();
    expect(conflicted.conflicts).toHaveLength(1);
    expect(conflicted.conflicts[0]?.remoteDeleted).toBe(true);

    // A local edit after the conflict was recorded aborts the remote deletion.
    await writeSessionDigest(macB.sessionsRoot, sessionId, "edited after conflict");
    await expect(
      macB.engine.resolveConflict(conflicted.conflicts[0]!.id, "remote"),
    ).rejects.toThrow(/changed/);
    expect(await readSessionMetadata(macB.sessionsRoot, sessionId)).not.toBeNull();

    await writeSessionDigest(macB.sessionsRoot, sessionId, "B local edit");
    sessionChanges = 0;
    await macB.engine.resolveConflict(conflicted.conflicts[0]!.id, "remote");
    expect(sessionChanges).toBeGreaterThan(0);
    expect(await readSessionMetadata(macB.sessionsRoot, sessionId)).toBeNull();
    expect(await readFile(join(dirB, "audio", "part-1", "audio.mka"), "utf8")).toBe("audio bytes");
    expect(await readFile(join(dirB, "screenshots", "shot.png"))).toEqual(Buffer.from([7, 8, 9]));
  });

  it("notifies meeting changes when resolving a meeting conflict to remote", async () => {
    const server = new FakeSessionServer();
    const macA = await machine(server);
    let meetingChanges = 0;
    const macB = await machine(server, {
      onMeetingsChanged: () => {
        meetingChanges += 1;
      },
    });
    await createMeeting(macA.meetingsRoot, { name: "Kickoff", createdAt: 10 });
    await macA.engine.setEnabled(true);
    await macB.engine.setEnabled(true);

    await renameMeeting(macA.meetingsRoot, "kickoff", "A rename");
    await renameMeeting(macB.meetingsRoot, "kickoff", "B rename");
    await macA.engine.syncNow();
    const conflicted = await macB.engine.syncNow();
    expect(conflicted.conflicts).toHaveLength(1);
    meetingChanges = 0;
    await macB.engine.resolveConflict(conflicted.conflicts[0]!.id, "remote");
    expect(meetingChanges).toBeGreaterThan(0);
    expect((await readMeeting(macB.meetingsRoot, "kickoff"))?.name).toBe("A rename");
  });

  it("accepts meeting exclusion markers in a pulled response", async () => {
    const server = new FakeSessionServer();
    const mac = await machine(server);
    await createProfile(mac.profilesRoot, { name: "Interview" });
    server.exclusions.push({ scope: "meeting", key: "kickoff", excludedAt: 100 });
    const status = await mac.engine.setEnabled(true);
    expect(status.lastError).toBeNull();
  });
});
