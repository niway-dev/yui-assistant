import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  appendSessionEvent,
  closeSession,
  createSession,
  deleteSession,
  generateSessionId,
  listSessions,
  readSessionEvents,
  readSessionMetadata,
  readTranscript,
  regenerateTranscript,
  resetSessionDigestForRetry,
  sessionDir,
  setSessionThread,
  updateSessionMetadata,
} from "./session-store";
import type { SessionEvent } from "./session-context";

let sessionsRoot: string;

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-core-session-store-"));
});

afterEach(async () => {
  await rm(sessionsRoot, { recursive: true, force: true });
});

describe("generateSessionId", () => {
  it("is filesystem-safe (no colons, no dots) and sorts chronologically for increasing timestamps", () => {
    const a = generateSessionId(1_000, "aaaa");
    const b = generateSessionId(2_000, "bbbb");
    expect(a).not.toMatch(/[:.]/);
    expect(a < b).toBe(true);
  });

  it("two sessions started at the exact same millisecond never collide (random token)", () => {
    const a = generateSessionId(1_000);
    const b = generateSessionId(1_000);
    expect(a).not.toBe(b);
  });
});

describe("createSession / readSessionMetadata", () => {
  it("creates a real session folder with initial metadata: open, digest not-started", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview", startedAt: 1000 });

    expect(handle.metadata).toEqual({
      sessionId: handle.sessionId,
      profileSlug: "interview",
      startedAt: 1000,
      endedAt: null,
      digest: { status: "not-started", attempts: 0 },
    });

    const read = await readSessionMetadata(sessionsRoot, handle.sessionId);
    expect(read).toEqual(handle.metadata);
  });

  it("readSessionMetadata returns null for an unknown session id, never throws", async () => {
    await expect(readSessionMetadata(sessionsRoot, "does-not-exist")).resolves.toBeNull();
  });

  it("an injected sessionId is honoured (deterministic tests)", async () => {
    const handle = await createSession(sessionsRoot, {
      profileSlug: "meeting",
      sessionId: "fixed-id",
    });
    expect(handle.sessionId).toBe("fixed-id");
    expect(await readSessionMetadata(sessionsRoot, "fixed-id")).not.toBeNull();
  });
});

describe("appendSessionEvent / readSessionEvents", () => {
  it("a session's events are real append-only JSONL, scoped to its own folder", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    const other = await createSession(sessionsRoot, { profileSlug: "meeting" });

    const event: SessionEvent = { t: 1, kind: "speech", speaker: "them", text: "hello" };
    await appendSessionEvent(sessionsRoot, handle.sessionId, event);

    await expect(readSessionEvents(sessionsRoot, handle.sessionId)).resolves.toEqual([event]);
    // The other session's own event log is untouched — real folder isolation, not a shared file.
    await expect(readSessionEvents(sessionsRoot, other.sessionId)).resolves.toEqual([]);

    const raw = await readFile(
      join(sessionDir(sessionsRoot, handle.sessionId), "events.jsonl"),
      "utf8",
    );
    expect(raw).toBe(`${JSON.stringify(event)}\n`);
  });

  it("readSessionEvents on an unknown session id reads as empty, never throws (mirrors event-log.ts)", async () => {
    await expect(readSessionEvents(sessionsRoot, "nope")).resolves.toEqual([]);
  });
});

describe("closeSession", () => {
  it("stamps endedAt, marks the digest pending, and writes a real, derived transcript.md", async () => {
    const handle = await createSession(sessionsRoot, {
      profileSlug: "interview",
      startedAt: 1000,
    });
    await appendSessionEvent(sessionsRoot, handle.sessionId, {
      t: 1500,
      kind: "speech",
      speaker: "them",
      text: "let's begin",
    });

    const { metadata, transcript } = await closeSession(sessionsRoot, handle.sessionId, 5000);

    expect(metadata.endedAt).toBe(5000);
    expect(metadata.digest).toEqual({ status: "pending", attempts: 0 });
    expect(transcript).toContain("let's begin");
    expect(transcript).toContain(handle.sessionId);

    const onDisk = await readFile(
      join(sessionDir(sessionsRoot, handle.sessionId), "transcript.md"),
      "utf8",
    );
    expect(onDisk).toBe(transcript);

    const persisted = await readSessionMetadata(sessionsRoot, handle.sessionId);
    expect(persisted?.endedAt).toBe(5000);
  });

  it("refuses to close an already-closed session, and never resets a completed digest back to pending", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await closeSession(sessionsRoot, handle.sessionId, 2000);
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      digest: { status: "complete", attempts: 1, completedAt: 2100 },
    }));

    await expect(closeSession(sessionsRoot, handle.sessionId, 9999)).rejects.toThrow(
      /already closed/,
    );

    const metadata = await readSessionMetadata(sessionsRoot, handle.sessionId);
    expect(metadata?.digest.status).toBe("complete");
    expect(metadata?.endedAt).toBe(2000);
  });
});

describe("regenerateTranscript / readTranscript", () => {
  it("regenerates transcript.md on demand, and readTranscript reads the real file back (display only, never a source of truth)", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await appendSessionEvent(sessionsRoot, handle.sessionId, {
      t: 10,
      kind: "speech",
      speaker: "me",
      text: "first draft",
    });

    const first = await regenerateTranscript(sessionsRoot, handle.sessionId);
    expect(first).toContain("first draft");
    await expect(readTranscript(sessionsRoot, handle.sessionId)).resolves.toBe(first);

    await appendSessionEvent(sessionsRoot, handle.sessionId, {
      t: 20,
      kind: "speech",
      speaker: "them",
      text: "second thing said",
    });
    const second = await regenerateTranscript(sessionsRoot, handle.sessionId);
    expect(second).toContain("first draft");
    expect(second).toContain("second thing said");
    expect(second).not.toBe(first);
  });

  it("readTranscript returns null for a session with no transcript written yet", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await expect(readTranscript(sessionsRoot, handle.sessionId)).resolves.toBeNull();
  });
});

