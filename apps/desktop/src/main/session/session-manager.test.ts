import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DigestRunOutcome } from "@invisible-assistant/overlay-core/digest";
import type { ReasoningSessionResult } from "@invisible-assistant/overlay-core/reasoning-session";
import {
  readSessionMetadata,
  updateSessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import { createSession } from "@invisible-assistant/overlay-core/session-store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettings, CurrentSession, SessionSettings } from "@shared/types";
import { DEFAULT_LLM_MODEL_ID } from "@shared/types";
import {
  buildAskProviderResolver,
  buildDigestProviderResolver,
  buildRecapProviderResolver,
  fakeDigestProviderResolver,
  resolveEffectiveReasoningMode,
  sessionSettingsFrom,
  SessionManager,
} from "./session-manager";

const DEFAULTS: SessionSettings = {
  audioMode: "both",
  captureDisplayId: null,
  transcriptionMode: "local-whisper",
  reasoningMode: "gemini",
};

let sessionsRoot: string;
let profilesRoot: string;

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-desktop-session-manager-sessions-"));
  profilesRoot = await mkdtemp(join(tmpdir(), "overlay-desktop-session-manager-profiles-"));
});

afterEach(async () => {
  await rm(sessionsRoot, { recursive: true, force: true });
  await rm(profilesRoot, { recursive: true, force: true });
});

const OK_RESULT: ReasoningSessionResult = {
  ok: true,
  port: { sendToProvider: () => (async function* () {})() },
  modelId: "fake",
  reasoningMode: "gemini",
};

/** A minimal, real-shaped `AppSettings` — only the fields `sessionSettingsFrom` reads matter here. */
function appSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    locale: "en",
    theme: "system",
    shortcuts: {} as AppSettings["shortcuts"],
    audioMode: "both",
    captureDisplayId: null,
    hasCompletedOnboarding: true,
    transcriptionMode: "local-whisper",
    reasoningMode: "gemini",
    transcriptionModelId: "large-v3-turbo",
    localReasoningModelId: DEFAULT_LLM_MODEL_ID,
    recapReasoningMode: "local-llama",
    ...overrides,
  };
}

// P2-d (review): `sessionSettingsFrom` is the one place `AppSettings` becomes
// the `SessionSettings` a session freezes at start — a dropped field here
// would silently un-freeze it (every Ask would fall back to whatever
// Settings says instead of the session's own choice).
describe("sessionSettingsFrom", () => {
  it("copies both model ids along with the other frozen fields", () => {
    const settings = appSettings({
      reasoningMode: "local-llama",
      localReasoningModelId: "qwen3.5-9b-instruct",
    });

    expect(sessionSettingsFrom(settings)).toEqual({
      audioMode: "both",
      captureDisplayId: null,
      transcriptionMode: "local-whisper",
      // The transcription axis freezes its model the same way the reasoning
      // axis does (ADR-0017): a session that started on turbo keeps turbo.
      transcriptionModelId: "large-v3-turbo",
      reasoningMode: "local-llama",
      localReasoningModelId: "qwen3.5-9b-instruct",
    });
  });
});

describe("resolveEffectiveReasoningMode (I2, task-5-review.md)", () => {
  function currentSession(reasoningMode: SessionSettings["reasoningMode"]): CurrentSession {
    return {
      sessionId: "s1",
      profileSlug: "acme",
      startedAt: 0,
      settings: { ...DEFAULTS, reasoningMode },
    };
  }

  it("prefers the live session's own reasoning mode over the global preference", () => {
    expect(resolveEffectiveReasoningMode(currentSession("local-llama"), "gemini")).toBe(
      "local-llama",
    );
  });

  it("falls back to the global preference when no session is active", () => {
    expect(resolveEffectiveReasoningMode(null, "local-llama")).toBe("local-llama");
  });
});

