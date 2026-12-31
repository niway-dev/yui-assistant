import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  canonicalVoiceId,
  emptySessionSpeakers,
  type SessionSpeakers,
} from "@invisible-assistant/overlay-core/speakers";
import { ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applySpeakerPatch, IPC_CHANNELS, type SpeakerSuggestionsRequest } from "@shared/types";
import {
  collectSpeakerSuggestions,
  SESSION_SPEAKERS_FILENAME,
  writeSessionSpeakersRefinement,
} from "../session/session-speakers-store";
import { registerSessionSpeakersIpc } from "./session-speakers.ipc";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
}));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  let handler: Handler | undefined;
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) handler = call[1] as Handler;
  }
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return handler({}, ...args) as Promise<T>;
}

let sessionsRoot: string;
const broadcast = vi.fn();

async function writeSessionMetadata(
  sessionId: string,
  options: { profileSlug?: string; startedAt?: number; meetingSlug?: string | null } = {},
): Promise<void> {
  await mkdir(join(sessionsRoot, sessionId), { recursive: true });
  await writeFile(
    join(sessionsRoot, sessionId, "session.json"),
    JSON.stringify({
      sessionId,
      profileSlug: options.profileSlug ?? "profile-a",
      startedAt: options.startedAt ?? 1000,
      endedAt: null,
      meetingSlug: options.meetingSlug ?? null,
      digest: { status: "complete", attempts: 1 },
    }),
  );
}

async function writeRawSpeakers(sessionId: string, content: unknown): Promise<void> {
  await mkdir(join(sessionsRoot, sessionId), { recursive: true });
  await writeFile(
    join(sessionsRoot, sessionId, SESSION_SPEAKERS_FILENAME),
    typeof content === "string" ? content : JSON.stringify(content),
  );
}

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-session-speakers-ipc-"));
  await writeSessionMetadata("s1");
  vi.mocked(ipcMain.handle).mockClear();
  broadcast.mockClear();
  registerSessionSpeakersIpc({ sessionsRoot, broadcast });
});

afterEach(async () => {
  await rm(sessionsRoot, { recursive: true, force: true });
});

const get = (id: unknown) => invoke<SessionSpeakers>(IPC_CHANNELS.sessionSpeakersGet, id);
const patch = (input: unknown) => invoke<SessionSpeakers>(IPC_CHANNELS.sessionSpeakersPatch, input);
const suggestions = (request: unknown) =>
  invoke<string[]>(IPC_CHANNELS.sessionSpeakerSuggestions, request);

