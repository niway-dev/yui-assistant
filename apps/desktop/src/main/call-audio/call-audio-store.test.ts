import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CallAudioBeginPartInput, CallAudioManifest } from "@shared/types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCallAudioStore, retentionExpired, type CallAudioStore } from "./call-audio-store";

const DAY = 86_400_000;
let root: string;
let store: CallAudioStore;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "call-audio-store-"));
  store = createCallAudioStore(root);
});

afterEach(async () => {
  await store.closeAll();
  await rm(root, { recursive: true, force: true });
});

/** A session folder as `session-store.ts` writes it: only `endedAt` matters here. */
async function seedSession(id: string, endedAt: number | null): Promise<void> {
  await mkdir(join(root, id), { recursive: true });
  await writeFile(
    join(root, id, "session.json"),
    JSON.stringify({ sessionId: id, startedAt: 1, endedAt }),
  );
}

function begin(sessionId: string): CallAudioBeginPartInput {
  return {
    sessionId,
    startedAt: 1_000,
    sampleRate: 16_000,
    bitrate: 32_000,
    tracks: [
      { track: "me", source: "mic", device: "Mic" },
      { track: "them", source: "system", device: null },
    ],
  };
}

const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);

async function recordComplete(sessionId: string): Promise<void> {
  const { partIndex } = await store.beginPart(begin(sessionId));
  await store.write({ sessionId, partIndex, file: "audio", position: null, bytes: bytes(1, 2) });
  await store.write({ sessionId, partIndex, file: "peaks", position: null, bytes: bytes(5, 6) });
  await store.endPart({ sessionId, partIndex, durationMs: 20, gaps: [] });
}