describe("buildAskProviderResolver / buildDigestProviderResolver (N1, task-5-rereview.md; New 1, task-5-rereview-2.md)", () => {
  function currentSession(reasoningMode: SessionSettings["reasoningMode"]): CurrentSession {
    return {
      sessionId: "session-b",
      profileSlug: "session-b-profile",
      startedAt: 0,
      settings: { ...DEFAULTS, reasoningMode },
    };
  }

  it("buildDigestProviderResolver resolves against the global preference alone — its deps type has no getCurrentSession to call at all", async () => {
    const calls: SessionSettings["reasoningMode"][] = [];
    const resolveProviderForDigest = buildDigestProviderResolver({
      getGlobalReasoningMode: () => "local-llama",
      resolveProviderWithMode: async (_profile, reasoningMode) => {
        calls.push(reasoningMode);
        return OK_RESULT;
      },
    });

    await resolveProviderForDigest({ slug: "session-a-profile", confidential: false });

    expect(calls).toEqual(["local-llama"]);
  });

  it("buildRecapProviderResolver resolves against the recap reasoning mode alone — its deps type has no getCurrentSession to call either", async () => {
    const calls: SessionSettings["reasoningMode"][] = [];
    const resolveProviderForRecap = buildRecapProviderResolver({
      getRecapReasoningMode: () => "local-llama",
      resolveProviderWithMode: async (_profile, reasoningMode) => {
        calls.push(reasoningMode);
        return OK_RESULT;
      },
    });

    await resolveProviderForRecap({ slug: "session-a-profile", confidential: false });

    expect(calls).toEqual(["local-llama"]);
  });

  it("buildAskProviderResolver still prefers the live session's own mode — round 1's fix, unregressed", async () => {
    const calls: SessionSettings["reasoningMode"][] = [];
    const resolveProviderForAsk = buildAskProviderResolver({
      getCurrentSession: () => currentSession("local-llama"),
      getGlobalReasoningMode: () => "gemini",
      resolveProviderWithMode: async (_profile, reasoningMode) => {
        calls.push(reasoningMode);
        return OK_RESULT;
      },
    });

    await resolveProviderForAsk({ slug: "session-b-profile", confidential: false });

    expect(calls).toEqual(["local-llama"]);
  });

  it("buildAskProviderResolver passes the live session's own local model, and none without a session", async () => {
    const models: Array<string | undefined> = [];
    let session: CurrentSession | null = {
      ...currentSession("local-llama"),
      settings: {
        ...DEFAULTS,
        reasoningMode: "local-llama",
        localReasoningModelId: "qwen3.5-2b-instruct",
      },
    };
    const resolveProviderForAsk = buildAskProviderResolver({
      getCurrentSession: () => session,
      getGlobalReasoningMode: () => "gemini",
      resolveProviderWithMode: async (_profile, _mode, localReasoningModelId) => {
        models.push(localReasoningModelId);
        return OK_RESULT;
      },
    });

    await resolveProviderForAsk({ slug: "session-b-profile", confidential: false });
    session = null;
    await resolveProviderForAsk({ slug: "session-b-profile", confidential: false });

    // Without a session, the composition root falls back to the Settings default.
    expect(models).toEqual(["qwen3.5-2b-instruct", undefined]);
  });

  /**
   * Reproduces the re-reviewer's own probe against a real `SessionManager`:
   * session A closes (its own automatic digest completes), session B
   * starts and becomes the live session with a *different* `reasoningMode`
   * than the global preference, and A's digest is then manually retried
   * (`generateDigest`, History's "Generate summary") while B is live. Under
   * the pre-fix single shared closure, this resolved against B's mode
   * ("gemini"); it must resolve against the global preference
   * ("local-llama") instead, both times — the digest never reads
   * `getCurrentSession()` at all.
   */
  it("a manual digest retry for session A, while session B is live with a different mode, resolves against the global preference — never session B's", async () => {
    const calls: SessionSettings["reasoningMode"][] = [];
    let manager!: SessionManager;
    let onFinished: (() => void) | null = null;
    const nextDigestFinished = (): Promise<void> =>
      new Promise((resolve) => {
        onFinished = resolve;
      });

    // No `getCurrentSession` here at all — `manager` is in scope (used
    // below, to start/close sessions), but `buildDigestProviderResolver`'s
    // own parameter type has no field that could read it, unlike round 2's
    // shared-`deps` factory this replaces (New 1, task-5-rereview-2.md).
    const resolveProviderForDigest = buildDigestProviderResolver({
      getGlobalReasoningMode: () => "local-llama",
      resolveProviderWithMode: async (_profile, reasoningMode) => {
        calls.push(reasoningMode);
        return OK_RESULT;
      },
    });

    manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: resolveProviderForDigest,
      defaultSettings: () => DEFAULTS,
      // A stub that actually calls through to `resolveProvider`, unlike
      // this file's other `runDigest` stubs — this test is specifically
      // about what `resolveProvider` is called with, not about the digest
      // outcome itself.
      runDigest: async (sessionId, deps) => {
        await deps.resolveProvider({ slug: sessionId, confidential: false });
        return { kind: "complete", summary: "x" } as DigestRunOutcome;
      },
      onDigestFinished: () => onFinished?.(),
    });

    let digestFinished = nextDigestFinished();
    const { sessionId: sessionAId } = await manager.startSession("session-a-profile", {
      ...DEFAULTS,
      reasoningMode: "gemini",
    });
    await manager.closeSession();
    await digestFinished; // session A's own automatic digest, triggered by closeSession
    calls.length = 0; // not what this test is about — only the manual retry below is

    // Session B is now live, with its own reasoningMode ("gemini") —
    // deliberately different from the global preference ("local-llama").
    await manager.startSession("session-b-profile", { ...DEFAULTS, reasoningMode: "gemini" });

    digestFinished = nextDigestFinished();
    await manager.generateDigest(sessionAId);
    await digestFinished;

    expect(calls).toEqual(["local-llama"]);
  });
});