describe("applySpeakerPatch", () => {
  it("is pure: never mutates the input sidecar", () => {
    const before = emptySessionSpeakers();
    const after = applySpeakerPatch(before, {
      op: "rename",
      voiceId: "them:1",
      name: "Ana",
    });
    expect(before).toEqual(emptySessionSpeakers());
    expect(after.labels).toEqual({ "them:1": { name: "Ana" } });
  });

  it("trims a rename, preserves colorIndex, and deletes with null or blank", () => {
    const seeded: SessionSpeakers = {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "Old", colorIndex: 3 } },
    };
    const renamed = applySpeakerPatch(seeded, {
      op: "rename",
      voiceId: "them:1",
      name: "  Ana  ",
    });
    expect(renamed.labels["them:1"]).toEqual({ name: "Ana", colorIndex: 3 });

    expect(
      applySpeakerPatch(renamed, { op: "rename", voiceId: "them:1", name: null }).labels,
    ).toEqual({});
    expect(
      applySpeakerPatch(renamed, { op: "rename", voiceId: "them:1", name: "   " }).labels,
    ).toEqual({});
  });

  it("rejects long names, control characters and invalid voice ids", () => {
    const speakers = emptySessionSpeakers();
    expect(() =>
      applySpeakerPatch(speakers, {
        op: "rename",
        voiceId: "them:1",
        name: "x".repeat(61),
      }),
    ).toThrow(/at most 60/);
    expect(() =>
      applySpeakerPatch(speakers, {
        op: "rename",
        voiceId: "them:1",
        name: "Ana\nQuispe",
      }),
    ).toThrow(/control characters/);
    expect(() =>
      applySpeakerPatch(speakers, {
        op: "rename",
        voiceId: "them:0" as never,
        name: "Ana",
      }),
    ).toThrow(/valid VoiceId/);
  });

  it("sets, overwrites and clears overrides with channel validation", () => {
    const speakers = emptySessionSpeakers();
    const overridden = applySpeakerPatch(speakers, {
      op: "override",
      key: "123:them",
      voiceId: "them:2",
    });
    expect(overridden.overrides).toEqual({ "123:them": "them:2" });

    expect(
      applySpeakerPatch(overridden, {
        op: "override",
        key: "123:them",
        voiceId: null,
      }).overrides,
    ).toEqual({});

    expect(() =>
      applySpeakerPatch(speakers, {
        op: "override",
        key: "123:them",
        voiceId: "me:1",
      }),
    ).toThrow(/channel/);
    expect(() =>
      applySpeakerPatch(speakers, {
        op: "override",
        key: "not-a-key",
        voiceId: "them:1",
      }),
    ).toThrow(/key/);
  });

  it("merges transitively and rejects self, cross-channel and cyclic merges", () => {
    const speakers = emptySessionSpeakers();
    const first = applySpeakerPatch(speakers, {
      op: "merge",
      from: "them:3",
      into: "them:2",
    });
    const second = applySpeakerPatch(first, {
      op: "merge",
      from: "them:2",
      into: "them:1",
    });
    expect(second.merges).toEqual({ "them:3": "them:2", "them:2": "them:1" });
    expect(canonicalVoiceId("them:3", second.merges)).toBe("them:1");

    expect(() =>
      applySpeakerPatch(second, { op: "merge", from: "them:1", into: "them:1" }),
    ).toThrow(/two different voices/);
    expect(() => applySpeakerPatch(second, { op: "merge", from: "them:1", into: "me:1" })).toThrow(
      /same channel/,
    );
    expect(() =>
      applySpeakerPatch(second, { op: "merge", from: "them:1", into: "them:3" }),
    ).toThrow(/cycle/);
  });

  it("unmerges one voice without touching other links", () => {
    const merged = applySpeakerPatch(emptySessionSpeakers(), {
      op: "merge",
      from: "them:2",
      into: "them:1",
    });
    const unmerged = applySpeakerPatch(merged, { op: "unmerge", voiceId: "them:2" });
    expect(unmerged.merges).toEqual({});
    expect(() => applySpeakerPatch(merged, { op: "unmerge", voiceId: "them:0" as never })).toThrow(
      /valid VoiceId/,
    );
  });
});