describe("call audio store", () => {
  it("round-trips a part: begin writes a recording manifest, end completes it with duration, gaps and size", async () => {
    await seedSession("s1", null);
    const { partIndex } = await store.beginPart(begin("s1"));
    expect(partIndex).toBe(0);
    expect((await store.readManifest("s1"))?.status).toBe("recording");

    await store.write({
      sessionId: "s1",
      partIndex,
      file: "audio",
      position: null,
      bytes: bytes(1, 2, 3),
    });
    await store.write({
      sessionId: "s1",
      partIndex,
      file: "audio",
      position: null,
      bytes: bytes(4),
    });
    await store.write({
      sessionId: "s1",
      partIndex,
      file: "peaks",
      position: null,
      bytes: bytes(9, 9),
    });
    const gaps = [{ track: null, startMs: 100, endMs: 900, reason: "paused" as const }];
    await store.endPart({ sessionId: "s1", partIndex, durationMs: 1_000, gaps });

    const manifest = (await store.readManifest("s1")) as CallAudioManifest;
    expect(manifest).toMatchObject({
      version: 1,
      status: "complete",
      codec: "opus",
      sampleRate: 16_000,
    });
    expect(manifest.parts[0]).toMatchObject({
      index: 0,
      durationMs: 1_000,
      gaps,
      bytes: 6,
      audioBytes: 4,
      peaksBytes: 2,
    });
    const audio = await readFile(join(root, "s1", "audio", "part-1", "audio.mka"));
    expect([...audio]).toEqual([1, 2, 3, 4]);
  });

  it("writes at the given position, so a muxer patching its header lands on the right bytes", async () => {
    await seedSession("s1", null);
    const { partIndex } = await store.beginPart(begin("s1"));
    await store.write({
      sessionId: "s1",
      partIndex,
      file: "audio",
      position: null,
      bytes: bytes(1, 1, 1, 1),
    });
    await store.write({
      sessionId: "s1",
      partIndex,
      file: "audio",
      position: 1,
      bytes: bytes(7, 8),
    });
    // Append continues at the end of the file, not after the patch.
    await store.write({
      sessionId: "s1",
      partIndex,
      file: "audio",
      position: null,
      bytes: bytes(2),
    });
    await store.endPart({ sessionId: "s1", partIndex, durationMs: 20, gaps: [] });

    const audio = await readFile(join(root, "s1", "audio", "part-1", "audio.mka"));
    expect([...audio]).toEqual([1, 7, 8, 1, 2]);
  });

  it("returns fewer bytes at the end of a file and none past it, instead of failing the replay", async () => {
    await seedSession("s1", null);
    await recordComplete("s1");
    const read = (offset: number, length: number) =>
      store.readRange({ sessionId: "s1", partIndex: 0, file: "audio", offset, length });

    expect([...(await read(0, 10))]).toEqual([1, 2]);
    expect([...(await read(1, 1))]).toEqual([2]);
    expect((await read(50, 10)).byteLength).toBe(0);
  });

  it("reads nothing for a call that never saved audio", async () => {
    await seedSession("s1", null);
    expect(await store.readManifest("s1")).toBeNull();
    const read = await store.readRange({
      sessionId: "s1",
      partIndex: 0,
      file: "audio",
      offset: 0,
      length: 4,
    });
    expect(read.byteLength).toBe(0);
  });

  it("refuses a write for a part that was never begun", async () => {
    await expect(
      store.write({
        sessionId: "s1",
        partIndex: 0,
        file: "audio",
        position: null,
        bytes: bytes(1),
      }),
    ).rejects.toThrow();
  });

  it("refuses ids and files that could leave the session folder", async () => {
    await expect(store.beginPart(begin("../escape"))).rejects.toThrow();
    await expect(store.readManifest("a/b")).rejects.toThrow();
  });

  it("delete removes the audio files but keeps the transcript and a deleted manifest", async () => {
    await seedSession("s1", 5);
    await writeFile(join(root, "s1", "events.jsonl"), "{}\n");
    await recordComplete("s1");

    const manifest = await store.deleteAudio("s1", "user", 42);

    expect(manifest).toMatchObject({ status: "deleted", deleteReason: "user", deletedAt: 42 });
    await expect(stat(join(root, "s1", "audio", "part-1"))).rejects.toThrow();
    expect((await store.readManifest("s1"))?.status).toBe("deleted");
    expect(await readFile(join(root, "s1", "events.jsonl"), "utf8")).toBe("{}\n");
  });

  it("deleting a call that never saved audio writes nothing", async () => {
    await seedSession("s1", 5);
    expect(await store.deleteAudio("s1", "user", 42)).toBeNull();
    await expect(stat(join(root, "s1", "audio"))).rejects.toThrow();
  });

  it("retention removes only complete audio of calls that ended longer ago than the retention", async () => {
    const now = 100 * DAY;
    await seedSession("old", now - 31 * DAY);
    await seedSession("recent", now - 29 * DAY);
    await seedSession("open", null);
    await seedSession("none", now - 300 * DAY);
    await recordComplete("old");
    await recordComplete("recent");
    await recordComplete("open");

    const removed = await store.runRetention(now, 30);

    expect(removed).toEqual(["old"]);
    expect(await store.readManifest("old")).toMatchObject({
      status: "deleted",
      deleteReason: "retention",
    });
    expect((await store.readManifest("recent"))?.status).toBe("complete");
    expect((await store.readManifest("open"))?.status).toBe("complete");
    expect(await store.readManifest("none")).toBeNull();
  });

  it("retention set to keep until deleted removes nothing", async () => {
    await seedSession("old", 1);
    await recordComplete("old");
    expect(await store.runRetention(1_000 * DAY, null)).toEqual([]);
    expect((await store.readManifest("old"))?.status).toBe("complete");
  });

  it("retention never touches the call still being recorded", async () => {
    await seedSession("live", 1);
    await store.beginPart(begin("live"));
    expect(await store.runRetention(1_000 * DAY, 30)).toEqual([]);
    expect((await store.readManifest("live"))?.status).toBe("recording");
  });

  it("completes a part a crash left recording, with the duration its peaks prove", async () => {
    await seedSession("s1", null);
    const { partIndex } = await store.beginPart(begin("s1"));
    await store.write({
      sessionId: "s1",
      partIndex,
      file: "audio",
      position: null,
      bytes: bytes(1, 2, 3),
    });
    // 50 rows × 2 tracks = 1 s of peaks.
    await store.write({
      sessionId: "s1",
      partIndex,
      file: "peaks",
      position: null,
      bytes: new Uint8Array(100),
    });
    await store.closeAll(); // the app died: nothing called endPart

    const restarted = createCallAudioStore(root);
    expect(await restarted.recoverInterrupted()).toEqual(["s1"]);
    const manifest = (await restarted.readManifest("s1")) as CallAudioManifest;
    expect(manifest.status).toBe("complete");
    expect(manifest.parts[0]).toMatchObject({
      durationMs: 1_000,
      bytes: 103,
      audioBytes: 3,
      peaksBytes: 100,
    });
  });
});