describe("updateSessionMetadata", () => {
  it("a mutator that throws rejects the update outright — no write happens", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await expect(
      updateSessionMetadata(sessionsRoot, handle.sessionId, () => {
        throw new Error("nope");
      }),
    ).rejects.toThrow("nope");
    const metadata = await readSessionMetadata(sessionsRoot, handle.sessionId);
    expect(metadata?.digest.status).toBe("not-started");
  });

  it("throws a clear error for an unknown session id", async () => {
    await expect(
      updateSessionMetadata(sessionsRoot, "unknown", (current) => current),
    ).rejects.toThrow(/no session found/);
  });
});

describe('resetSessionDigestForRetry (D24\'s own "Generate summary" way back)', () => {
  it("resets a terminal failed/refused digest to a fresh pending cycle with attempts back at 0", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      digest: { status: "failed", attempts: 3, lastError: "boom" },
    }));

    const reset = await resetSessionDigestForRetry(sessionsRoot, handle.sessionId);
    expect(reset.digest).toEqual({ status: "pending", attempts: 0 });
  });
});

describe("listSessions", () => {
  it("returns an empty list when the sessions root does not exist yet, never throws", async () => {
    const missing = join(sessionsRoot, "does-not-exist");
    await expect(listSessions(missing)).resolves.toEqual([]);
  });

  it("lists every real session, newest first by startedAt", async () => {
    const older = await createSession(sessionsRoot, { profileSlug: "interview", startedAt: 1000 });
    const newer = await createSession(sessionsRoot, { profileSlug: "meeting", startedAt: 5000 });

    const summaries = await listSessions(sessionsRoot);
    expect(summaries.map((s) => s.sessionId)).toEqual([newer.sessionId, older.sessionId]);
  });

  it("skips a directory with no readable session.json rather than throwing", async () => {
    await createSession(sessionsRoot, { profileSlug: "interview", startedAt: 1000 });
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(sessionsRoot, "not-a-session"), { recursive: true });

    const summaries = await listSessions(sessionsRoot);
    expect(summaries).toHaveLength(1);
  });
});

describe("deleteSession", () => {
  it("refuses to delete without explicit confirmation", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await expect(
      deleteSession(sessionsRoot, handle.sessionId, { confirmed: false }),
    ).rejects.toThrow(/confirmation/);
    expect(await readSessionMetadata(sessionsRoot, handle.sessionId)).not.toBeNull();
  });

  it("removes the whole session folder when confirmed", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await deleteSession(sessionsRoot, handle.sessionId, { confirmed: true });
    expect(await readSessionMetadata(sessionsRoot, handle.sessionId)).toBeNull();
  });
});

describe("session settings (two-surface flow)", () => {
  it("stores the settings object on session.json and reads it back; absent when not given", async () => {
    const withSettings = await createSession(sessionsRoot, {
      profileSlug: "p",
      settings: { audioMode: "both", captureDisplayId: null },
    });
    expect((await readSessionMetadata(sessionsRoot, withSettings.sessionId))?.settings).toEqual({
      audioMode: "both",
      captureDisplayId: null,
    });
    const without = await createSession(sessionsRoot, { profileSlug: "p" });
    expect((await readSessionMetadata(sessionsRoot, without.sessionId))?.settings).toBeUndefined();
  });
});

describe("meeting thread membership (ADR-0050)", () => {
  it("reads a session written before threads existed as not in a thread, without rewriting it", async () => {
    const { sessionId } = await createSession(sessionsRoot, { profileSlug: "p" });
    const path = join(sessionDir(sessionsRoot, sessionId), "session.json");
    const before = await readFile(path, "utf8");
    const listed = await listSessions(sessionsRoot);
    expect(listed[0]?.threadId ?? null).toBeNull();
    expect(await readFile(path, "utf8")).toBe(before);
  });

  it("records the thread and the moved preparation in the initial write", async () => {
    const { sessionId } = await createSession(sessionsRoot, {
      profileSlug: "p",
      threadId: "t-1",
      preparation: "Ask about the budget",
    });
    const metadata = await readSessionMetadata(sessionsRoot, sessionId);
    expect(metadata?.threadId).toBe("t-1");
    expect(metadata?.preparation).toBe("Ask about the budget");
  });

  it("moves a session in and out of a thread, keeping its date, profile, settings and digest", async () => {
    const { sessionId, metadata } = await createSession(sessionsRoot, {
      profileSlug: "sales",
      startedAt: 1000,
      settings: { audioMode: "both" },
    });
    const assigned = await setSessionThread(sessionsRoot, sessionId, "t-1");
    expect(assigned).toEqual({ ...metadata, threadId: "t-1" });
    const removed = await setSessionThread(sessionsRoot, sessionId, null);
    expect(removed).toEqual(metadata);
    expect("threadId" in removed).toBe(false);
  });

  it("keeps the thread when the session closes", async () => {
    const { sessionId } = await createSession(sessionsRoot, { profileSlug: "p", threadId: "t-1" });
    const { metadata } = await closeSession(sessionsRoot, sessionId, 5000);
    expect(metadata.threadId).toBe("t-1");
  });
});
