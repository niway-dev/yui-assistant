import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMeeting, deleteMeeting, listMeetings, readMeeting, renameMeeting } from "./meetings";
import {
  appendSessionEvent,
  assignSessionsToMeeting,
  closeSession,
  createSession,
  listSessions,
  readSessionMetadata,
  sessionDir,
  writeSessionDigest,
} from "./session-store";

let base: string;
let meetingsRoot: string;
let sessionsRoot: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "overlay-core-meetings-"));
  meetingsRoot = join(base, "meetings");
  sessionsRoot = join(base, "sessions");
  await mkdir(sessionsRoot, { recursive: true });
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

async function newSession(id: string, startedAt = 1000) {
  return createSession(sessionsRoot, { profileSlug: "general", startedAt, sessionId: id });
}

async function snapshot(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of (await readdir(dir)).sort())
    out[name] = await readFile(join(dir, name), "utf8");
  return out;
}

describe("create / list / rename", () => {
  it("round-trips a created meeting through list and read", async () => {
    const created = await createMeeting(meetingsRoot, { name: "  Acme Deal  ", createdAt: 5 });
    expect(created).toMatchObject({ slug: "acme-deal", name: "Acme Deal", createdAt: 5 });
    expect(await readMeeting(meetingsRoot, "acme-deal")).toEqual(created);
    expect((await listMeetings(meetingsRoot)).map((m) => m.slug)).toEqual(["acme-deal"]);
  });

  it("lists oldest first and returns [] when the root does not exist", async () => {
    expect(await listMeetings(meetingsRoot)).toEqual([]);
    await createMeeting(meetingsRoot, { name: "B", createdAt: 2 });
    await createMeeting(meetingsRoot, { name: "A", createdAt: 1 });
    expect((await listMeetings(meetingsRoot)).map((m) => m.slug)).toEqual(["a", "b"]);
  });

  it("gives two meetings with the same name distinct slugs instead of overwriting", async () => {
    const a = await createMeeting(meetingsRoot, { name: "Weekly" });
    const b = await createMeeting(meetingsRoot, { name: "Weekly" });
    expect(a.slug).toBe("weekly");
    expect(b.slug).toBe("weekly-2");
    expect(await listMeetings(meetingsRoot)).toHaveLength(2);
  });

  it("rejects empty, whitespace, over-long and unsluggable names", async () => {
    await expect(createMeeting(meetingsRoot, { name: "   " })).rejects.toThrow(/empty/);
    await expect(createMeeting(meetingsRoot, { name: "x".repeat(121) })).rejects.toThrow(/at most/);
    await expect(createMeeting(meetingsRoot, { name: "!!!" })).rejects.toThrow(/slug/);
    await expect(createMeeting(meetingsRoot, { name: "a\nb" })).rejects.toThrow(/control/);
  });

  it("rename keeps the slug and createdAt, and an unknown frontmatter key survives it", async () => {
    const created = await createMeeting(meetingsRoot, { name: "Old", createdAt: 7 });
    const path = join(meetingsRoot, "old", "meeting.md");
    const raw = await readFile(path, "utf8");
    await writeFile(path, raw.replace("---\n", "---\ncolor: blue\n"));
    const renamed = await renameMeeting(meetingsRoot, created.slug, "New name");
    expect(renamed).toMatchObject({ slug: "old", name: "New name", createdAt: 7 });
    const after = await readFile(path, "utf8");
    expect(after).toContain("color: blue");
    expect(after).toContain("createdAt: 7");
    await expect(renameMeeting(meetingsRoot, "old", " ")).rejects.toThrow(/empty/);
    await expect(renameMeeting(meetingsRoot, "missing", "X")).rejects.toThrow(/no meeting/);
  });
});

describe("session membership", () => {
  it("reads an old session.json without meetingSlug as not in a thread", async () => {
    await newSession("s1");
    expect((await readSessionMetadata(sessionsRoot, "s1"))?.meetingSlug).toBeUndefined();
    const m = (await listSessions(sessionsRoot))[0]!;
    expect(m.meetingSlug ?? null).toBeNull();
  });

  it("F2: a session moved from meeting A to B is only in B, and null leaves it in none", async () => {
    await createMeeting(meetingsRoot, { name: "A" });
    await createMeeting(meetingsRoot, { name: "B" });
    await newSession("s1");
    await newSession("s2", 2000);

    await assignSessionsToMeeting(sessionsRoot, meetingsRoot, ["s1", "s2"], "a");
    await assignSessionsToMeeting(sessionsRoot, meetingsRoot, ["s1"], "b");
    const inSlug = async (slug: string) =>
      (await listSessions(sessionsRoot))
        .filter((s) => s.meetingSlug === slug)
        .map((s) => s.sessionId);
    expect(await inSlug("a")).toEqual(["s2"]);
    expect(await inSlug("b")).toEqual(["s1"]);

    await assignSessionsToMeeting(sessionsRoot, meetingsRoot, ["s1"], null);
    expect(await inSlug("b")).toEqual([]);
    const s1 = await readSessionMetadata(sessionsRoot, "s1");
    expect(s1?.meetingSlug).toBeNull();
    expect(await listSessions(sessionsRoot)).toHaveLength(2); // never lost from the store
  });

  it("other session fields survive assignment", async () => {
    await createMeeting(meetingsRoot, { name: "A" });
    await createSession(sessionsRoot, {
      profileSlug: "p",
      startedAt: 9,
      sessionId: "s1",
      settings: { x: 1 },
    });
    await closeSession(sessionsRoot, "s1", 20);
    await assignSessionsToMeeting(sessionsRoot, meetingsRoot, ["s1"], "a");
    expect(await readSessionMetadata(sessionsRoot, "s1")).toMatchObject({
      profileSlug: "p",
      startedAt: 9,
      endedAt: 20,
      settings: { x: 1 },
      meetingSlug: "a",
      digest: { status: "pending" },
    });
  });

  it("refuses an unknown meeting or session without changing anything", async () => {
    await newSession("s1");
    await expect(
      assignSessionsToMeeting(sessionsRoot, meetingsRoot, ["s1"], "ghost"),
    ).rejects.toThrow(/no meeting/);
    await createMeeting(meetingsRoot, { name: "A" });
    await expect(
      assignSessionsToMeeting(sessionsRoot, meetingsRoot, ["s1", "nope"], "a"),
    ).rejects.toThrow(/no session/);
    expect((await readSessionMetadata(sessionsRoot, "s1"))?.meetingSlug).toBeUndefined();
  });
});

