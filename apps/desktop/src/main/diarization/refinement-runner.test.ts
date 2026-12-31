import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appendSessionEvent,
  createSession,
  sessionDir,
} from "@invisible-assistant/overlay-core/session-store";
import {
  emptySessionSpeakers,
  type SessionSpeakers,
} from "@invisible-assistant/overlay-core/speakers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CALL_AUDIO_DIR_NAME,
  CALL_AUDIO_FILENAME,
  CALL_AUDIO_MANIFEST_FILENAME,
  callAudioPartDirName,
  type CallAudioManifest,
} from "@shared/types";
import { readSessionSpeakers } from "../session/session-speakers-store";
import {
  parseDiarizationRedetectRequest,
  RefinementRunner,
  type DiarizeTrackRequest,
  type RefinementRunnerDeps,
} from "./refinement-runner";

let sessionsRoot: string;

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "refinement-runner-"));
});

afterEach(async () => {
  await rm(sessionsRoot, { recursive: true, force: true });
});

interface StoredPart {
  index?: number;
  startedAt: number;
  durationMs: number;
  tracks?: Array<"me" | "them">;
}

async function seedCall(
  sessionId: string,
  parts: StoredPart[] = [{ startedAt: 1_000_000, durationMs: 10_000 }],
  speakers?: Partial<SessionSpeakers>,
): Promise<string> {
  await createSession(sessionsRoot, {
    profileSlug: "acme",
    sessionId,
    startedAt: parts[0]!.startedAt,
  });
  const audioDir = join(sessionDir(sessionsRoot, sessionId), CALL_AUDIO_DIR_NAME);
  const manifest: CallAudioManifest = {
    version: 1,
    status: "complete",
    codec: "opus",
    sampleRate: 48_000,
    bitrate: 32_000,
    peaksPerSecond: 50,
    parts: parts.map((part, i) => ({
      index: part.index ?? i,
      startedAt: part.startedAt,
      durationMs: part.durationMs,
      tracks: (part.tracks ?? ["me", "them"]).map((track) => ({
        track,
        source: track === "me" ? "mic" : "system",
        device: null,
      })),
      gaps: [],
      bytes: 12,
      audioBytes: 12,
      peaksBytes: 0,
    })),
  };
  for (const part of manifest.parts) {
    const partDir = join(audioDir, callAudioPartDirName(part.index));
    await mkdir(partDir, { recursive: true });
    await writeFile(join(partDir, CALL_AUDIO_FILENAME), "fake-mka");
  }
  await writeFile(join(audioDir, CALL_AUDIO_MANIFEST_FILENAME), JSON.stringify(manifest));
  if (speakers) {
    await writeFile(
      join(sessionDir(sessionsRoot, sessionId), "speakers.json"),
      JSON.stringify({ ...emptySessionSpeakers(), ...speakers }),
    );
  }
  return join(audioDir, callAudioPartDirName(manifest.parts[0]!.index), CALL_AUDIO_FILENAME);
}

function makeRunner(overrides: Partial<RefinementRunnerDeps> = {}): RefinementRunner {
  return new RefinementRunner({
    sessionsRoot,
    userData: join(sessionsRoot, "user-data"),
    isEnabled: () => true,
    modelsInstalled: () => true,
    binaryReady: () => true,
    now: () => 2_000_000,
    diarizeTrack: async () => [],
    ...overrides,
  });
}

const eventsPath = (sessionId: string): string =>
  join(sessionDir(sessionsRoot, sessionId), "events.jsonl");

describe("parseDiarizationRedetectRequest", () => {
  it("accepts a valid call id with Auto (null) or a 1..12 integer hint", () => {
    expect(parseDiarizationRedetectRequest({ sessionId: "call-a" })).toEqual({
      sessionId: "call-a",
    });
    expect(parseDiarizationRedetectRequest({ sessionId: "call-a", numSpeakersHint: null })).toEqual(
      { sessionId: "call-a", numSpeakersHint: null },
    );
    expect(parseDiarizationRedetectRequest({ sessionId: "call-a", numSpeakersHint: 12 })).toEqual({
      sessionId: "call-a",
      numSpeakersHint: 12,
    });
  });

  it("rejects malformed requests and hints outside 1..12", () => {
    expect(() => parseDiarizationRedetectRequest(null)).toThrow(/expects a request/);
    expect(() => parseDiarizationRedetectRequest({ sessionId: "../x" })).toThrow(
      /valid session id/,
    );
    for (const hint of [0, 13, 1.5, "3", Number.NaN]) {
      expect(() =>
        parseDiarizationRedetectRequest({ sessionId: "call-a", numSpeakersHint: hint }),
      ).toThrow(/1 to 12/);
    }
  });
});

