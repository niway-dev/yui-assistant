import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DIGEST_INTERRUPTED_MESSAGE,
  DIGEST_MAX_ATTEMPTS,
  type DigestRunOutcome,
} from "@invisible-assistant/overlay-core/digest";
import type { ReasoningSessionResult } from "@invisible-assistant/overlay-core/reasoning-session";
import { emptySessionSpeakers } from "@invisible-assistant/overlay-core/speakers";
import {
  listSessions,
  readSessionMetadata,
  readTranscript,
  sessionDir,
  sessionKindOf,
  updateSessionMetadata,
  writeSessionDigest,
  type SessionDigestState,
} from "@invisible-assistant/overlay-core/session-store";
import { createSession } from "@invisible-assistant/overlay-core/session-store";
import { createProfile } from "@invisible-assistant/overlay-core/profile";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AnswerPreferences,
  AppSettings,
  CurrentSession,
  SessionSettings,
} from "@shared/types";
import {
  CALL_AUDIO_DIR_NAME,
  CALL_AUDIO_FILENAME,
  CALL_AUDIO_MANIFEST_FILENAME,
  callAudioPartDirName,
  DEFAULT_LLM_MODEL_ID,
  digestAwaitsRetry,
} from "@shared/types";
import { RefinementRunner, type DiarizeTrackRequest } from "../diarization/refinement-runner";
import {
  buildAskProviderResolver,
  buildDigestProviderResolver,
  buildRecapProviderResolver,
  fakeDigestProviderResolver,
  readStoredSessionSettings,
  recapAnswers,
  resolveEffectiveAnswers,
  sessionSettingsFrom,
  SessionManager,
} from "./session-manager";

const GEMINI_ANSWERS: AnswerPreferences = {
  version: 1,
  tier: "BYOK",
  vendor: "GEMINI",
  modelId: "gemini-3.8-flash",
  localModelId: DEFAULT_LLM_MODEL_ID,
};

function localAnswers(modelId: string): AnswerPreferences {
  return { version: 1, tier: "LOCAL", vendor: "LLAMA_CPP", modelId, localModelId: modelId };
}

const DEFAULTS: SessionSettings = {
  audioMode: "both",
  captureDisplayId: null,
  transcriptionMode: "local-parakeet",
  answers: GEMINI_ANSWERS,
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
    setupVersion: 1,
    transcriptionMode: "local-parakeet",
    answers: GEMINI_ANSWERS,
    microphoneDeviceId: null,
    saveCallAudio: false,
    liveCaptions: false,
    speakerDiarizationEnabled: true,
    callAudioConsentAcknowledged: false,
    callAudioRetentionDays: 30,
    callAudioPromptSeen: false,
    callAudioFirstStartNoteSeen: false,
    ...overrides,
  };
}

// P2-d (review): `sessionSettingsFrom` is the one place `AppSettings` becomes
// the `SessionSettings` a session freezes at start — a dropped field here
// would silently un-freeze it (every Ask would fall back to whatever
// Settings says instead of the session's own choice).
describe("sessionSettingsFrom", () => {
  it("copies the answers, recap included, along with the other frozen fields", () => {
    const answers: AnswerPreferences = {
      ...localAnswers("qwen3.5-9b-instruct"),
      recap: { tier: "BYOK", vendor: "OPENAI", modelId: "gpt-6.1-sol" },
    };

    expect(sessionSettingsFrom(appSettings({ answers }))).toEqual({
      audioMode: "both",
      captureDisplayId: null,
      transcriptionMode: "local-parakeet",
      answers,
      saveCallAudio: false,
    });
  });

  it("copies saveCallAudio so a caller that starts without a draft records the global default, and a later switch cannot reach the call", () => {
    expect(sessionSettingsFrom(appSettings({ saveCallAudio: true })).saveCallAudio).toBe(true);
    expect(sessionSettingsFrom(appSettings({ saveCallAudio: false })).saveCallAudio).toBe(false);
  });
});

describe("resolveEffectiveAnswers (I2, task-5-review.md)", () => {
  function currentSession(answers: AnswerPreferences): CurrentSession {
    return {
      sessionId: "s1",
      profileSlug: "acme",
      startedAt: 0,
      settings: { ...DEFAULTS, answers },
    };
  }

  it("prefers the live session's own answers over the global preference", () => {
    const own = localAnswers("qwen3.5-9b-instruct");
    expect(resolveEffectiveAnswers(currentSession(own), GEMINI_ANSWERS)).toEqual(own);
  });

  it("falls back to the global preference when no session is active", () => {
    expect(resolveEffectiveAnswers(null, GEMINI_ANSWERS)).toEqual(GEMINI_ANSWERS);
  });
});

describe("recapAnswers", () => {
  it("recap uses answers.recap when present, else answers", () => {
    const withRecap: AnswerPreferences = {
      ...GEMINI_ANSWERS,
      options: { shortAnswer: { effort: "low" } },
      recap: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "qwen3.5-4b-instruct" },
    };

    expect(recapAnswers(withRecap)).toMatchObject({
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: "qwen3.5-4b-instruct",
      options: { shortAnswer: { effort: "low" } },
    });
    expect(recapAnswers(GEMINI_ANSWERS)).toEqual(GEMINI_ANSWERS);
  });
});