describe("session speakers IPC", () => {
  it("answers an empty sidecar for a call without speakers.json and writes nothing", async () => {
    expect(await get("s1")).toEqual(emptySessionSpeakers());
    expect(await readdir(join(sessionsRoot, "s1"))).toEqual(["session.json"]);
  });

  it("round-trips a rename through speakers.json, preserving colorIndex and broadcasting", async () => {
    await writeRawSpeakers("s1", {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "Old", colorIndex: 4 } },
    });
    const after = await patch({
      sessionId: "s1",
      op: "rename",
      voiceId: "them:1",
      name: " Ana ",
    });
    expect(after.labels).toEqual({ "them:1": { name: "Ana", colorIndex: 4 } });
    expect(await get("s1")).toEqual(after);
    const onDisk = JSON.parse(
      await readFile(join(sessionsRoot, "s1", SESSION_SPEAKERS_FILENAME), "utf8"),
    );
    expect(onDisk).toEqual(after);
    expect(broadcast).toHaveBeenCalledWith(IPC_CHANNELS.sessionSpeakersChanged, "s1");
    expect((await readdir(join(sessionsRoot, "s1"))).sort()).toEqual([
      "session.json",
      SESSION_SPEAKERS_FILENAME,
    ]);
  });

  it("serializes two concurrent patches on the same call", async () => {
    await Promise.all([
      patch({ sessionId: "s1", op: "rename", voiceId: "them:1", name: "Ana" }),
      patch({ sessionId: "s1", op: "rename", voiceId: "them:2", name: "Bob" }),
    ]);
    expect((await get("s1")).labels).toEqual({
      "them:1": { name: "Ana" },
      "them:2": { name: "Bob" },
    });
  });

  it("refuses a patch for a call that does not exist instead of creating its folder", async () => {
    await expect(
      patch({ sessionId: "missing", op: "rename", voiceId: "them:1", name: "Ana" }),
    ).rejects.toThrow("session:speakers-patch: no stored session missing");
  });

  it("refuses path traversal ids and malformed patch shapes", async () => {
    await expect(get("../etc")).rejects.toThrow(/valid session id/);
    await expect(
      patch({ sessionId: "../x", op: "rename", voiceId: "them:1", name: "Ana" }),
    ).rejects.toThrow(/valid session id/);
    await expect(patch(null)).rejects.toThrow(/expects a patch/);
    await expect(patch({ sessionId: "s1" })).rejects.toThrow(/unknown patch operation/);
    await expect(
      patch({ sessionId: "s1", op: "rename", voiceId: "nope", name: "Ana" }),
    ).rejects.toThrow(/valid VoiceId/);
  });

  it("reads a corrupt file as empty and drops only corrupt entries per map", async () => {
    await writeRawSpeakers("s1", "{not json");
    expect(await get("s1")).toEqual(emptySessionSpeakers());

    await writeRawSpeakers("s1", {
      version: 1,
      refined: {
        "10:them": "them:2",
        bad: "them:1",
        "11:me": "them:1",
        "12:them": "them:0",
      },
      overrides: {
        "10:them": "them:3",
        nope: "them:1",
        "11:them": "me:1",
      },
      merges: {
        "them:2": "them:1",
        "me:1": "them:1",
        "them:3": "them:0",
        "them:4": "them:4",
      },
      labels: {
        "them:1": { name: " Ana ", colorIndex: 2 },
        "them:2": { name: "" },
        "them:3": { name: "x".repeat(61) },
        bad: { name: "Zed" },
        "them:4": { name: "Bad\nName" },
        "them:5": { name: "Bob", colorIndex: "green" },
      },
      refinement: {
        status: "complete",
        coversParts: [0, 1, -1, "x"],
        attempts: 2,
        lastError: "boom",
        completedAt: 123,
        numSpeakersHint: { me: 2, them: null, bogus: 1 },
      },
    });

    expect(await get("s1")).toEqual({
      version: 1,
      refined: { "10:them": "them:2" },
      overrides: { "10:them": "them:3" },
      merges: { "them:2": "them:1" },
      labels: {
        "them:1": { name: "Ana", colorIndex: 2 },
        "them:5": { name: "Bob" },
      },
      refinement: {
        status: "complete",
        coversParts: [0, 1],
        attempts: 2,
        lastError: "boom",
        completedAt: 123,
        numSpeakersHint: { me: 2, them: null },
      },
    });
  });

  it("writeSessionSpeakersRefinement updates only refined/refinement and preserves human edits", async () => {
    const seeded: SessionSpeakers = {
      ...emptySessionSpeakers(),
      overrides: { "5:them": "them:2" },
      merges: { "them:3": "them:1" },
      labels: { "them:1": { name: "Ana" } },
    };
    await writeRawSpeakers("s1", seeded);
    await writeFile(join(sessionsRoot, "s1", "events.jsonl"), "original\n");

    const next = await writeSessionSpeakersRefinement(sessionsRoot, "s1", {
      refined: { "5:them": "them:2" },
      refinement: {
        status: "complete",
        coversParts: [0],
        attempts: 1,
        completedAt: 999,
      },
    });

    expect(next).toEqual({
      ...seeded,
      refined: { "5:them": "them:2" },
      refinement: {
        status: "complete",
        coversParts: [0],
        attempts: 1,
        completedAt: 999,
      },
    });
    expect(await readFile(join(sessionsRoot, "s1", "events.jsonl"), "utf8")).toBe("original\n");
    expect((await readdir(join(sessionsRoot, "s1"))).sort()).toEqual([
      "events.jsonl",
      "session.json",
      SESSION_SPEAKERS_FILENAME,
    ]);
  });

  it("preserves both updates when a patch and a refinement write run concurrently", async () => {
    await Promise.all([
      patch({ sessionId: "s1", op: "rename", voiceId: "them:1", name: "Ana" }),
      writeSessionSpeakersRefinement(sessionsRoot, "s1", {
        refined: { "5:them": "them:1" },
        refinement: {
          status: "complete",
          coversParts: [0],
          attempts: 1,
          completedAt: 999,
        },
      }),
    ]);
    const stored = await get("s1");
    expect(stored.labels).toEqual({ "them:1": { name: "Ana" } });
    expect(stored.refined).toEqual({ "5:them": "them:1" });
    expect(stored.refinement).toEqual({
      status: "complete",
      coversParts: [0],
      attempts: 1,
      completedAt: 999,
    });
  });

  it("refinement write on a deleted call returns cleanly without recreating its folder", async () => {
    await rm(join(sessionsRoot, "s1"), { recursive: true, force: true });
    const result = await writeSessionSpeakersRefinement(sessionsRoot, "s1", {
      refined: { "5:them": "them:1" },
      refinement: {
        status: "failed",
        coversParts: [0],
        attempts: 1,
        lastError: "call deleted",
      },
    });
    expect(result.refined).toEqual({ "5:them": "them:1" });
    expect(result.refinement.status).toBe("failed");
    await expect(readdir(join(sessionsRoot, "s1"))).rejects.toThrow(/ENOENT/);
  });
});