describe("SessionManager — start/close/eventLog/screenshotsRoot wiring", () => {
  it("has no active session before startSession is called", () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
    });
    expect(manager.isSessionActive()).toBe(false);
    expect(manager.getCurrentSessionId()).toBeNull();
    expect(manager.getScreenshotsRoot()).toBeNull();
  });

  it("startSession creates a real session folder and becomes current", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
    });

    const { sessionId } = await manager.startSession("interview");

    expect(manager.isSessionActive()).toBe(true);
    expect(manager.getCurrentSessionId()).toBe(sessionId);
    expect(manager.getCurrentProfileSlug()).toBe("interview");
    expect(manager.getScreenshotsRoot()).toBe(join(sessionsRoot, sessionId, "screenshots"));

    const metadata = await readSessionMetadata(sessionsRoot, sessionId);
    expect(metadata?.profileSlug).toBe("interview");
    expect(metadata?.endedAt).toBeNull();
  });

  it("refuses to start a second session while one is already active", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
    });
    await manager.startSession("interview");
    await expect(manager.startSession("meeting")).rejects.toThrow(/already active/);
  });

  it("eventLog.append writes into the current session's own real event log", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
    });
    await manager.startSession("interview");

    await manager.eventLog.append({ t: 1, kind: "speech", speaker: "them", text: "hello" });
    await expect(manager.eventLog.readAll()).resolves.toEqual([
      { t: 1, kind: "speech", speaker: "them", text: "hello" },
    ]);
  });

  it("eventLog.append throws a clear error when no session is active", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
    });
    await expect(
      manager.eventLog.append({ t: 1, kind: "speech", speaker: "them", text: "x" }),
    ).rejects.toThrow(/no session is active/);
  });

  it("eventLog.readAll returns an empty array (not a throw) when no session is active", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
    });
    await expect(manager.eventLog.readAll()).resolves.toEqual([]);
  });

  it("closeSession returns null when no session is active", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
    });
    await expect(manager.closeSession()).resolves.toBeNull();
  });

  it("closeSession clears the current session and writes real endedAt/transcript to disk", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async () => ({ kind: "complete", summary: "x" }) satisfies DigestRunOutcome,
    });
    const { sessionId } = await manager.startSession("interview");
    await manager.eventLog.append({ t: 1, kind: "speech", speaker: "them", text: "hi" });

    const result = await manager.closeSession();

    expect(result).toEqual({ sessionId });
    expect(manager.isSessionActive()).toBe(false);
    expect(manager.getScreenshotsRoot()).toBeNull();

    const metadata = await readSessionMetadata(sessionsRoot, sessionId);
    expect(metadata?.endedAt).toBeTypeOf("number");
  });

  it("startSession stores the given settings and getCurrentSession returns them with startedAt", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
    });
    const { sessionId } = await manager.startSession("p", { ...DEFAULTS, audioMode: "microphone" });
    const current = manager.getCurrentSession();
    expect(current).toMatchObject({
      sessionId,
      profileSlug: "p",
      settings: { audioMode: "microphone" },
    });
    expect(typeof current?.startedAt).toBe("number");
    expect((await readSessionMetadata(sessionsRoot, sessionId))?.settings).toMatchObject({
      audioMode: "microphone",
    });
  });

  it("falls back to the defaults when a session was started without settings", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
    });
    await manager.startSession("p");
    expect(manager.getCurrentSession()?.settings).toEqual(DEFAULTS);
  });
});