// `buildDigestProviderResolver`'s actual disk read — proven against real
// files under `sessionsRoot`, the same style the rest of this file uses for
// SessionManager (real `session.json`, never a mocked filesystem).
describe("readStoredSessionSettings", () => {
  it("returns a real session's own recorded settings", async () => {
    const settings = { ...DEFAULTS, answers: localAnswers("qwen3.5-4b-instruct") };
    const handle = await createSession(sessionsRoot, { profileSlug: "interview", settings });

    expect(await readStoredSessionSettings(sessionsRoot, handle.sessionId)).toEqual(settings);
  });

  it("reads a pre-ADR-0025 session's own answers through its retired transcription mode", async () => {
    const handle = await createSession(sessionsRoot, {
      profileSlug: "interview",
      settings: {
        ...DEFAULTS,
        transcriptionMode: "local-whisper",
        answers: localAnswers("qwen3.5-4b-instruct"),
      },
    });
    expect(await readStoredSessionSettings(sessionsRoot, handle.sessionId)).toMatchObject({
      transcriptionMode: "local-parakeet",
      answers: localAnswers("qwen3.5-4b-instruct"),
    });
  });

  it("returns null for a session id that does not exist", async () => {
    expect(await readStoredSessionSettings(sessionsRoot, "does-not-exist")).toBeNull();
  });

  it("returns null for a session written before the settings field existed (isSessionSettings rejects undefined)", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" }); // no settings
    expect(await readStoredSessionSettings(sessionsRoot, handle.sessionId)).toBeNull();
  });

  it("returns null for a corrupt/malformed settings record rather than throwing", async () => {
    const handle = await createSession(sessionsRoot, {
      profileSlug: "interview",
      settings: { reasoningMode: "not-a-real-mode" },
    });
    expect(await readStoredSessionSettings(sessionsRoot, handle.sessionId)).toBeNull();
  });
});

