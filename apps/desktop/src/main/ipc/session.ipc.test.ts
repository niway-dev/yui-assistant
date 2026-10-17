import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSession,
  readSessionMetadata,
  updateSessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import { BrowserWindow, ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type CurrentSession, type SessionSettings } from "@shared/types";
import { fakeDigestProviderResolver, SessionManager } from "../session/session-manager";
import { registerSessionIpc } from "./session.ipc";

/** Same pattern as `transcription.ipc.test.ts`: unit-test a module that calls live Electron APIs (`ipcMain.handle`, `BrowserWindow.getAllWindows`) without a live Electron process. */
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn() },
}));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function getHandlers(): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    handlers.set(call[0] as string, call[1] as Handler);
  }
  return handlers;
}

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = getHandlers().get(channel);
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return handler({}, ...args) as Promise<T>;
}

const DEFAULTS: SessionSettings = {
  audioMode: "both",
  captureDisplayId: null,
  transcriptionMode: "local-parakeet",
  reasoningMode: "gemini",
};

let sessionsRoot: string;
let profilesRoot: string;
let sentTo: { channel: string; payload: unknown }[];

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-desktop-session-ipc-sessions-"));
  profilesRoot = await mkdtemp(join(tmpdir(), "overlay-desktop-session-ipc-profiles-"));
  vi.mocked(ipcMain.handle).mockClear();

  sentTo = [];
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
    {
      webContents: {
        send: (channel: string, payload: unknown) => sentTo.push({ channel, payload }),
      },
      // only the one member above is ever touched by this module
    } as unknown as InstanceType<typeof BrowserWindow>,
  ]);
});

afterEach(async () => {
  await rm(sessionsRoot, { recursive: true, force: true });
  await rm(profilesRoot, { recursive: true, force: true });
});

function makeManager(): SessionManager {
  return new SessionManager({
    sessionsRoot,
    profilesRoot,
    resolveProvider: fakeDigestProviderResolver(async () => ({
      ok: true,
      port: { sendToProvider: () => (async function* () {})() },
      modelId: "fake",
      reasoningMode: "gemini",
    })),
    runDigest: async () => ({ kind: "complete", summary: "x" }),
    defaultSettings: () => DEFAULTS,
  });
}