describe("collectSpeakerSuggestions", () => {
  it("requires a non-empty profileSlug", async () => {
    await expect(suggestions({ profileSlug: "" })).rejects.toThrow(/profileSlug is required/);
    await expect(suggestions({ profileSlug: "   " })).rejects.toThrow(/profileSlug is required/);
    await expect(suggestions(null)).rejects.toThrow(/expects a request/);
    await expect(collectSpeakerSuggestions(sessionsRoot, { profileSlug: "" })).rejects.toThrow(
      /profileSlug is required/,
    );
  });

  it("ranks Thread matches first, deduplicates case-insensitively and keeps first casing", async () => {
    await writeSessionMetadata("thread-old", {
      profileSlug: "profile-a",
      startedAt: 100,
      meetingSlug: "thread-1",
    });
    await writeRawSpeakers("thread-old", {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "Alice" } },
    });
    await writeSessionMetadata("thread-new", {
      profileSlug: "profile-b",
      startedAt: 300,
      meetingSlug: "thread-1",
    });
    await writeRawSpeakers("thread-new", {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "ALICE" }, "them:2": { name: "Bob" } },
    });
    await writeSessionMetadata("profile-new", {
      profileSlug: "profile-a",
      startedAt: 400,
      meetingSlug: null,
    });
    await writeRawSpeakers("profile-new", {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "bob" }, "them:2": { name: "Cara" } },
    });
    await writeSessionMetadata("unrelated", { profileSlug: "profile-z", startedAt: 500 });
    await writeRawSpeakers("unrelated", {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "Zoe" } },
    });

    expect(await suggestions({ profileSlug: "profile-a", meetingSlug: "thread-1" })).toEqual([
      "ALICE",
      "Bob",
      "Cara",
    ]);
  });

  it("caps at 20 unique names", async () => {
    await writeRawSpeakers("s1", {
      ...emptySessionSpeakers(),
      labels: Object.fromEntries(
        Array.from({ length: 25 }, (_, index) => [
          `them:${index + 1}`,
          { name: `Person ${index + 1}` },
        ]),
      ),
    });
    const names = await collectSpeakerSuggestions(sessionsRoot, { profileSlug: "profile-a" });
    expect(names).toHaveLength(20);
    expect(names[0]).toBe("Person 1");
    expect(names[19]).toBe("Person 20");
  });

  it("scans only the 30 most recent matching calls", async () => {
    for (let index = 0; index < 32; index += 1) {
      const sessionId = `call-${index}`;
      await writeSessionMetadata(sessionId, {
        profileSlug: "profile-a",
        startedAt: 1000 + index,
      });
      if (index === 31) {
        await writeRawSpeakers(sessionId, {
          ...emptySessionSpeakers(),
          labels: { "them:1": { name: "Newest" } },
        });
      } else if (index === 2) {
        await writeRawSpeakers(sessionId, {
          ...emptySessionSpeakers(),
          labels: { "them:1": { name: "LastIncluded" } },
        });
      } else if (index === 1 || index === 0) {
        await writeRawSpeakers(sessionId, {
          ...emptySessionSpeakers(),
          labels: { "them:1": { name: `TooOld ${index}` } },
        });
      }
    }
    const request: SpeakerSuggestionsRequest = { profileSlug: "profile-a" };
    expect(await collectSpeakerSuggestions(sessionsRoot, request)).toEqual([
      "Newest",
      "LastIncluded",
    ]);
  });
});