describe("buildAskProviderResolver / buildDigestProviderResolver (N1, task-5-rereview.md; New 1, task-5-rereview-2.md)", () => {
  function currentSession(answers: AnswerPreferences): CurrentSession {
    return {
      sessionId: "session-b",
      profileSlug: "session-b-profile",
      startedAt: 0,
      settings: { ...DEFAULTS, answers },
    };
  }

  // The bug this closes, proven from real session.json files on disk: every
  // digest resolved against the global default regardless of what the digested
  // session itself ran with — a session recorded on the local model still had
  // its digest fail for a missing Gemini key on a machine with no cloud
  // credentials at all. `buildDigestProviderResolver`'s `deps` type still has
  // no `getCurrentSession` to call (N1 stays fixed — see the tests below), but
  // it takes the `sessionId` being digested and reads *that* session's own
  // recorded settings via `getSessionSettings`, which is the actual fix.
  it("buildDigestProviderResolver resolves against the digested session's own recorded answers, not the global default", async () => {
    const calls: AnswerPreferences[] = [];
    const resolveProviderForDigest = buildDigestProviderResolver({
      getGlobalAnswers: () => GEMINI_ANSWERS,
      getSessionSettings: async (sessionId) => {
        expect(sessionId).toBe("session-a");
        return { ...DEFAULTS, answers: localAnswers("qwen3.5-4b-instruct") };
      },
      resolveProviderWithAnswers: async (_profile, answers) => {
        calls.push(answers);
        return OK_RESULT;
      },
    });

    await resolveProviderForDigest("session-a", { slug: "session-a-profile", confidential: false });

    expect(calls).toEqual([localAnswers("qwen3.5-4b-instruct")]);
  });

  it("buildDigestProviderResolver falls back to the global default when the stored session has no recorded settings (pre-field session, or a corrupt record)", async () => {
    const calls: AnswerPreferences[] = [];
    const resolveProviderForDigest = buildDigestProviderResolver({
      getGlobalAnswers: () => localAnswers(DEFAULT_LLM_MODEL_ID),
      // `null` stands in for both a session written before `settings`
      // existed and a record `isSessionSettings` rejects — `readStoredSessionSettings`
      // (the real dependency this fakes) collapses both to `null`.
      getSessionSettings: async () => null,
      resolveProviderWithAnswers: async (_profile, answers) => {
        calls.push(answers);
        return OK_RESULT;
      },
    });

    await resolveProviderForDigest("session-old", {
      slug: "session-a-profile",
      confidential: false,
    });

    expect(calls).toEqual([localAnswers(DEFAULT_LLM_MODEL_ID)]);
  });

  it("buildRecapProviderResolver uses answers.recap when present, else answers — its deps type has no getCurrentSession to call either", async () => {
    const calls: AnswerPreferences[] = [];
    let global: AnswerPreferences = {
      ...GEMINI_ANSWERS,
      recap: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "qwen3.5-4b-instruct" },
    };
    const resolveProviderForRecap = buildRecapProviderResolver({
      getGlobalAnswers: () => global,
      resolveProviderWithAnswers: async (_profile, answers) => {
        calls.push(answers);
        return OK_RESULT;
      },
    });

    await resolveProviderForRecap({ slug: "session-a-profile", confidential: false });
    global = GEMINI_ANSWERS;
    await resolveProviderForRecap({ slug: "session-a-profile", confidential: false });

    expect(calls.map(({ tier, vendor, modelId }) => ({ tier, vendor, modelId }))).toEqual([
      { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "qwen3.5-4b-instruct" },
      { tier: "BYOK", vendor: "GEMINI", modelId: "gemini-3.8-flash" },
    ]);
  });

  it("buildAskProviderResolver still prefers the live session's own answers, and the global ones without a session — round 1's fix, unregressed", async () => {
    const calls: AnswerPreferences[] = [];
    let session: CurrentSession | null = currentSession(localAnswers("qwen3.5-2b-instruct"));
    const resolveProviderForAsk = buildAskProviderResolver({
      getCurrentSession: () => session,
      getGlobalAnswers: () => GEMINI_ANSWERS,
      resolveProviderWithAnswers: async (_profile, answers) => {
        calls.push(answers);
        return OK_RESULT;
      },
    });

    await resolveProviderForAsk({ slug: "session-b-profile", confidential: false });
    session = null;
    await resolveProviderForAsk({ slug: "session-b-profile", confidential: false });

    expect(calls).toEqual([localAnswers("qwen3.5-2b-instruct"), GEMINI_ANSWERS]);
  });

  /**
   * Reproduces the re-reviewer's own probe against a real `SessionManager`,
   * updated for the digest-own-settings fix: session A starts and closes
   * with its own recorded local answers (its automatic digest completes),
   * session B then starts and becomes the live session with *different*
   * answers (BYOK/GEMINI, also the global preference, so it doubles as "the
   * wrong answer" for either failure mode below), and A's digest is manually
   * retried (`generateDigest`, History's "Generate summary") while B is live.
   * The correct resolution is A's own recorded answers — a resolver that
   * (incorrectly) read the live session, or one that (incorrectly, the
   * pre-this-task bug) fell back to the global default, would both produce
   * BYOK/GEMINI here and this test would catch either. `getSessionSettings`
   * is wired to the real `readStoredSessionSettings`, reading A's actual
   * `session.json` off `sessionsRoot` — not a fake.
   */
  it("a manual digest retry for session A, while session B is live with different answers, resolves against A's OWN recorded answers — never B's live answers, and never the global default either", async () => {
    const calls: AnswerPreferences[] = [];
    let manager!: SessionManager;
    let onFinished: (() => void) | null = null;
    const nextDigestFinished = (): Promise<void> =>
      new Promise((resolve) => {
        onFinished = resolve;
      });

    // No `getCurrentSession` here at all — `manager` is in scope (used
    // below, to start/close sessions), but `buildDigestProviderResolver`'s
    // own parameter type has no field that could read it (New 1,
    // task-5-rereview-2.md). `getSessionSettings` only ever reads the *named*
    // `sessionId` it is called with — never "whichever session is live."
    const resolveProviderForDigest = buildDigestProviderResolver({
      getGlobalAnswers: () => GEMINI_ANSWERS,
      getSessionSettings: (sessionId) => readStoredSessionSettings(sessionsRoot, sessionId),
      resolveProviderWithAnswers: async (_profile, answers) => {
        calls.push(answers);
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
        await deps.resolveProvider(sessionId, { slug: sessionId, confidential: false });
        return { kind: "complete", summary: "x" } as DigestRunOutcome;
      },
      onDigestFinished: () => onFinished?.(),
    });

    let digestFinished = nextDigestFinished();
    const { sessionId: sessionAId } = await manager.startSession("session-a-profile", {
      ...DEFAULTS,
      answers: localAnswers("qwen3.5-2b-instruct"),
    });
    await manager.closeSession();
    await digestFinished; // session A's own automatic digest, triggered by closeSession
    calls.length = 0; // not what this test is about — only the manual retry below is

    // Session B is now live, with its own answers — deliberately different
    // from A's, and deliberately the same as the global default, so a
    // resolver that fell back to either wrong source would produce the same
    // wrong answer.
    await manager.startSession("session-b-profile", {
      ...DEFAULTS,
      answers: { ...GEMINI_ANSWERS, vendor: "OPENAI", modelId: "gpt-6.1-sol" },
    });

    digestFinished = nextDigestFinished();
    await manager.generateDigest(sessionAId);
    await digestFinished;

    expect(calls).toEqual([localAnswers("qwen3.5-2b-instruct")]);
  });

  // ADR-0069: whether a recorded choice can run now is the answering tree's
  // call, made when the provider is resolved — the digest resolver passes the
  // recorded choice through untouched, a stored CLOUD/YUI one included.
  it("buildDigestProviderResolver passes a session recorded on CLOUD/YUI through for the tree to resolve", async () => {
    const cloud: AnswerPreferences = {
      version: 1,
      tier: "CLOUD",
      vendor: "YUI",
      modelId: "yui-cloud",
      localModelId: DEFAULT_LLM_MODEL_ID,
    };
    const calls: AnswerPreferences[] = [];
    const resolveProviderForDigest = buildDigestProviderResolver({
      getGlobalAnswers: () => localAnswers(DEFAULT_LLM_MODEL_ID),
      getSessionSettings: async () => ({ ...DEFAULTS, answers: cloud }),
      resolveProviderWithAnswers: async (_profile, answers) => {
        calls.push(answers);
        return OK_RESULT;
      },
    });

    await resolveProviderForDigest("session-cloud", { slug: "p", confidential: false });

    expect(calls).toEqual([cloud]);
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

  it("startSession keeps kind solo and its microphone-only audio intact, on the live session and on disk", async () => {
    // The microphone-only forcing happens in session.ipc.ts (tested there);
    // the manager must store and return whatever it is given, kind included.
    const soloSettings: SessionSettings = { ...DEFAULTS, audioMode: "microphone", kind: "solo" };
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
    });

    const { sessionId } = await manager.startSession("interview", soloSettings);

    expect(manager.getCurrentSession()?.settings).toMatchObject({
      kind: "solo",
      audioMode: "microphone",
    });
    expect((await readStoredSessionSettings(sessionsRoot, sessionId))?.kind).toBe("solo");
    const listed = (await listSessions(sessionsRoot)).find((s) => s.sessionId === sessionId);
    expect(sessionKindOf(listed?.settings)).toBe("solo");
  });

  it("startSession records the profile's confidential flag on the session, and nothing for a plain or missing profile", async () => {
    await createProfile(profilesRoot, { name: "Secret", confidential: true });
    await createProfile(profilesRoot, { name: "Plain", confidential: false });
    // One manager per session: closing one would start a detached digest
    // that outlives the test's temp folders.
    const start = async (slug: string) => {
      const manager = new SessionManager({
        sessionsRoot,
        profilesRoot,
        resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
        defaultSettings: () => DEFAULTS,
      });
      const { sessionId } = await manager.startSession(slug);
      return (await readSessionMetadata(sessionsRoot, sessionId))?.confidential;
    };

    expect(await start("secret")).toBe(true);
    expect(await start("plain")).toBeUndefined();
    expect(await start("no-such-profile")).toBeUndefined();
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

  it("bindCurrentSession writes into the session current when it was bound, and refuses once that session is gone (ADR-0033)", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async () => ({ kind: "complete", summary: "x" }) satisfies DigestRunOutcome,
    });
    await manager.startSession("interview");
    const bound = manager.bindCurrentSession();

    await bound.eventLog.append({ t: 1, kind: "speech", speaker: "them", text: "first" });
    expect(bound.getSessionDir()).toBe(manager.getSessionDir());

    await manager.closeSession();
    await manager.startSession("meeting");

    await expect(
      bound.eventLog.append({ t: 2, kind: "speech", speaker: "them", text: "late" }),
    ).rejects.toThrow(/no longer active/);
    expect(bound.getSessionDir()).toBeNull();
    await expect(manager.eventLog.readAll()).resolves.toEqual([]);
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

  it("closeSession writes resolved speaker labels into transcript.md and passes speakers to the digest (ADR-0096)", async () => {
    const captured: {
      loadSpeakers?: (sessionId: string) => Promise<unknown>;
    } = {};
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async (_sessionId, deps) => {
        captured.loadSpeakers = deps.loadSpeakers;
        return { kind: "complete", summary: "x" } satisfies DigestRunOutcome;
      },
    });
    const { sessionId } = await manager.startSession("interview");
    await manager.eventLog.append({
      t: 1,
      kind: "speech",
      speaker: "them",
      text: "hi",
      voiceId: "them:1",
    });
    const speakers = { ...emptySessionSpeakers(), labels: { "them:1": { name: "Ana" } } };
    await writeFile(
      join(sessionDir(sessionsRoot, sessionId), "speakers.json"),
      JSON.stringify(speakers),
    );

    await manager.closeSession();

    await vi.waitFor(() => expect(captured.loadSpeakers).toBeDefined());
    expect(await readTranscript(sessionsRoot, sessionId)).toContain("**Ana**");
    expect(await captured.loadSpeakers!(sessionId)).toEqual(speakers);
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

  it("abortDigests aborts the signal of an in-flight digest (spec D10: app quit)", async () => {
    let digestSignal: AbortSignal | undefined;
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: (_sessionId, deps) => {
        digestSignal = deps.signal;
        return new Promise<DigestRunOutcome>(() => {});
      },
    });
    await manager.startSession("interview");
    await manager.closeSession();
    await Promise.resolve();

    expect(digestSignal?.aborted).toBe(false);
    manager.abortDigests();
    expect(digestSignal?.aborted).toBe(true);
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

  // History's "Retry summary" for a pending-with-error digest: D24 already
  // allows this session more attempts, so the retry spends one of them
  // instead of handing out a fresh cycle — the attempt count is the proof.
  it("retries a pending-with-error digest below the cap WITHOUT resetting its attempt count", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      endedAt: 2000,
      digest: { status: "pending", attempts: 2, lastError: "No Gemini API key is configured yet" },
    }));

    const seenAttempts: number[] = [];
    let finished!: () => void;
    const done = new Promise<void>((resolve) => {
      finished = resolve;
    });
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async (sessionId) => {
        seenAttempts.push((await readSessionMetadata(sessionsRoot, sessionId))!.digest.attempts);
        return { kind: "complete", summary: "retried" };
      },
      onDigestFinished: () => finished(),
    });

    await manager.generateDigest(handle.sessionId);
    await done;

    expect(seenAttempts).toEqual([2]);
  });

  it("resets a pending mark already AT the cap (a crash mid-last-attempt) so the retry can run at all", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      endedAt: 2000,
      digest: { status: "pending", attempts: 3 },
    }));

    const seenAttempts: number[] = [];
    let finished!: () => void;
    const done = new Promise<void>((resolve) => {
      finished = resolve;
    });
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async (sessionId) => {
        seenAttempts.push((await readSessionMetadata(sessionsRoot, sessionId))!.digest.attempts);
        return { kind: "complete", summary: "retried" };
      },
      onDigestFinished: () => finished(),
    });

    await manager.generateDigest(handle.sessionId);
    await done;

    expect(seenAttempts).toEqual([0]);
  });
});