describe("registerSessionIpc", () => {
  it("session:get-current is null before any session starts", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });
    await expect(invoke("session:get-current")).resolves.toBeNull();
  });

  it("session:start rejects a non-string/empty profile slug before touching the manager", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });
    await expect(invoke("session:start", 42)).rejects.toThrow(/expects a non-empty profile slug/);
    await expect(invoke("session:start", "")).rejects.toThrow(/expects a non-empty profile slug/);
  });

  it("session:start creates a real session, and session:get-current reflects it", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });

    const result = await invoke<{ sessionId: string }>("session:start", "interview");
    expect(result.sessionId).toBeTypeOf("string");

    const current = await invoke<CurrentSession | null>("session:get-current");
    // `startedAt` is a real timestamp (`SessionManager.getCurrentSession()`),
    // so it can only be checked by type, not by exact value; `settings` is
    // resolved to the injected `defaultSettings()` since this call started
    // the session without its own settings (spec "Per-session settings
    // versus defaults").
    expect(current).toMatchObject({ sessionId: result.sessionId, profileSlug: "interview" });
    expect(current?.startedAt).toBeTypeOf("number");
    expect(current?.settings).toEqual({
      audioMode: "both",
      captureDisplayId: null,
      transcriptionMode: "local-parakeet",
      reasoningMode: "gemini",
    });
  });

  /**
   * Owner decision (2026-10-13): a session never starts on a transcription
   * mode nothing implements. It used to start and look like it was listening.
   */
  it("session:start refuses a transcription mode no engine implements, and creates nothing", async () => {
    registerSessionIpc({
      sessionsRoot,
      sessionManager: makeManager(),
      transcriptionModeAvailable: (mode) => mode === "local-parakeet",
      defaultTranscriptionMode: () => "gemini-live",
    });

    await expect(
      invoke(IPC_CHANNELS.sessionStart, "interview", {
        ...DEFAULTS,
        transcriptionMode: "gemini-live",
      }),
    ).rejects.toThrow(/gemini-live.*not built/);
    // No settings sent: the default it would inherit is checked the same way.
    await expect(invoke(IPC_CHANNELS.sessionStart, "interview")).rejects.toThrow(/not built/);
    expect(await invoke(IPC_CHANNELS.sessionGetCurrent)).toBeNull();

    await expect(invoke(IPC_CHANNELS.sessionStart, "interview", DEFAULTS)).resolves.toMatchObject({
      sessionId: expect.any(String),
    });
  });

  it("session:close returns instantly (the manager's own digest is fired, not awaited) and reports the closed session id", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });
    const { sessionId } = await invoke<{ sessionId: string }>("session:start", "interview");

    await expect(invoke("session:close")).resolves.toEqual({ sessionId });
    await expect(invoke("session:get-current")).resolves.toBeNull();
  });

  it("session:close is null when no session is active", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });
    await expect(invoke("session:close")).resolves.toBeNull();
  });

  it("session:close on an already-idle session broadcasts nothing and never fires onClosed", async () => {
    const onClosed = vi.fn();
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager(), onClosed });

    await expect(invoke(IPC_CHANNELS.sessionClose)).resolves.toBeNull();

    expect(sentTo).toEqual([]);
    expect(onClosed).not.toHaveBeenCalled();
  });

  it("session:list-history lists real stored sessions", async () => {
    await createSession(sessionsRoot, { profileSlug: "interview", startedAt: 1000 });
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });

    const list = await invoke<Array<{ profileSlug: string }>>("session:list-history");
    expect(list).toHaveLength(1);
    expect(list[0]?.profileSlug).toBe("interview");
  });

  it("session:get-events rejects a non-string sessionId, and reads a real stored session's events otherwise", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });

    await expect(invoke("session:get-events", 1)).rejects.toThrow(/expects a non-empty sessionId/);
    await expect(invoke("session:get-events", handle.sessionId)).resolves.toEqual([]);
  });

  it("session:generate-digest rejects a non-string sessionId", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });
    await expect(invoke("session:generate-digest", null)).rejects.toThrow(
      /expects a non-empty sessionId/,
    );
  });

  it("session:generate-digest resets a failed session and re-attempts its digest", async () => {
    const handle = await createSession(sessionsRoot, { profileSlug: "interview" });
    await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
      ...current,
      endedAt: 2000,
      digest: { status: "failed", attempts: 3, lastError: "boom" },
    }));

    const runDigest = vi.fn(async () => ({ kind: "complete", summary: "retried" }) as const);
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => ({
        ok: true,
        port: { sendToProvider: () => (async function* () {})() },
        modelId: "fake",
        reasoningMode: "gemini",
      })),
      runDigest,
      defaultSettings: () => DEFAULTS,
    });
    registerSessionIpc({ sessionsRoot, sessionManager: manager });

    await invoke("session:generate-digest", handle.sessionId);
    await Promise.resolve();
    await Promise.resolve();

    expect(runDigest).toHaveBeenCalledWith(handle.sessionId, expect.anything());
  });

  it("session:redigest-failed answers with the ids it queued — failed and pending-with-error sessions, nothing else", async () => {
    const failed = await createSession(sessionsRoot, { profileSlug: "a", startedAt: 3000 });
    await updateSessionMetadata(sessionsRoot, failed.sessionId, (current) => ({
      ...current,
      endedAt: 3001,
      digest: { status: "failed", attempts: 3, lastError: "boom" },
    }));
    const pendingWithError = await createSession(sessionsRoot, {
      profileSlug: "b",
      startedAt: 2000,
    });
    await updateSessionMetadata(sessionsRoot, pendingWithError.sessionId, (current) => ({
      ...current,
      endedAt: 2001,
      digest: { status: "pending", attempts: 1, lastError: "boom" },
    }));
    const complete = await createSession(sessionsRoot, { profileSlug: "c", startedAt: 1000 });
    await updateSessionMetadata(sessionsRoot, complete.sessionId, (current) => ({
      ...current,
      endedAt: 1001,
      digest: { status: "complete", attempts: 1, completedAt: 1002 },
    }));

    // The bulk run is detached from the IPC answer (D24: never wait on a
    // model call), so wait for both outcomes before the temp dir is removed.
    const finished: string[] = [];
    let allDone!: () => void;
    const done = new Promise<void>((resolve) => {
      allDone = resolve;
    });
    const manager = new SessionManager({
      sessionsRoot,
      profilesRoot,
      resolveProvider: fakeDigestProviderResolver(async () => ({
        ok: true,
        port: { sendToProvider: () => (async function* () {})() },
        modelId: "fake",
        reasoningMode: "gemini",
      })),
      runDigest: async () => ({ kind: "complete", summary: "x" }),
      defaultSettings: () => DEFAULTS,
      onDigestFinished: (sessionId) => {
        finished.push(sessionId);
        if (finished.length === 2) allDone();
      },
    });
    registerSessionIpc({ sessionsRoot, sessionManager: manager });

    await expect(invoke("session:redigest-failed")).resolves.toEqual({
      sessionIds: [failed.sessionId, pendingWithError.sessionId],
    });
    await done;
    expect(finished).toEqual([failed.sessionId, pendingWithError.sessionId]);
  });

  it("onStarted is called with the new session id after session:start", async () => {
    const onStarted = vi.fn();
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager(), onStarted });

    const { sessionId } = await invoke<{ sessionId: string }>("session:start", "interview");

    expect(onStarted).toHaveBeenCalledWith(sessionId);
  });

  it("onStarted never fires for a rejected session:start", async () => {
    const onStarted = vi.fn();
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager(), onStarted });

    await expect(invoke("session:start", "")).rejects.toThrow(/expects a non-empty profile slug/);
    expect(onStarted).not.toHaveBeenCalled();
  });

  it("onClosing is awaited before the durable close runs", async () => {
    const calls: string[] = [];
    const sessionManager = makeManager();
    const closeSession = sessionManager.closeSession.bind(sessionManager);
    vi.spyOn(sessionManager, "closeSession").mockImplementation(() => {
      calls.push("closeSession");
      return closeSession();
    });

    registerSessionIpc({
      sessionsRoot,
      sessionManager,
      onClosing: async () => {
        // A tick before recording: an un-awaited hook would let `closeSession`
        // record first, which is exactly what this asserts against.
        await Promise.resolve();
        calls.push("onClosing");
      },
    });

    const { sessionId } = await invoke<{ sessionId: string }>("session:start", "interview");
    await expect(invoke("session:close")).resolves.toEqual({ sessionId });

    expect(calls).toEqual(["onClosing", "closeSession"]);
  });

  it("onClosing is skipped when no session is active", async () => {
    const onClosing = vi.fn(async () => {});
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager(), onClosing });

    await expect(invoke("session:close")).resolves.toBeNull();
    expect(onClosing).not.toHaveBeenCalled();
  });

  it("session:start forwards settings and broadcasts session:changed; close broadcasts null and fires onClosed after the close", async () => {
    const calls: string[] = [];
    const sessionManager = makeManager();
    registerSessionIpc({
      sessionsRoot,
      sessionManager,
      onClosed: (id) => calls.push(`closed:${id}`),
    });
    const { sessionId } = await invoke<{ sessionId: string }>(IPC_CHANNELS.sessionStart, "p", {
      ...DEFAULTS,
      audioMode: "system",
    });
    expect(sessionManager.getCurrentSession()?.settings.audioMode).toBe("system");
    expect(sentTo).toContainEqual({
      channel: IPC_CHANNELS.sessionChanged,
      payload: expect.objectContaining({ sessionId }),
    });
    await invoke(IPC_CHANNELS.sessionClose);
    expect(sentTo).toContainEqual({ channel: IPC_CHANNELS.sessionChanged, payload: null });
    expect(calls).toEqual([`closed:${sessionId}`]);
  });

  it("session:start rejects malformed settings", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });
    await expect(invoke(IPC_CHANNELS.sessionStart, "p", { audioMode: "loud" })).rejects.toThrow(
      /SessionSettings object or nothing/,
    );
  });

  // Untrusted input at the IPC boundary, same discipline `llm-models.ipc.ts`
  // documents: an id that does not resolve through `llmCatalogEntry` must be
  // rejected rather than silently running the catalog default while the
  // stored session record claims the unknown id (P2 review item).
  it("session:start rejects a localReasoningModelId not in the catalog", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });
    await expect(
      invoke(IPC_CHANNELS.sessionStart, "p", {
        ...DEFAULTS,
        reasoningMode: "local-llama",
        localReasoningModelId: "not-a-real-catalog-id",
      }),
    ).rejects.toThrow(/localReasoningModelId to be a known catalog id/);
  });

  it("session:start accepts settings with no localReasoningModelId at all", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });
    const result = await invoke<{ sessionId: string }>(IPC_CHANNELS.sessionStart, "p", {
      ...DEFAULTS,
      reasoningMode: "local-llama",
    });
    expect(result.sessionId).toBeTypeOf("string");
  });

  it("session:start accepts a localReasoningModelId that resolves in the catalog", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });
    const result = await invoke<{ sessionId: string }>(IPC_CHANNELS.sessionStart, "p", {
      ...DEFAULTS,
      reasoningMode: "local-llama",
      localReasoningModelId: "qwen3.5-4b-instruct",
    });
    expect(result.sessionId).toBeTypeOf("string");
  });
});