describe("deleteMeeting", () => {
  it("F1: deleting a meeting leaves every session file byte-identical and unassigns its sessions", async () => {
    await createMeeting(meetingsRoot, { name: "Doomed" });
    await createMeeting(meetingsRoot, { name: "Other" });
    await newSession("s1");
    await newSession("s2", 2000);
    await newSession("s3", 3000);
    await appendSessionEvent(sessionsRoot, "s1", {
      t: 1500,
      kind: "speech",
      speaker: "them",
      text: "let's begin",
    });
    await closeSession(sessionsRoot, "s1", 50);
    await writeSessionDigest(sessionsRoot, "s1", "# digest\n");
    await assignSessionsToMeeting(sessionsRoot, meetingsRoot, ["s1", "s2"], "doomed");
    await assignSessionsToMeeting(sessionsRoot, meetingsRoot, ["s3"], "other");

    const before = await snapshot(sessionDir(sessionsRoot, "s1"));
    expect(Object.keys(before)).toEqual(expect.arrayContaining(["transcript.md", "digest.md"]));

    const result = await deleteMeeting(meetingsRoot, sessionsRoot, "doomed", { confirmed: true });
    expect(result.unassignedSessionIds.sort()).toEqual(["s1", "s2"]);

    const after = await snapshot(sessionDir(sessionsRoot, "s1"));
    for (const name of Object.keys(before)) {
      if (name === "session.json") continue;
      expect(after[name]).toBe(before[name]);
    }
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    expect(JSON.parse(after["session.json"]!)).toMatchObject({
      ...JSON.parse(before["session.json"]!),
      meetingSlug: null,
    });

    expect(await readMeeting(meetingsRoot, "doomed")).toBeNull();
    expect(await readMeeting(meetingsRoot, "other")).not.toBeNull();
    expect((await readSessionMetadata(sessionsRoot, "s2"))?.meetingSlug).toBeNull();
    expect((await readSessionMetadata(sessionsRoot, "s3"))?.meetingSlug).toBe("other");
    expect(await listSessions(sessionsRoot)).toHaveLength(3);
  });

  it("requires confirmed: true and an existing meeting", async () => {
    await createMeeting(meetingsRoot, { name: "A" });
    await expect(
      deleteMeeting(meetingsRoot, sessionsRoot, "a", { confirmed: false }),
    ).rejects.toThrow(/confirm/);
    await expect(
      deleteMeeting(meetingsRoot, sessionsRoot, "zzz", { confirmed: true }),
    ).rejects.toThrow(/no meeting/);
    expect(await readMeeting(meetingsRoot, "a")).not.toBeNull();
  });
});

describe("path traversal", () => {
  const badSlugs = ["..", "../x", "a/b", "a\\b", "/etc", "C:\\x", "", ".", "A", "a b", "a..b"];

  it("F4: bad slugs are rejected by every meeting entry point and nothing outside the root is touched", async () => {
    const victim = join(base, "victim");
    await mkdir(victim);
    await writeFile(join(victim, "meeting.md"), "---\nname: x\n---\n");
    await newSession("s1");
    for (const slug of badSlugs) {
      await expect(readMeeting(meetingsRoot, slug)).rejects.toThrow(/invalid meeting slug/);
      await expect(renameMeeting(meetingsRoot, slug, "N")).rejects.toThrow(/invalid meeting slug/);
      await expect(
        deleteMeeting(meetingsRoot, sessionsRoot, slug, { confirmed: true }),
      ).rejects.toThrow(/invalid meeting slug/);
      await expect(
        assignSessionsToMeeting(sessionsRoot, meetingsRoot, ["s1"], slug),
      ).rejects.toThrow(/invalid meeting slug/);
    }
    expect(await readFile(join(victim, "meeting.md"), "utf8")).toBe("---\nname: x\n---\n");
    expect((await readSessionMetadata(sessionsRoot, "s1"))?.meetingSlug).toBeUndefined();
  });

  it("F4: bad session ids are rejected and no outside session.json is modified", async () => {
    await createMeeting(meetingsRoot, { name: "A" });
    const outside = join(base, "outside");
    await mkdir(outside);
    const outsideJson = JSON.stringify({
      sessionId: "outside",
      profileSlug: "p",
      startedAt: 1,
      endedAt: null,
      digest: { status: "not-started", attempts: 0 },
    });
    await writeFile(join(outside, "session.json"), outsideJson);
    for (const id of ["../outside", "..", "a/b", "a\\b", join(base, "outside"), "", "."]) {
      await expect(assignSessionsToMeeting(sessionsRoot, meetingsRoot, [id], "a")).rejects.toThrow(
        /invalid session id/,
      );
    }
    expect(await readFile(join(outside, "session.json"), "utf8")).toBe(outsideJson);
  });
});