describe("SessionManager — close is instant regardless of digest latency (D24 / this phase's own exit criterion)", () => {
  it("closeSession's own promise resolves even though the injected digest call NEVER resolves", async () => {
    let digestWasStarted = false;
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      // Deliberately never resolves. If SessionManager.closeSession ever
      // awaited this (directly or indirectly), the test below would hang
      // until Vitest's own timeout — that failure mode IS the proof, not a
      // timing heuristic.
      runDigest: () => {
        digestWasStarted = true;
        return new Promise<DigestRunOutcome>(() => {});
      },
    });
    await manager.startSession("interview");

    const result = await manager.closeSession();

    expect(result).not.toBeNull();
    // The digest was genuinely fired (fire-and-forget), not merely skipped —
    // proving this is real detachment, not an accidental no-op.
    expect(digestWasStarted).toBe(true);
  });

  it("onDigestStarted fires synchronously-soon after close, without waiting for the digest to finish", async () => {
    const started: string[] = [];
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      onDigestStarted: (sessionId) => started.push(sessionId),
      runDigest: () => new Promise<DigestRunOutcome>(() => {}),
    });
    const { sessionId } = await manager.startSession("interview");

    await manager.closeSession();
    // Flush one microtask turn so the fire-and-forget digest's own
    // synchronous prelude (marking in-flight, calling onDigestStarted) has
    // had a chance to run — still real evidence, not a fixed wall-clock wait.
    await Promise.resolve();

    expect(started).toEqual([sessionId]);
  });
});

describe("SessionManager — the digest actually completes and reports back (not just detached, but real)", () => {
  it("onDigestFinished eventually fires with the real outcome once the digest call resolves", async () => {
    let resolveDigest!: (outcome: DigestRunOutcome) => void;
    const digestPromise = new Promise<DigestRunOutcome>((resolve) => {
      resolveDigest = resolve;
    });
    const finished: Array<{ sessionId: string; outcome: DigestRunOutcome }> = [];

    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      onDigestFinished: (sessionId, outcome) => finished.push({ sessionId, outcome }),
      runDigest: () => digestPromise,
    });
    const { sessionId } = await manager.startSession("interview");
    await manager.closeSession();

    expect(finished).toEqual([]); // not yet — still pending

    resolveDigest({ kind: "complete", summary: "done" });
    await digestPromise;
    await Promise.resolve();

    expect(finished).toEqual([{ sessionId, outcome: { kind: "complete", summary: "done" } }]);
  });
});