describe("registerSessionIpc — starting in a meeting thread (ADR-0050)", () => {
  function fakeThreads(drafts: Record<string, string>, options: { clearFails?: boolean } = {}) {
    const changed: number[] = [];
    return {
      changed,
      drafts,
      threads: {
        readPreparation: async (threadId: string) => drafts[threadId] ?? null,
        clearPreparation: async (threadId: string, moved: string) => {
          if (options.clearFails) throw new Error("disk full");
          if (drafts[threadId] !== moved) return false;
          drafts[threadId] = "";
          return true;
        },
        onChanged: () => changed.push(1),
      },
    };
  }

  it("records the thread, moves the preparation into the session, then clears the draft", async () => {
    const sessionManager = makeManager();
    const fake = fakeThreads({ "t-acme": "Ask about the budget" });
    registerSessionIpc({ sessionsRoot, sessionManager, threads: fake.threads });

    const { sessionId } = await invoke<{ sessionId: string }>(
      IPC_CHANNELS.sessionStart,
      "sales",
      DEFAULTS,
      { threadId: "t-acme" },
    );

    expect(sessionManager.getCurrentSession()?.threadId).toBe("t-acme");
    expect(await readSessionMetadata(sessionsRoot, sessionId)).toMatchObject({
      threadId: "t-acme",
      preparation: "Ask about the budget",
    });
    expect(fake.drafts["t-acme"]).toBe("");
    expect(fake.changed).toHaveLength(1);
  });

  it("keeps the draft when clearing it fails — the session still holds its copy", async () => {
    const sessionManager = makeManager();
    const fake = fakeThreads({ "t-acme": "Budget" }, { clearFails: true });
    registerSessionIpc({ sessionsRoot, sessionManager, threads: fake.threads });
    await invoke(IPC_CHANNELS.sessionStart, "sales", DEFAULTS, { threadId: "t-acme" });
    expect(fake.drafts["t-acme"]).toBe("Budget");
  });

  it("refuses a thread that does not exist, and starts no session", async () => {
    const sessionManager = makeManager();
    registerSessionIpc({ sessionsRoot, sessionManager, threads: fakeThreads({}).threads });
    await expect(
      invoke(IPC_CHANNELS.sessionStart, "sales", DEFAULTS, { threadId: "t-gone" }),
    ).rejects.toThrow(/no longer exists/);
    expect(sessionManager.isSessionActive()).toBe(false);
  });

  it("starts a session in no thread when the launch says null", async () => {
    const sessionManager = makeManager();
    registerSessionIpc({ sessionsRoot, sessionManager, threads: fakeThreads({}).threads });
    await invoke(IPC_CHANNELS.sessionStart, "sales", DEFAULTS, { threadId: null });
    expect(sessionManager.getCurrentSession()?.threadId).toBeNull();
  });

  it("rejects a malformed launch", async () => {
    registerSessionIpc({ sessionsRoot, sessionManager: makeManager() });
    await expect(
      invoke(IPC_CHANNELS.sessionStart, "sales", DEFAULTS, { threadId: 42 }),
    ).rejects.toThrow(/SessionLaunch/);
  });
});
