import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildDigestTranscript } from "./digest";
import { isValidSessionEvent } from "./event-log";
import { sessionParts, type SessionEvent } from "./session-context";
import {
  appendSessionEvent,
  closeSession,
  continueSession,
  createSession,
  readSessionEvents,
  readSessionMetadata,
  sessionDir,
  updateSessionMetadata,
} from "./session-store";
import { projectThread } from "./thread-view";
import { renderTranscriptMarkdown } from "./transcript-md";

let sessionsRoot: string;

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-core-session-parts-"));
});

afterEach(async () => {
  await rm(sessionsRoot, { recursive: true, force: true });
});

describe("sessionParts", () => {
  it("reads a session written before parts existed as one implicit part, so old calls never look partless", () => {
    expect(sessionParts({ startedAt: 1_000, endedAt: 5_000 })).toEqual([
      { index: 0, startedAt: 1_000, endedAt: 5_000 },
    ]);
    expect(sessionParts({ startedAt: 1_000, endedAt: null, parts: [] })).toEqual([
      { index: 0, startedAt: 1_000, endedAt: null },
    ]);
  });

  it("returns the stored parts when there are any", () => {
    const parts = [
      { index: 0, startedAt: 1_000, endedAt: 2_000 },
      { index: 1, startedAt: 3_000, endedAt: null },
    ];
    expect(sessionParts({ startedAt: 1_000, endedAt: null, parts })).toEqual(parts);
  });
});

describe("continueSession", () => {
  it("reopens a closed call with a second part and a part event, without touching its digest", async () => {
    const { sessionId } = await createSession(sessionsRoot, {
      profileSlug: "acme",
      startedAt: 1_000,
      sessionId: "s1",
    });
    await closeSession(sessionsRoot, sessionId, 2_000);
    await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
      ...current,
      digest: { status: "complete", attempts: 1, completedAt: 2_500 },
    }));

    const metadata = await continueSession(sessionsRoot, sessionId, 3_000);

    expect(metadata.endedAt).toBeNull();
    expect(metadata.startedAt).toBe(1_000);
    expect(metadata.parts).toEqual([
      { index: 0, startedAt: 1_000, endedAt: 2_000 },
      { index: 1, startedAt: 3_000, endedAt: null },
    ]);
    expect(metadata.digest).toEqual({ status: "complete", attempts: 1, completedAt: 2_500 });
    expect(await readSessionEvents(sessionsRoot, sessionId)).toEqual([
      { kind: "part", t: 3_000, index: 1 },
    ]);
  });

  it("refuses to continue a call that is still open, so a live part is never split", async () => {
    const { sessionId } = await createSession(sessionsRoot, {
      profileSlug: "acme",
      sessionId: "s1",
    });
    await expect(continueSession(sessionsRoot, sessionId, 3_000)).rejects.toThrow(/still open/);
    expect(await readSessionEvents(sessionsRoot, sessionId)).toEqual([]);
  });
});

describe("closeSession of a resumed call", () => {
  it("stamps the open part, keeps the closed one, and starts a fresh digest cycle", async () => {
    const { sessionId } = await createSession(sessionsRoot, {
      profileSlug: "acme",
      startedAt: 1_000,
      sessionId: "s1",
    });
    await appendSessionEvent(sessionsRoot, sessionId, {
      kind: "speech",
      t: 1_500,
      speaker: "them",
      text: "First part.",
    });
    await closeSession(sessionsRoot, sessionId, 2_000);
    await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
      ...current,
      digest: { status: "complete", attempts: 3, completedAt: 2_500 },
    }));
    await continueSession(sessionsRoot, sessionId, 3_000);
    await appendSessionEvent(sessionsRoot, sessionId, {
      kind: "speech",
      t: 3_500,
      speaker: "me",
      text: "Second part.",
    });

    const { metadata, transcript } = await closeSession(sessionsRoot, sessionId, 4_000, "sleep");

    expect(metadata.endedAt).toBe(4_000);
    expect(metadata.parts).toEqual([
      { index: 0, startedAt: 1_000, endedAt: 2_000 },
      { index: 1, startedAt: 3_000, endedAt: 4_000, endReason: "sleep" },
    ]);
    // Attempts back at 0: a digest at its cap would otherwise be skipped for ever.
    expect(metadata.digest).toEqual({ status: "pending", attempts: 0 });
    expect(transcript).toContain("First part.");
    expect(transcript).toContain("## Part 2 · resumed");
    expect(transcript).toContain("Second part.");
    const onDisk = await readFile(
      join(sessionDir(sessionsRoot, sessionId), "transcript.md"),
      "utf8",
    );
    expect(onDisk).toBe(transcript);
    expect((await readSessionMetadata(sessionsRoot, sessionId))?.parts).toHaveLength(2);
  });

  it("closes a never-resumed call exactly as before: no parts written, digest attempts kept", async () => {
    const { sessionId } = await createSession(sessionsRoot, {
      profileSlug: "acme",
      sessionId: "s1",
    });
    const { metadata } = await closeSession(sessionsRoot, sessionId, 2_000, "quit");
    expect(metadata.parts).toBeUndefined();
    expect(metadata.digest).toEqual({ status: "pending", attempts: 0 });
  });
});

describe("the part event in every projection", () => {
  const events: SessionEvent[] = [
    { kind: "speech", t: 1_000, speaker: "them", text: "Before." },
    { kind: "part", t: 5_000, index: 1 },
    { kind: "speech", t: 5_100, speaker: "them", text: "After." },
  ];

  it("is a valid stored event, so reading the log back never drops it as corruption", () => {
    expect(isValidSessionEvent({ kind: "part", t: 5_000, index: 1 })).toBe(true);
    expect(isValidSessionEvent({ kind: "part", t: 5_000, index: -1 })).toBe(false);
    expect(isValidSessionEvent({ kind: "part", t: 5_000, index: 1.5 })).toBe(false);
    expect(isValidSessionEvent({ kind: "part", t: 5_000 })).toBe(false);
  });

  it("is a notice row in the thread, and speech never merges across it", () => {
    const rows = projectThread(events);
    expect(rows.map((row) => row.kind)).toEqual(["speech", "part", "speech"]);
    expect(rows[1]).toEqual({ kind: "part", index: 1, t: 5_000 });
  });

  it("is a heading in transcript.md", () => {
    const markdown = renderTranscriptMarkdown(
      { sessionId: "s1", profileSlug: "acme", startedAt: 1_000, endedAt: 6_000 },
      events,
    );
    expect(markdown).toContain(`## Part 2 · resumed ${new Date(5_000).toISOString()}`);
  });

  it("is one line the digest model reads, so it does not read two parts as one stretch", () => {
    expect(buildDigestTranscript(events)).toBe(
      "them: Before.\n[part 2: the call resumed]\nthem: After.",
    );
  });
});
