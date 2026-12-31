import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseHistoryEntries } from "./digest";
import { buildProfileHistoryEntries, rebuildProfileHistoryFromSessions } from "./history-rebuild";
import { createProfile, readHistory, writeHistory } from "./profile";
import {
  appendSessionEvent,
  closeSession,
  createSession,
  updateSessionMetadata,
  writeSessionDigest,
} from "./session-store";

let profilesRoot: string;
let sessionsRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "overlay-core-history-profiles-"));
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-core-history-sessions-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
  await rm(sessionsRoot, { recursive: true, force: true });
});

async function addSession(options: {
  sessionId: string;
  profileSlug?: string;
  startedAt: number;
  digest?: string | null;
  status?: "complete" | "pending" | "failed" | "refused";
}): Promise<void> {
  const profileSlug = options.profileSlug ?? "interview";
  const status = options.status ?? "complete";
  await createSession(sessionsRoot, {
    profileSlug,
    sessionId: options.sessionId,
    startedAt: options.startedAt,
  });
  await appendSessionEvent(sessionsRoot, options.sessionId, {
    t: options.startedAt + 1,
    kind: "speech",
    speaker: "them",
    text: "hello",
  });
  await closeSession(sessionsRoot, options.sessionId, options.startedAt + 10);
  if (options.digest != null) {
    await writeSessionDigest(sessionsRoot, options.sessionId, options.digest);
  }
  await updateSessionMetadata(sessionsRoot, options.sessionId, (current) => ({
    ...current,
    digest: {
      status,
      attempts: status === "pending" ? 0 : 1,
      ...(status === "complete" ? { completedAt: options.startedAt + 20 } : {}),
    },
  }));
}

describe("history rebuild", () => {
  it("orders deterministically by startedAt then sessionId and includes only completed digests of the profile", async () => {
    await createProfile(profilesRoot, { name: "Interview" });
    await addSession({ sessionId: "b-session", startedAt: 1000, digest: "digest b" });
    await addSession({ sessionId: "a-session", startedAt: 1000, digest: "digest a" });
    await addSession({ sessionId: "c-session", startedAt: 2000, digest: "digest c" });
    await addSession({ sessionId: "d-pending", startedAt: 3000, status: "pending" });
    await addSession({
      sessionId: "e-refused",
      startedAt: 4000,
      digest: "must not appear",
      status: "refused",
    });
    await addSession({
      sessionId: "other-profile",
      profileSlug: "meeting",
      startedAt: 500,
      digest: "other profile digest",
    });

    const first = await rebuildProfileHistoryFromSessions({
      sessionsRoot,
      profilesRoot,
      profileSlug: "interview",
    });
    expect(first).toEqual({ entries: 3, changed: true });
    const history = await readHistory(profilesRoot, "interview");
    const entries = parseHistoryEntries(history.content);
    expect(entries.map((entry) => entry.text)).toEqual(["digest a", "digest b", "digest c"]);
    expect(entries.map((entry) => entry.at)).toEqual([1000, 1000, 2000]);
    expect(history.content).not.toContain("must not appear");
    expect(history.content).not.toContain("other profile digest");

    const again = await rebuildProfileHistoryFromSessions({
      sessionsRoot,
      profilesRoot,
      profileSlug: "interview",
    });
    expect(again).toEqual({ entries: 3, changed: false });
    expect((await readHistory(profilesRoot, "interview")).content).toBe(history.content);
  });

  it("replaces duplicated legacy entries and respects maxEntries trim", async () => {
    await createProfile(profilesRoot, { name: "Interview" });
    await addSession({ sessionId: "s1", startedAt: 1000, digest: "one" });
    await addSession({ sessionId: "s2", startedAt: 2000, digest: "two" });
    await addSession({ sessionId: "s3", startedAt: 3000, digest: "three" });

    const duplicated = `## ${new Date(1000).toISOString()}\n\nlegacy duplicate\n\n## ${new Date(1000).toISOString()}\n\nlegacy duplicate\n`;
    const existing = await readHistory(profilesRoot, "interview");
    await writeHistory(profilesRoot, "interview", duplicated, existing.revision);
    const rebuilt = await rebuildProfileHistoryFromSessions({
      sessionsRoot,
      profilesRoot,
      profileSlug: "interview",
      maxEntries: 2,
    });
    expect(rebuilt).toEqual({ entries: 2, changed: true });
    const entries = parseHistoryEntries((await readHistory(profilesRoot, "interview")).content);
    expect(entries.map((entry) => entry.text)).toEqual(["two", "three"]);
  });

  it("builds identical entries from the same sessions in any input order", () => {
    const sources = [
      {
        metadata: {
          sessionId: "b",
          profileSlug: "interview",
          startedAt: 10,
          endedAt: 20,
          digest: { status: "complete" as const, attempts: 1, completedAt: 30 },
        },
        digest: "B",
      },
      {
        metadata: {
          sessionId: "a",
          profileSlug: "interview",
          startedAt: 10,
          endedAt: 20,
          digest: { status: "complete" as const, attempts: 1, completedAt: 30 },
        },
        digest: "A",
      },
    ];
    const forward = buildProfileHistoryEntries({ profileSlug: "interview", sessions: sources });
    const reverse = buildProfileHistoryEntries({
      profileSlug: "interview",
      sessions: [...sources].reverse(),
    });
    expect(forward).toEqual(reverse);
    expect(forward.map((entry) => entry.text)).toEqual(["A", "B"]);
  });
});