describe("SessionManager — redigestFailedSessions (the bulk way back for the back catalogue)", () => {
  async function storedSession(
    profileSlug: string,
    startedAt: number,
    digest: SessionDigestState,
  ): Promise<string> {
    const handle = await createSession(sessionsRoot, { profileSlug, startedAt });
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      endedAt: startedAt + 1,
      digest,
    }));
    return handle.sessionId;
  }

  it("queues exactly the failed and pending-with-error sessions — never complete, refused, or genuinely in-flight ones — and runs them one after another, each reset only when it needs to be", async () => {
    const failed = await storedSession("a", 5000, {
      status: "failed",
      attempts: 3,
      lastError: "boom",
    });
    const pendingWithError = await storedSession("b", 4000, {
      status: "pending",
      attempts: 1,
      lastError: "boom",
    });
    await storedSession("c", 3000, { status: "complete", attempts: 1, completedAt: 3001 });
    await storedSession("d", 2000, { status: "refused", attempts: 1, lastError: "confidential" });
    await storedSession("e", 1000, { status: "pending", attempts: 1 });

    const order: { sessionId: string; attempts: number }[] = [];
    let concurrent = 0;
    let maxConcurrent = 0;
    const finished: string[] = [];
    let allDone!: () => void;
    const done = new Promise<void>((resolve) => {
      allDone = resolve;
    });

    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async (sessionId) => {
        concurrent += 1;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        order.push({
          sessionId,
          attempts: (await readSessionMetadata(sessionsRoot, sessionId))!.digest.attempts,
        });
        await new Promise((resolve) => setTimeout(resolve, 5));
        concurrent -= 1;
        return { kind: "complete", summary: "bulk" };
      },
      onDigestFinished: (sessionId) => {
        finished.push(sessionId);
        if (finished.length === 2) allDone();
      },
    });

    const queued = await manager.redigestFailedSessions();
    expect(queued).toEqual([failed, pendingWithError]);

    await done;
    // Sequential, in the order queued; the terminal one was reset (attempts
    // back at 0), the pending-with-error one kept its count (D24).
    expect(order).toEqual([
      { sessionId: failed, attempts: 0 },
      { sessionId: pendingWithError, attempts: 1 },
    ]);
    expect(maxConcurrent).toBe(1);
  });

  it("gives every bulk run the same abortable signal as an automatic digest, and stops the loop when the app quits", async () => {
    const first = await storedSession("a", 5000, { status: "failed", attempts: 3, lastError: "x" });
    const second = await storedSession("b", 4000, {
      status: "pending",
      attempts: 1,
      lastError: "x",
    });

    const started: string[] = [];
    let firstSignal: AbortSignal | undefined;
    let firstStarted!: () => void;
    const firstRunning = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    let finishedCount = 0;
    let firstDone!: () => void;
    const firstFinished = new Promise<void>((resolve) => {
      firstDone = resolve;
    });
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: (sessionId, deps) => {
        started.push(sessionId);
        firstSignal = deps.signal;
        firstStarted();
        return new Promise<DigestRunOutcome>((resolve) => {
          deps.signal?.addEventListener("abort", () =>
            resolve({ kind: "error", message: "cancelled" }),
          );
        });
      },
      onDigestFinished: () => {
        finishedCount += 1;
        firstDone();
      },
    });

    await expect(manager.redigestFailedSessions()).resolves.toEqual([first, second]);
    await firstRunning;
    expect(firstSignal?.aborted).toBe(false);

    manager.abortDigests();
    await firstFinished;
    // Let the loop take its next turn: it must not start the second session.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(firstSignal?.aborted).toBe(true);
    expect(started).toEqual([first]);
    expect(finishedCount).toBe(1);
    const untouched = await readSessionMetadata(sessionsRoot, second);
    expect(untouched?.digest).toEqual({ status: "pending", attempts: 1, lastError: "x" });
  });

  it("skips a queued session whose digest started running meanwhile, without resetting its mark", async () => {
    const head = await storedSession("a", 5000, { status: "failed", attempts: 3, lastError: "x" });
    const running = await storedSession("b", 4000, {
      status: "pending",
      attempts: 1,
      lastError: "x",
    });
    const started: string[] = [];
    const gates = new Map<string, () => void>();
    const gateFor = (id: string): Promise<void> =>
      new Promise<void>((resolve) => gates.set(id, resolve));
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async (sessionId) => {
        started.push(sessionId);
        if (sessionId === running) {
          // What the real runSessionDigest does when its last attempt starts.
          await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
            ...current,
            digest: { status: "pending", attempts: DIGEST_MAX_ATTEMPTS },
          }));
        }
        await gateFor(sessionId);
        return { kind: "complete", summary: "x" };
      },
    });

    await expect(manager.redigestFailedSessions()).resolves.toEqual([head, running]);
    await vi.waitFor(() => expect(started).toEqual([head]));
    // While the loop is parked on `head`, `running` starts on its own (an
    // automatic resume): its mark is a genuine last attempt, {pending, cap}.
    await manager.generateDigest(running);
    await vi.waitFor(async () =>
      expect((await readSessionMetadata(sessionsRoot, running))!.digest.attempts).toBe(
        DIGEST_MAX_ATTEMPTS,
      ),
    );
    gates.get(head)!();
    // The loop reaches `running`: it must skip, not reset it to attempts 0.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(started).toEqual([head, running]);
    const mark = (await readSessionMetadata(sessionsRoot, running))!.digest;
    expect(mark).toEqual({ status: "pending", attempts: DIGEST_MAX_ATTEMPTS });
    gates.get(running)!();
  });

  it("answers a queued id whose session vanished, so a waiting renderer is never stranded", async () => {
    const first = await storedSession("a", 5000, { status: "failed", attempts: 3, lastError: "x" });
    const gone = await storedSession("b", 4000, { status: "failed", attempts: 3, lastError: "x" });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const finished: Array<{ sessionId: string; outcome: DigestRunOutcome }> = [];
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async () => {
        await gate;
        return { kind: "complete", summary: "x" };
      },
      onDigestFinished: (sessionId, outcome) => finished.push({ sessionId, outcome }),
    });
    await expect(manager.redigestFailedSessions()).resolves.toEqual([first, gone]);
    // The loop is parked on the first session; the second vanishes meanwhile.
    await rm(join(sessionsRoot, gone), { recursive: true, force: true });
    release();

    await vi.waitFor(() =>
      expect(finished).toEqual([
        { sessionId: first, outcome: { kind: "complete", summary: "x" } },
        { sessionId: gone, outcome: { kind: "skipped", reason: "not-found" } },
      ]),
    );
  });

  it("queues nothing when no digest awaits a retry", async () => {
    await storedSession("c", 3000, { status: "complete", attempts: 1, completedAt: 3001 });
    const runDigest = vi.fn(async () => ({ kind: "complete", summary: "x" }) as DigestRunOutcome);
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest,
    });

    await expect(manager.redigestFailedSessions()).resolves.toEqual([]);
    expect(runDigest).not.toHaveBeenCalled();
  });
});