describe("SessionManager — resumePendingDigests (bootstrap()'s resume-on-launch, Phase 9)", () => {
  it("resumes a session left pending below the attempt cap, and calls the digest for it", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      endedAt: 2000,
      digest: { status: "pending", attempts: 1 },
    }));

    const runDigest = vi.fn(
      async () => ({ kind: "complete", summary: "resumed" }) as DigestRunOutcome,
    );
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest,
    });

    const resumed = await manager.resumePendingDigests();
    expect(resumed).toEqual([handle.sessionId]);
    await Promise.resolve();
    await Promise.resolve();
    expect(runDigest).toHaveBeenCalledWith(handle.sessionId, expect.anything());
  });

  it("does NOT resume a session already at the attempt cap, already complete, or refused — never double-charges", async () => {
    const complete = await createSession(sessionsRoot, { profileSlug: "interview" });
    await updateSessionMetadata(sessionsRoot, complete.sessionId, (current) => ({
      ...current,
      endedAt: 2000,
      digest: { status: "complete", attempts: 1, completedAt: 2100 },
    }));

    const capped = await createSession(sessionsRoot, { profileSlug: "interview" });
    await updateSessionMetadata(sessionsRoot, capped.sessionId, (current) => ({
      ...current,
      endedAt: 2000,
      digest: { status: "pending", attempts: 3 },
    }));

    const refused = await createSession(sessionsRoot, { profileSlug: "secret" });
    await updateSessionMetadata(sessionsRoot, refused.sessionId, (current) => ({
      ...current,
      endedAt: 2000,
      digest: { status: "refused", attempts: 1, lastError: "confidential" },
    }));

    const runDigest = vi.fn(async () => ({ kind: "complete", summary: "x" }) as DigestRunOutcome);
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest,
    });

    const resumed = await manager.resumePendingDigests();
    expect(resumed).toEqual([]);
    expect(runDigest).not.toHaveBeenCalled();
  });

  it("a second resumePendingDigests call (simulating a second launch) does not re-fire an already-completed digest", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      endedAt: 2000,
      digest: { status: "pending", attempts: 0 },
    }));

    const runDigest = vi.fn(async (sessionId: string) => {
      await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
        ...current,
        digest: { status: "complete", attempts: 1, completedAt: 3000 },
      }));
      return { kind: "complete", summary: "x" } as DigestRunOutcome;
    });

    // Real synchronisation on the digest's own completion — not a fixed
    // number of microtask flushes — so the second "launch" below only ever
    // starts once the first digest has genuinely landed on disk.
    let firstDigestFinished!: () => void;
    const firstDigestFinishedPromise = new Promise<void>((resolve) => {
      firstDigestFinished = resolve;
    });

    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest,
      onDigestFinished: () => firstDigestFinished(),
    });

    await manager.resumePendingDigests();
    await firstDigestFinishedPromise;
    expect(runDigest).toHaveBeenCalledTimes(1);

    // A fresh manager instance, exactly simulating a second app launch.
    const secondLaunchManager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest,
    });
    await secondLaunchManager.resumePendingDigests();
    expect(runDigest).toHaveBeenCalledTimes(1); // still 1 — the completed session was never resumed again
  });
});

describe("SessionManager — generateDigest (D24's own manual 'Generate summary' way back)", () => {
  it("resets a failed digest and retries it", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      endedAt: 2000,
      digest: { status: "failed", attempts: 3, lastError: "boom" },
    }));

    const runDigest = vi.fn(
      async () => ({ kind: "complete", summary: "retried" }) as DigestRunOutcome,
    );
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest,
    });

    await manager.generateDigest(handle.sessionId);
    await Promise.resolve();
    await Promise.resolve();

    expect(runDigest).toHaveBeenCalledWith(handle.sessionId, expect.anything());
  });

  it("does nothing for an unknown session id", async () => {
    const runDigest = vi.fn(async () => ({ kind: "complete", summary: "x" }) as DigestRunOutcome);
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest,
    });
    await manager.generateDigest("does-not-exist");
    expect(runDigest).not.toHaveBeenCalled();
  });
});