describe("RefinementRunner", () => {
  it("decodes each track, aligns spans to events, preserves human edits, and never touches events.jsonl", async () => {
    const startedAt = 1_000_000;
    const audioPath = await seedCall("call-a", [{ startedAt, durationMs: 10_000 }], {
      refined: { "5:them": "them:4" },
      labels: { "them:1": { name: "Ana" } },
      merges: { "them:3": "them:1" },
      overrides: { "999:them": "them:2" },
    });
    await appendSessionEvent(sessionsRoot, "call-a", {
      kind: "speech",
      t: startedAt + 1000,
      speaker: "them",
      text: "hello",
      voiceId: "them:1",
      durationMs: 1000,
    });
    await appendSessionEvent(sessionsRoot, "call-a", {
      kind: "speech",
      t: startedAt + 4000,
      speaker: "them",
      text: "hi",
      durationMs: 1000,
    });
    const eventsBefore = await readFile(eventsPath("call-a"), "utf8");
    const requests: DiarizeTrackRequest[] = [];
    const changed: string[] = [];
    const runner = makeRunner({
      onChanged: (id) => changed.push(id),
      diarizeTrack: async (request) => {
        requests.push(request);
        if (request.channel === "them") {
          return [
            { startMs: 1000, endMs: 2000, clusterId: 0 },
            { startMs: 4000, endMs: 5000, clusterId: 1 },
          ];
        }
        return [];
      },
    });

    await runner.refineBeforeRecap("call-a");

    expect(requests.map((r) => [r.trackIndex, r.channel, r.durationMs, r.numSpeakers])).toEqual([
      [0, "me", 10_000, null],
      [1, "them", 10_000, null],
    ]);
    expect(requests.every((r) => r.audioPath === audioPath)).toBe(true);
    const speakers = await readSessionSpeakers(sessionsRoot, "call-a");
    expect(speakers.refinement).toEqual({
      status: "complete",
      coversParts: [0],
      attempts: 1,
      completedAt: 2_000_000,
    });
    // them:1..4 are reserved (live, label, merge, override, previous refined),
    // so the unmatched offline cluster takes the next free number.
    expect(speakers.refined).toEqual({
      [`${startedAt + 1000}:them`]: "them:1",
      [`${startedAt + 4000}:them`]: "them:5",
    });
    expect(speakers.labels).toEqual({ "them:1": { name: "Ana" } });
    expect(speakers.merges).toEqual({ "them:3": "them:1" });
    expect(speakers.overrides).toEqual({ "999:them": "them:2" });
    expect(await readFile(eventsPath("call-a"), "utf8")).toBe(eventsBefore);
    expect(changed).toEqual(["call-a", "call-a"]);
  });

  it("keeps voice numbering unique across resumed parts and records coversParts", async () => {
    const firstStart = 1_000_000;
    const secondStart = 1_100_000;
    await seedCall("call-b", [
      { index: 0, startedAt: firstStart, durationMs: 20_000 },
      { index: 1, startedAt: secondStart, durationMs: 20_000 },
    ]);
    await appendSessionEvent(sessionsRoot, "call-b", {
      kind: "speech",
      t: firstStart + 1000,
      speaker: "them",
      text: "part one",
      voiceId: "them:1",
      durationMs: 1000,
    });
    await appendSessionEvent(sessionsRoot, "call-b", {
      kind: "speech",
      t: secondStart + 1000,
      speaker: "them",
      text: "part two",
      durationMs: 1000,
    });
    const runner = makeRunner({
      diarizeTrack: async (request) =>
        request.channel === "them" ? [{ startMs: 1000, endMs: 2000, clusterId: 0 }] : [],
    });
    await runner.refineBeforeRecap("call-b");
    const speakers = await readSessionSpeakers(sessionsRoot, "call-b");
    expect(speakers.refinement.coversParts).toEqual([0, 1]);
    expect(speakers.refined).toEqual({
      [`${firstStart + 1000}:them`]: "them:1",
      [`${secondStart + 1000}:them`]: "them:2",
    });
  });

  it("skips immediately without spawning when disabled, missing models/binary, or missing audio", async () => {
    await seedCall("call-c", undefined, { refined: { "9:them": "them:1" } });
    const diarizeTrack = vi.fn(async () => []);
    for (const [overrides, reason] of [
      [{ isEnabled: () => false }, /disabled/],
      [{ modelsInstalled: () => false }, /models are not installed/],
      [{ binaryReady: () => false }, /binary is missing/],
      [{ readManifest: async () => null }, /no saved call audio/],
    ] as Array<[Partial<RefinementRunnerDeps>, RegExp]>) {
      const runner = makeRunner({ ...overrides, diarizeTrack });
      await runner.refineBeforeRecap("call-c");
      const speakers = await readSessionSpeakers(sessionsRoot, "call-c");
      expect(speakers.refinement.status).toBe("skipped");
      expect(speakers.refinement.lastError).toMatch(reason);
      expect(speakers.refined).toEqual({ "9:them": "them:1" });
    }
    expect(diarizeTrack).not.toHaveBeenCalled();
  });

  it("skips when the manifest points at a missing audio file", async () => {
    await seedCall("call-d");
    await rm(
      join(sessionDir(sessionsRoot, "call-d"), CALL_AUDIO_DIR_NAME, "part-1", CALL_AUDIO_FILENAME),
    );
    const diarizeTrack = vi.fn(async () => []);
    await makeRunner({ diarizeTrack }).refineBeforeRecap("call-d");
    const speakers = await readSessionSpeakers(sessionsRoot, "call-d");
    expect(speakers.refinement.status).toBe("skipped");
    expect(speakers.refinement.lastError).toMatch(/missing/);
    expect(diarizeTrack).not.toHaveBeenCalled();
  });

  it("records a failure with lastError, preserves prior refined labels, and resolves so recap still runs", async () => {
    const startedAt = 1_000_000;
    await seedCall("call-e", [{ startedAt, durationMs: 10_000 }], {
      refined: { "7:them": "them:1" },
    });
    const runner = makeRunner({
      diarizeTrack: async () => {
        throw new Error("model exploded");
      },
    });
    await expect(runner.refineBeforeRecap("call-e")).resolves.toBeUndefined();
    const speakers = await readSessionSpeakers(sessionsRoot, "call-e");
    expect(speakers.refinement.status).toBe("failed");
    expect(speakers.refinement.lastError).toBe("model exploded");
    expect(speakers.refined).toEqual({ "7:them": "them:1" });
  });

  it("redetect applies the speaker hint to both tracks and records it in the sidecar", async () => {
    await seedCall("call-f");
    const hints: Array<number | null> = [];
    const runner = makeRunner({
      diarizeTrack: async (request) => {
        hints.push(request.numSpeakers);
        return [];
      },
    });
    await runner.redetect({ sessionId: "call-f", numSpeakersHint: 3 });
    expect(hints).toEqual([3, 3]);
    const speakers = await readSessionSpeakers(sessionsRoot, "call-f");
    expect(speakers.refinement.status).toBe("complete");
    expect(speakers.refinement.numSpeakersHint).toEqual({ me: 3, them: 3 });
  });

  it("redetect supersedes an active automatic run so a new numSpeakersHint always runs", async () => {
    await seedCall("call-r", [{ startedAt: 1_000_000, durationMs: 10_000, tracks: ["them"] }]);
    const hints: Array<number | null> = [];
    const signals: AbortSignal[] = [];
    let calls = 0;
    const runner = makeRunner({
      diarizeTrack: (request) => {
        calls += 1;
        hints.push(request.numSpeakers);
        signals.push(request.signal);
        if (calls === 1) {
          return new Promise((_resolve, reject) => {
            request.signal.addEventListener("abort", () =>
              reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
            );
          });
        }
        return Promise.resolve([]);
      },
    });
    const auto = runner.refineBeforeRecap("call-r");
    await vi.waitFor(() => expect(calls).toBe(1));
    const manual = runner.redetect({ sessionId: "call-r", numSpeakersHint: 4 });
    await Promise.all([auto, manual]);
    expect(hints).toEqual([null, 4]);
    expect(signals[0]?.aborted).toBe(true);
    const speakers = await readSessionSpeakers(sessionsRoot, "call-r");
    expect(speakers.refinement.status).toBe("complete");
    expect(speakers.refinement.numSpeakersHint).toEqual({ me: 4, them: 4 });
  });

  it("re-enqueues a fresh run after cancel instead of attaching to the aborting promise", async () => {
    await seedCall("call-s", [{ startedAt: 1_000_000, durationMs: 10_000, tracks: ["them"] }]);
    let calls = 0;
    let releaseSecond: (() => void) | null = null;
    const signals: AbortSignal[] = [];
    const runner = makeRunner({
      diarizeTrack: (request) => {
        calls += 1;
        signals.push(request.signal);
        if (calls === 1) {
          return new Promise((_resolve, reject) => {
            request.signal.addEventListener("abort", () =>
              reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
            );
          });
        }
        return new Promise((resolve) => {
          releaseSecond = () => resolve([]);
        });
      },
    });
    const first = runner.refineBeforeRecap("call-s");
    await vi.waitFor(() => expect(calls).toBe(1));
    runner.cancel("call-s");
    expect(runner.isScheduled("call-s")).toBe(false);
    const second = runner.refineBeforeRecap("call-s");
    expect(runner.isScheduled("call-s")).toBe(true);
    await first;
    await vi.waitFor(() => expect(calls).toBe(2));
    // The aborted run's finally must not delete the newer scheduled entry.
    expect(runner.isScheduled("call-s")).toBe(true);
    releaseSecond!();
    await second;
    expect(signals[0]?.aborted).toBe(true);
    expect(runner.isScheduled("call-s")).toBe(false);
    expect((await readSessionSpeakers(sessionsRoot, "call-s")).refinement.status).toBe("complete");
  });

  it("single-flights per call and globally queues runs", async () => {
    await seedCall("call-g", [{ startedAt: 1_000_000, durationMs: 10_000, tracks: ["them"] }]);
    await seedCall("call-h", [{ startedAt: 1_000_000, durationMs: 10_000, tracks: ["them"] }]);
    const releases: Array<() => void> = [];
    const started: string[] = [];
    const runner = makeRunner({
      diarizeTrack: (request) => {
        started.push(request.sessionId);
        return new Promise((resolve) => {
          releases.push(() => resolve([]));
        });
      },
    });
    const g1 = runner.refineBeforeRecap("call-g");
    const g2 = runner.refineBeforeRecap("call-g");
    const h = runner.refineBeforeRecap("call-h");
    await vi.waitFor(() => expect(started).toEqual(["call-g"]));
    releases[0]!();
    await vi.waitFor(() => expect(started).toEqual(["call-g", "call-h"]));
    releases[1]!();
    await Promise.all([g1, g2, h]);
  });

  it("cancel aborts an active run and skips a queued one; abortAll stops everything", async () => {
    await seedCall("call-i", [{ startedAt: 1_000_000, durationMs: 10_000, tracks: ["them"] }], {
      refined: { "8:them": "them:1" },
    });
    await seedCall("call-j", [{ startedAt: 1_000_000, durationMs: 10_000, tracks: ["them"] }]);
    await seedCall("call-k", [{ startedAt: 1_000_000, durationMs: 10_000, tracks: ["them"] }]);
    const signals = new Map<string, AbortSignal>();
    const called: string[] = [];
    const runner = makeRunner({
      diarizeTrack: (request) => {
        called.push(request.sessionId);
        signals.set(request.sessionId, request.signal);
        if (request.sessionId === "call-i" || request.sessionId === "call-k") {
          return new Promise((_resolve, reject) => {
            request.signal.addEventListener("abort", () =>
              reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
            );
          });
        }
        return Promise.resolve([]);
      },
    });
    const i = runner.refineBeforeRecap("call-i");
    const j = runner.refineBeforeRecap("call-j");
    await vi.waitFor(() => expect(signals.get("call-i")).toBeDefined());
    expect(runner.isRunning("call-i")).toBe(true);
    runner.cancel("call-j");
    runner.cancel("call-i");
    await Promise.all([i, j]);
    expect(signals.get("call-i")?.aborted).toBe(true);
    expect(called).toEqual(["call-i"]);
    expect(runner.isScheduled("call-i")).toBe(false);
    expect(runner.isScheduled("call-j")).toBe(false);
    // The aborted run restored the earlier state instead of leaving "running",
    // and kept the refined labels it already had.
    expect((await readSessionSpeakers(sessionsRoot, "call-i")).refinement.status).toBe(
      "not-started",
    );
    expect((await readSessionSpeakers(sessionsRoot, "call-i")).refined).toEqual({
      "8:them": "them:1",
    });

    const k = runner.refineBeforeRecap("call-k");
    await vi.waitFor(() => expect(signals.get("call-k")).toBeDefined());
    expect(signals.get("call-k")?.aborted).toBe(false);
    runner.abortAll();
    await k;
    expect(signals.get("call-k")?.aborted).toBe(true);
    await runner.refineBeforeRecap("call-i");
    expect(called).toEqual(["call-i", "call-k"]);
  });
});