describe("SessionManager — resummarize (Summarize again / Summarize missing)", () => {
  async function stored(startedAt: number, digest: SessionDigestState): Promise<string> {
    const handle = await createSession(sessionsRoot, { profileSlug: "a", startedAt });
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      endedAt: startedAt + 1,
      digest,
    }));
    return handle.sessionId;
  }

  it("F7: three calls to summarize never have more than one digest in flight at once", async () => {
    const complete: SessionDigestState = { status: "complete", attempts: 1, completedAt: 1 };
    const ids = [
      await stored(3000, complete),
      await stored(2000, { status: "failed", attempts: 3, lastError: "x" }),
      await stored(1000, complete),
    ];
    let concurrent = 0;
    let maxConcurrent = 0;
    const ran: { sessionId: string; attempts: number }[] = [];
    const finished: string[] = [];
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async (sessionId) => {
        concurrent += 1;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        ran.push({
          sessionId,
          attempts: (await readSessionMetadata(sessionsRoot, sessionId))!.digest.attempts,
        });
        await new Promise((resolve) => setTimeout(resolve, 5));
        concurrent -= 1;
        return { kind: "complete", summary: "again" };
      },
      onDigestFinished: (sessionId) => finished.push(sessionId),
    });

    await expect(manager.resummarize(ids)).resolves.toEqual(ids);
    await vi.waitFor(() => expect(finished).toHaveLength(3));

    expect(maxConcurrent).toBe(1);
    // Each one was reset to a fresh cycle right before its own run.
    expect(ran).toEqual(ids.map((sessionId) => ({ sessionId, attempts: 0 })));
  });

  it("F7: a complete digest that already has its digest.md is not reset or re-run", async () => {
    const kept = await stored(2000, { status: "complete", attempts: 1, completedAt: 2 });
    await writeSessionDigest(sessionsRoot, kept, "Kept summary.");
    const missing = await stored(1000, { status: "complete", attempts: 1, completedAt: 1 });
    const runDigest = vi.fn(
      async (_id: string) => ({ kind: "complete", summary: "x" }) as DigestRunOutcome,
    );
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest,
    });

    await expect(manager.resummarize([kept, missing, "../escape", "nope"])).resolves.toEqual([
      missing,
    ]);
    await vi.waitFor(() => expect(runDigest).toHaveBeenCalledTimes(1));
    expect(runDigest.mock.calls[0]![0]).toBe(missing);
    expect((await readSessionMetadata(sessionsRoot, kept))?.digest).toEqual({
      status: "complete",
      attempts: 1,
      completedAt: 2,
    });
  });
});

