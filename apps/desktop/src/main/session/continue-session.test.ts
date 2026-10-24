import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DigestRunOutcome } from "@invisible-assistant/overlay-core/digest";
import {
  readSessionEvents,
  readSessionMetadata,
  updateSessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CONTINUE_MANUAL_WINDOW_MS,
  DEFAULT_LLM_MODEL_ID,
  MAX_CALL_AUDIO_MS,
  MAX_PARTS,
  type SessionSettings,
} from "@shared/types";
import { fakeDigestProviderResolver, SessionManager } from "./session-manager";

const SETTINGS: SessionSettings = {
  audioMode: "both",
  captureDisplayId: null,
  transcriptionMode: "local-parakeet",
  answers: {
    version: 1,
    tier: "LOCAL",
    vendor: "LLAMA_CPP",
    modelId: DEFAULT_LLM_MODEL_ID,
    localModelId: DEFAULT_LLM_MODEL_ID,
  },
  saveCallAudio: true,
};

let sessionsRoot: string;
let profilesRoot: string;
let clock: number;
let audioMs: number;
let digestRuns: string[];

function manager(): SessionManager {
  return new SessionManager({
    sessionsRoot,
    profilesRoot,
    resolveProvider: fakeDigestProviderResolver(async () => {
      throw new Error("not used");
    }),
    runDigest: async (sessionId) => {
      digestRuns.push(sessionId);
      return { kind: "complete", summary: "x" } as DigestRunOutcome;
    },
    defaultSettings: () => SETTINGS,
    getCallAudioMs: async () => audioMs,
    now: () => clock,
  });
}

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "desktop-continue-sessions-"));
  profilesRoot = await mkdtemp(join(tmpdir(), "desktop-continue-profiles-"));
  clock = 1_000_000;
  audioMs = 0;
  digestRuns = [];
});

afterEach(async () => {
  await rm(sessionsRoot, { recursive: true, force: true });
  await rm(profilesRoot, { recursive: true, force: true });
});

/** A call started at 1 000 000 and ended 10 min later, with nothing running. */
async function endedCall(m: SessionManager): Promise<string> {
  const { sessionId } = await m.startSession("acme", SETTINGS);
  clock += 600_000;
  await m.closeSession();
  return sessionId;
}

describe("SessionManager.continueSession", () => {
  it("makes the call current again as part 2, on its own profile, settings and start", async () => {
    const m = manager();
    const sessionId = await endedCall(m);
    const startedAt = 1_000_000;
    clock += 14 * 60_000;

    expect(await m.continueSession(sessionId)).toEqual({ ok: true, sessionId });

    expect(m.getCurrentSession()).toEqual({
      sessionId,
      profileSlug: "acme",
      startedAt,
      settings: SETTINGS,
      partIndex: 1,
      partStartedAt: clock,
    });
    const stored = await readSessionMetadata(sessionsRoot, sessionId);
    expect(stored?.endedAt).toBeNull();
    expect(stored?.parts?.map((part) => part.endedAt)).toEqual([startedAt + 600_000, null]);
    expect(await readSessionEvents(sessionsRoot, sessionId)).toEqual([
      { kind: "part", t: clock, index: 1 },
    ]);
  });

  it("reports part 0 at the call's start for a call never resumed, so the rail timer is unchanged", async () => {
    const m = manager();
    await m.startSession("acme", SETTINGS);
    expect(m.getCurrentSession()).toMatchObject({ partIndex: 0, partStartedAt: 1_000_000 });
  });

  it("refuses while another call is running, and leaves both calls as they were", async () => {
    const m = manager();
    const sessionId = await endedCall(m);
    const { sessionId: running } = await m.startSession("other", SETTINGS);

    expect(await m.continueSession(sessionId)).toEqual({ ok: false, reason: "another-active" });
    expect(m.getCurrentSessionId()).toBe(running);
    expect((await readSessionMetadata(sessionsRoot, sessionId))?.parts).toBeUndefined();
  });

  it("refuses an unknown or malformed id rather than creating a folder", async () => {
    const m = manager();
    expect(await m.continueSession("nope")).toEqual({ ok: false, reason: "not-found" });
    expect(await m.continueSession("../escape")).toEqual({ ok: false, reason: "not-found" });
  });

  it("refuses a call whose last end is more than 24 h ago", async () => {
    const m = manager();
    const sessionId = await endedCall(m);
    clock += CONTINUE_MANUAL_WINDOW_MS + 1;
    expect(await m.continueSession(sessionId)).toEqual({ ok: false, reason: "window-passed" });
    expect(m.getCurrentSession()).toBeNull();
  });

  it("refuses a call that already has 10 parts", async () => {
    const m = manager();
    const sessionId = await endedCall(m);
    await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
      ...current,
      parts: Array.from({ length: MAX_PARTS }, (_, index) => ({
        index,
        startedAt: current.startedAt + index,
        endedAt: current.endedAt,
      })),
    }));
    expect(await m.continueSession(sessionId)).toEqual({ ok: false, reason: "max-parts" });
  });

  it("refuses a call whose recorded audio reached 8 h", async () => {
    const m = manager();
    const sessionId = await endedCall(m);
    audioMs = MAX_CALL_AUDIO_MS;
    expect(await m.continueSession(sessionId)).toEqual({ ok: false, reason: "max-audio" });
  });

  it("closing the resumed call stamps the part, records why, and summarizes the whole call again", async () => {
    const m = manager();
    const sessionId = await endedCall(m);
    await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
      ...current,
      digest: { status: "complete", attempts: 1, completedAt: clock },
    }));
    clock += 60_000;
    await m.continueSession(sessionId);
    const resumedAt = clock;
    clock += 120_000;
    digestRuns = [];

    await m.closeSession("part-limit");

    const stored = await readSessionMetadata(sessionsRoot, sessionId);
    expect(stored?.endedAt).toBe(clock);
    expect(stored?.parts?.[1]).toEqual({
      index: 1,
      startedAt: resumedAt,
      endedAt: clock,
      endReason: "part-limit",
    });
    expect(stored?.digest).toEqual({ status: "pending", attempts: 0 });
    expect(digestRuns).toEqual([sessionId]);
  });

  it("stops the recap of the earlier part and leaves its state alone; the next close re-marks it", async () => {
    const calls: string[] = [];
    const m = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => {
        throw new Error("not used");
      }),
      runDigest: async () => ({ kind: "complete", summary: "x" }) as DigestRunOutcome,
      defaultSettings: () => SETTINGS,
      getCallAudioMs: async () => 0,
      now: () => clock,
      callRecap: {
        markPendingAtClose: async (id) => {
          calls.push(`mark:${id}`);
        },
        runAfterDigest: async () => {},
        cancel: (id) => calls.push(`cancel:${id}`),
      },
    });
    const sessionId = await endedCall(m);
    await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
      ...current,
      recap: { latestVersion: 1, status: "complete", attempts: 1 },
    }));
    clock += 60_000;
    calls.length = 0;

    await m.continueSession(sessionId);
    expect(calls).toEqual([`cancel:${sessionId}`]);
    expect((await readSessionMetadata(sessionsRoot, sessionId))?.recap).toEqual({
      latestVersion: 1,
      status: "complete",
      attempts: 1,
    });

    await m.closeSession("ended");
    expect(calls).toEqual([`cancel:${sessionId}`, `mark:${sessionId}`]);
  });
});
