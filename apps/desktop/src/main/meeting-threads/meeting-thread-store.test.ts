import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSession,
  listSessions,
  readSessionMetadata,
  sessionDir,
} from "@invisible-assistant/overlay-core/session-store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MeetingThread } from "@shared/types";
import { MEETING_THREAD_FILENAME, MeetingThreadStore } from "./meeting-thread-store";

let root: string;
let threadsRoot: string;
let sessionsRoot: string;
let running: string | null;
let store: MeetingThreadStore;
let ids: number;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "meeting-threads-"));
  threadsRoot = join(root, "meeting-threads");
  sessionsRoot = join(root, "sessions");
  running = null;
  ids = 0;
  store = new MeetingThreadStore({
    threadsRoot,
    sessionsRoot,
    currentSessionId: () => running,
    now: () => 1000 + ids,
    newId: () => `id${(ids += 1)}`,
  });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function createThread(name: string): Promise<MeetingThread> {
  const result = await store.create({ name, defaultProfileSlug: "sales" });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe("MeetingThreadStore — threads", () => {
  it("creates a thread with only a name, and lists it after a restart", async () => {
    const thread = await createThread("  Acme renewal ");
    expect(thread).toMatchObject({
      name: "Acme renewal",
      defaultProfileSlug: "sales",
      preparation: "",
      commitments: [],
      decisions: [],
      proposals: [],
    });
    const reopened = new MeetingThreadStore({
      threadsRoot,
      sessionsRoot,
      currentSessionId: () => null,
    });
    expect(await reopened.list()).toEqual([thread]);
  });

  it("refuses a thread without a name", async () => {
    const result = await store.create({ name: "   ", defaultProfileSlug: null });
    expect(result).toMatchObject({ ok: false, error: { kind: "invalid" } });
    expect(await store.list()).toEqual([]);
  });

  it("renames, and keeps the preparation draft across a restart", async () => {
    const thread = await createThread("Acme");
    await store.edit(thread.id, { type: "rename", name: "Acme renewal" });
    await store.edit(thread.id, { type: "set-preparation", text: "Ask about the budget" });
    expect(await store.get(thread.id)).toMatchObject({
      name: "Acme renewal",
      preparation: "Ask about the budget",
    });
  });

  it("resolves a commitment with a timestamp, and Undo reopens it", async () => {
    const thread = await createThread("Acme");
    const added = await store.edit(thread.id, {
      type: "add-item",
      kind: "commitment",
      text: "Send the proposal",
      sourceSessionId: null,
    });
    if (!added.ok) throw new Error("add failed");
    const itemId = added.value.commitments[0]!.id;

    const resolved = await store.edit(thread.id, { type: "resolve-commitment", itemId });
    expect(resolved.ok && resolved.value.commitments[0]).toMatchObject({
      status: "resolved",
      resolvedAt: expect.any(Number),
    });

    const reopened = await store.edit(thread.id, { type: "reopen-commitment", itemId });
    expect(reopened.ok && reopened.value.commitments[0]).toEqual({
      id: itemId,
      text: "Send the proposal",
      sourceSessionId: null,
      createdAt: expect.any(Number),
      status: "open",
    });
  });

  it("turns a proposal into a decision only when accepted; dismissing removes only the proposal", async () => {
    const thread = await createThread("Acme");
    await store.edit(thread.id, {
      type: "add-item",
      kind: "proposal",
      text: "A two-year term is on the table",
      sourceSessionId: null,
    });
    const withTwo = await store.edit(thread.id, {
      type: "add-item",
      kind: "proposal",
      text: "Pilot until March",
      sourceSessionId: null,
    });
    if (!withTwo.ok) throw new Error("add failed");
    const [first, second] = withTwo.value.proposals;
    expect(withTwo.value.decisions).toEqual([]);

    const accepted = await store.edit(thread.id, { type: "accept-proposal", itemId: first!.id });
    expect(accepted.ok && accepted.value.decisions).toEqual([
      expect.objectContaining({ text: "A two-year term is on the table", origin: "proposal" }),
    ]);
    const dismissed = await store.edit(thread.id, { type: "dismiss-proposal", itemId: second!.id });
    expect(dismissed.ok && dismissed.value.proposals).toEqual([]);
    expect(dismissed.ok && dismissed.value.decisions).toHaveLength(1);
  });

  it("reports an unknown thread or item instead of throwing", async () => {
    expect(await store.edit("t-missing", { type: "rename", name: "x" })).toMatchObject({
      ok: false,
      error: { kind: "not-found" },
    });
    const thread = await createThread("Acme");
    expect(
      await store.edit(thread.id, { type: "resolve-commitment", itemId: "nope" }),
    ).toMatchObject({ ok: false, error: { kind: "not-found" } });
  });

  it("skips a corrupt thread file and one whose id does not match its folder", async () => {
    const thread = await createThread("Acme");
    await mkdir(join(threadsRoot, "t-broken"), { recursive: true });
    await writeFile(join(threadsRoot, "t-broken", MEETING_THREAD_FILENAME), "{not json");
    await mkdir(join(threadsRoot, "t-copy"), { recursive: true });
    await writeFile(
      join(threadsRoot, "t-copy", MEETING_THREAD_FILENAME),
      await readFile(join(threadsRoot, thread.id, MEETING_THREAD_FILENAME), "utf8"),
    );
    expect((await store.list()).map((item) => item.id)).toEqual([thread.id]);
  });

  it("serialises quick edits so none is lost", async () => {
    const thread = await createThread("Acme");
    await Promise.all(
      ["a", "b", "c", "d"].map((text) =>
        store.edit(thread.id, {
          type: "add-item",
          kind: "commitment",
          text,
          sourceSessionId: null,
        }),
      ),
    );
    expect((await store.get(thread.id))?.commitments.map((item) => item.text)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });
});

describe("MeetingThreadStore — session membership", () => {
  it("reads every session stored before threads existed as not in a thread", async () => {
    const legacy = await createSession(sessionsRoot, { profileSlug: "sales" });
    const before = await readFile(
      join(sessionDir(sessionsRoot, legacy.sessionId), "session.json"),
      "utf8",
    );
    await createThread("Acme");
    const [listed] = await listSessions(sessionsRoot);
    expect(listed?.threadId ?? null).toBeNull();
    expect(
      await readFile(join(sessionDir(sessionsRoot, legacy.sessionId), "session.json"), "utf8"),
    ).toBe(before);
  });

  it("assigns a call to a thread, moves it, and takes it out, keeping its date and profile", async () => {
    const acme = await createThread("Acme");
    const beacon = await createThread("Beacon");
    const { sessionId, metadata } = await createSession(sessionsRoot, {
      profileSlug: "sales",
      startedAt: 42,
    });

    expect(await store.assignSession(sessionId, acme.id)).toMatchObject({
      ok: true,
      value: { threadId: acme.id, startedAt: 42, profileSlug: "sales" },
    });
    expect(await store.assignSession(sessionId, beacon.id)).toMatchObject({
      ok: true,
      value: { threadId: beacon.id },
    });
    const removed = await store.assignSession(sessionId, null);
    expect(removed).toEqual({ ok: true, value: metadata });
  });

  it("refuses an unknown thread or session", async () => {
    const { sessionId } = await createSession(sessionsRoot, { profileSlug: "sales" });
    expect(await store.assignSession(sessionId, "t-missing")).toMatchObject({
      ok: false,
      error: { kind: "not-found" },
    });
    const acme = await createThread("Acme");
    expect(await store.assignSession("nope", acme.id)).toMatchObject({
      ok: false,
      error: { kind: "not-found" },
    });
  });

  it("refuses to move the running call", async () => {
    const acme = await createThread("Acme");
    const { sessionId } = await createSession(sessionsRoot, { profileSlug: "sales" });
    running = sessionId;
    expect(await store.assignSession(sessionId, acme.id)).toMatchObject({
      ok: false,
      error: { kind: "session-active" },
    });
    expect((await readSessionMetadata(sessionsRoot, sessionId))?.threadId).toBeUndefined();
  });

  it("keeps a call in its thread while that thread's memory cites it", async () => {
    const acme = await createThread("Acme");
    const { sessionId } = await createSession(sessionsRoot, { profileSlug: "sales" });
    await store.assignSession(sessionId, acme.id);
    await store.edit(acme.id, {
      type: "add-item",
      kind: "decision",
      text: "Pilot extended",
      sourceSessionId: sessionId,
    });
    expect(await store.assignSession(sessionId, null)).toMatchObject({
      ok: false,
      error: { kind: "has-memory" },
    });
    expect((await readSessionMetadata(sessionsRoot, sessionId))?.threadId).toBe(acme.id);
  });
});

describe("MeetingThreadStore — preparation hand-over", () => {
  it("reads the draft without clearing it, then clears it only if unchanged", async () => {
    const acme = await createThread("Acme");
    await store.edit(acme.id, { type: "set-preparation", text: "Budget" });
    expect(await store.readPreparation(acme.id)).toBe("Budget");
    expect((await store.get(acme.id))?.preparation).toBe("Budget");

    await store.edit(acme.id, { type: "set-preparation", text: "Budget and timeline" });
    expect(await store.clearPreparation(acme.id, "Budget")).toBe(false);
    expect((await store.get(acme.id))?.preparation).toBe("Budget and timeline");

    expect(await store.clearPreparation(acme.id, "Budget and timeline")).toBe(true);
    expect((await store.get(acme.id))?.preparation).toBe("");
  });

  it("answers null for a thread that does not exist", async () => {
    expect(await store.readPreparation("t-missing")).toBeNull();
  });
});

describe("MeetingThreadStore — profile default threads", () => {
  it("sets and clears a profile's default thread, and drops one whose thread is gone", async () => {
    const acme = await createThread("Acme");
    expect(await store.setProfileDefault("sales", acme.id)).toEqual({
      ok: true,
      value: { sales: acme.id },
    });
    expect(await store.getProfileDefaults()).toEqual({ sales: acme.id });
    await rm(join(threadsRoot, acme.id), { recursive: true });
    expect(await store.getProfileDefaults()).toEqual({});

    const beacon = await createThread("Beacon");
    await store.setProfileDefault("sales", beacon.id);
    expect(await store.setProfileDefault("sales", null)).toEqual({ ok: true, value: {} });
  });

  it("refuses a default thread that does not exist", async () => {
    expect(await store.setProfileDefault("sales", "t-missing")).toMatchObject({
      ok: false,
      error: { kind: "not-found" },
    });
  });
});