describe("SessionManager — a running last attempt is never reset, an interrupted one is settled", () => {
  async function stored(digest: SessionDigestState): Promise<string> {
    const handle = await createSession(sessionsRoot, { profileSlug: "a", startedAt: 1000 });
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      endedAt: 1001,
      digest,
    }));
    return handle.sessionId;
  }

  it("a second Retry during an in-flight last attempt leaves its mark untouched", async () => {
    const sessionId = await stored({
      status: "pending",
      attempts: DIGEST_MAX_ATTEMPTS,
      lastError: "x",
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const runDigest = vi.fn(async (id: string) => {
      await updateSessionMetadata(sessionsRoot, id, (current) => ({
        ...current,
        digest: { status: "pending", attempts: DIGEST_MAX_ATTEMPTS },
      }));
      await gate;
      return { kind: "complete", summary: "x" } as DigestRunOutcome;
    });
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest,
    });

    await manager.generateDigest(sessionId);
    await vi.waitFor(async () =>
      expect((await readSessionMetadata(sessionsRoot, sessionId))!.digest.attempts).toBe(
        DIGEST_MAX_ATTEMPTS,
      ),
    );
    await manager.generateDigest(sessionId);

    const mark = (await readSessionMetadata(sessionsRoot, sessionId))!.digest;
    expect(mark.attempts).toBe(DIGEST_MAX_ATTEMPTS);
    expect(runDigest).toHaveBeenCalledTimes(1);
    release();
  });

  it("on launch, an at-cap pending mark with nothing running becomes failed, with an error", async () => {
    const bare = await stored({ status: "pending", attempts: DIGEST_MAX_ATTEMPTS });
    const runDigest = vi.fn(async () => ({ kind: "complete", summary: "x" }) as DigestRunOutcome);
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest,
    });

    await expect(manager.resumePendingDigests()).resolves.toEqual([]);

    const mark = (await readSessionMetadata(sessionsRoot, bare))!.digest;
    expect(mark).toEqual({
      status: "failed",
      attempts: DIGEST_MAX_ATTEMPTS,
      lastError: DIGEST_INTERRUPTED_MESSAGE,
    });
    expect(runDigest).not.toHaveBeenCalled();
    expect(digestAwaitsRetry(mark)).toBe(true);
  });
});