describe("retentionExpired", () => {
  it("keeps a call that has not ended and one inside the window", () => {
    expect(retentionExpired(null, 100 * DAY, 30)).toBe(false);
    expect(retentionExpired(80 * DAY, 100 * DAY, 30)).toBe(false);
    expect(retentionExpired(60 * DAY, 100 * DAY, 30)).toBe(true);
    expect(retentionExpired(1, 100 * DAY, null)).toBe(false);
  });
});

describe("call audio store: a resumed call's parts (ADR-0083)", () => {
  it("records a resumed part into part-2/ beside part-1, with its own start, keeping part 1 playable", async () => {
    await seedSession("s1", null);
    await recordComplete("s1");

    const { partIndex } = await store.beginPart({
      ...begin("s1"),
      startedAt: 90_000,
      partIndex: 1,
    });
    expect(partIndex).toBe(1);
    const recording = await store.readManifest("s1");
    expect(recording?.status).toBe("recording");
    expect(recording?.parts.map((part) => [part.index, part.startedAt, part.durationMs])).toEqual([
      [0, 1_000, 20],
      [1, 90_000, null],
    ]);

    await store.write({
      sessionId: "s1",
      partIndex,
      file: "audio",
      position: null,
      bytes: bytes(9),
    });
    await store.write({
      sessionId: "s1",
      partIndex,
      file: "peaks",
      position: null,
      bytes: bytes(7, 7),
    });
    const gaps = [{ track: null, startMs: 0, endMs: 40, reason: "paused" as const }];
    const done = await store.endPart({ sessionId: "s1", partIndex, durationMs: 40, gaps });

    expect(done.status).toBe("complete");
    expect(done.parts[0]?.gaps).toEqual([]);
    expect(done.parts[1]).toMatchObject({ index: 1, durationMs: 40, gaps, audioBytes: 1 });
    expect([...(await readFile(join(root, "s1", "audio", "part-2", "audio.mka")))]).toEqual([9]);
    expect([...(await readFile(join(root, "s1", "audio", "part-1", "audio.mka")))]).toEqual([1, 2]);
  });

  it("numbers the part after the call's own part even when an earlier part recorded nothing", async () => {
    await seedSession("s1", null);
    const { partIndex } = await store.beginPart({ ...begin("s1"), partIndex: 2 });
    expect(partIndex).toBe(2);
    expect((await stat(join(root, "s1", "audio", "part-3"))).isDirectory()).toBe(true);
  });

  it("refuses to begin a part that was already recorded, so a second begin never truncates it", async () => {
    await seedSession("s1", null);
    await recordComplete("s1");
    await expect(store.beginPart({ ...begin("s1"), partIndex: 0 })).rejects.toThrow(
      /already recorded/,
    );
    expect([...(await readFile(join(root, "s1", "audio", "part-1", "audio.mka")))]).toEqual([1, 2]);
  });
});