describe("SessionManager — the call recap follows the digest (ADR-0082)", () => {
  it("marks the recap pending at close, then runs it only after the digest finished", async () => {
    const order: string[] = [];
    let releaseDigest: (() => void) | null = null;
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: () =>
        new Promise<DigestRunOutcome>((resolve) => {
          order.push("digest-started");
          releaseDigest = () => {
            order.push("digest-finished");
            resolve({ kind: "complete", summary: "x" });
          };
        }),
      callRecap: {
        markPendingAtClose: async () => {
          order.push("recap-marked");
        },
        runAfterDigest: async () => {
          order.push("recap-run");
        },
      },
    });
    await manager.startSession("interview");
    const { sessionId } = (await manager.closeSession())!;
    expect(order).toEqual(["recap-marked", "digest-started"]);
    expect(manager.isDigestInFlight(sessionId)).toBe(true);

    releaseDigest!();
    await vi.waitFor(() => expect(order).toContain("recap-run"));
    expect(order).toEqual(["recap-marked", "digest-started", "digest-finished", "recap-run"]);
    expect(manager.isDigestInFlight(sessionId)).toBe(false);
  });

  it("a recap mark that fails to write never fails the close", async () => {
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async () => ({ kind: "complete", summary: "x" }),
      callRecap: {
        markPendingAtClose: async () => {
          throw new Error("disk full");
        },
        runAfterDigest: async () => {},
      },
    });
    await manager.startSession("interview");
    await expect(manager.closeSession()).resolves.toMatchObject({ sessionId: expect.any(String) });
  });
});

describe("SessionManager — Stage B refinement before recap (ADR-0096)", () => {
  it("awaits refinement after the digest and before the recap", async () => {
    const order: string[] = [];
    let releaseDigest: (() => void) | null = null;
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: () =>
        new Promise<DigestRunOutcome>((resolve) => {
          order.push("digest");
          releaseDigest = () => resolve({ kind: "complete", summary: "x" });
        }),
      diarizationRefinement: {
        refineBeforeRecap: async () => {
          order.push("refine");
        },
      },
      callRecap: {
        markPendingAtClose: async () => {},
        runAfterDigest: async () => {
          order.push("recap");
        },
      },
    });
    await manager.startSession("interview");
    await manager.closeSession();
    expect(order).toEqual(["digest"]);
    releaseDigest!();
    await vi.waitFor(() => expect(order).toContain("recap"));
    expect(order).toEqual(["digest", "refine", "recap"]);
  });

  it("a refinement failure still lets the recap run with live labels", async () => {
    const order: string[] = [];
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      runDigest: async () => {
        order.push("digest");
        return { kind: "complete", summary: "x" };
      },
      diarizationRefinement: {
        refineBeforeRecap: async () => {
          order.push("refine");
          throw new Error("boom");
        },
      },
      callRecap: {
        markPendingAtClose: async () => {},
        runAfterDigest: async () => {
          order.push("recap");
        },
      },
    });
    await manager.startSession("interview");
    await manager.closeSession();
    await vi.waitFor(() => expect(order).toContain("recap"));
    expect(order).toEqual(["digest", "refine", "recap"]);
  });

  it("continueSession cancels an in-flight Stage B refinement and skips the recap", async () => {
    let signal: AbortSignal | undefined;
    let started!: () => void;
    const refinementStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const runAfterDigest = vi.fn(async () => {});
    const runner = new RefinementRunner({
      sessionsRoot,
      userData: join(sessionsRoot, "user-data"),
      isEnabled: () => true,
      modelsInstalled: () => true,
      binaryReady: () => true,
      diarizeTrack: (request: DiarizeTrackRequest) => {
        signal = request.signal;
        started();
        return new Promise<never>((_resolve, reject) => {
          request.signal.addEventListener("abort", () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          );
        });
      },
    });
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      getCallAudioMs: async () => 0,
      runDigest: async () => ({ kind: "complete", summary: "x" }),
      diarizationRefinement: {
        refineBeforeRecap: (sessionId) => runner.refineBeforeRecap(sessionId),
        cancel: (sessionId) => runner.cancel(sessionId),
      },
      callRecap: {
        markPendingAtClose: async () => {},
        runAfterDigest,
      },
    });
    const { sessionId } = await manager.startSession("interview");
    const audioDir = join(sessionsRoot, sessionId, CALL_AUDIO_DIR_NAME);
    const partIndex = 0;
    await mkdir(join(audioDir, callAudioPartDirName(partIndex)), { recursive: true });
    await writeFile(join(audioDir, callAudioPartDirName(partIndex), CALL_AUDIO_FILENAME), "mka");
    await writeFile(
      join(audioDir, CALL_AUDIO_MANIFEST_FILENAME),
      JSON.stringify({
        version: 1,
        status: "complete",
        codec: "opus",
        sampleRate: 48_000,
        bitrate: 32_000,
        peaksPerSecond: 50,
        parts: [
          {
            index: partIndex,
            startedAt: 0,
            durationMs: 10_000,
            tracks: [{ track: "them", source: "system", device: null }],
            gaps: [],
            bytes: 3,
            audioBytes: 3,
            peaksBytes: 0,
          },
        ],
      }),
    );
    await manager.closeSession();
    await refinementStarted;
    expect(signal?.aborted).toBe(false);

    await expect(manager.continueSession(sessionId)).resolves.toEqual({ ok: true, sessionId });
    expect(signal?.aborted).toBe(true);
    await vi.waitFor(() => expect(runner.isScheduled(sessionId)).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(runAfterDigest).not.toHaveBeenCalled();
  });

  it("continueSession while the digest runs skips both Stage B and the recap", async () => {
    const refineBeforeRecap = vi.fn(async () => {});
    const runAfterDigest = vi.fn(async () => {});
    let digestStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      digestStarted = resolve;
    });
    let releaseDigest!: () => void;
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => OK_RESULT),
      defaultSettings: () => DEFAULTS,
      getCallAudioMs: async () => 0,
      runDigest: () =>
        new Promise<DigestRunOutcome>((resolve) => {
          digestStarted();
          releaseDigest = () => resolve({ kind: "complete", summary: "x" });
        }),
      diarizationRefinement: { refineBeforeRecap },
      callRecap: {
        markPendingAtClose: async () => {},
        runAfterDigest,
      },
    });
    const { sessionId } = await manager.startSession("interview");
    await manager.closeSession();
    await started;

    await expect(manager.continueSession(sessionId)).resolves.toEqual({ ok: true, sessionId });
    releaseDigest!();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(refineBeforeRecap).not.toHaveBeenCalled();
    expect(runAfterDigest).not.toHaveBeenCalled();
  });
});
