import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSession,
  updateSessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import { BrowserWindow, ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LLM_MODEL_ID,
  IPC_CHANNELS,
  type AnswerPreferences,
  type SessionSettings,
} from "@shared/types";
import type { FreeSessionsGate } from "../free-sessions/free-sessions-service";
import { fakeDigestProviderResolver, SessionManager } from "../session/session-manager";
import { registerSessionIpc } from "./session.ipc";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn() },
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

const LOCAL_ANSWERS: AnswerPreferences = {
  version: 1,
  tier: "LOCAL",
  vendor: "LLAMA_CPP",
  modelId: DEFAULT_LLM_MODEL_ID,
  localModelId: DEFAULT_LLM_MODEL_ID,
};
const DEFAULTS: SessionSettings = {
  audioMode: "both",
  captureDisplayId: null,
  transcriptionMode: "local-parakeet",
  answers: LOCAL_ANSWERS,
};

let sessionsRoot: string;
let profilesRoot: string;

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "session-ipc-free-sessions-"));
  profilesRoot = await mkdtemp(join(tmpdir(), "session-ipc-free-profiles-"));
  vi.mocked(ipcMain.handle).mockClear();
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
    {
      webContents: { send: () => {} },
    } as unknown as InstanceType<typeof BrowserWindow>,
  ]);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(sessionsRoot, { recursive: true, force: true });
  await rm(profilesRoot, { recursive: true, force: true });
});

function makeManager(runDigest = vi.fn(async () => ({ kind: "complete", summary: "x" }) as const)) {
  const manager = new SessionManager({
    sessionsRoot,
    profilesRoot,
    resolveProvider: fakeDigestProviderResolver(async () => ({
      ok: true,
      port: { sendToProvider: () => (async function* () {})() },
      modelId: "fake",
      reasoningMode: "local-llama",
    })),
    runDigest,
    defaultSettings: () => DEFAULTS,
  });
  return { manager, runDigest };
}

async function failedSession(startedAt = 1000): Promise<string> {
  const handle = await createSession(sessionsRoot, { profileSlug: "a", startedAt });
  await updateSessionMetadata(sessionsRoot, handle.sessionId, (current) => ({
    ...current,
    endedAt: startedAt + 1,
    digest: { status: "failed", attempts: 3, lastError: "boom" },
  }));
  return handle.sessionId;
}

describe("session IPC — free sessions on History actions", () => {
  it("refuses generate-digest without running the digest, and reports the code", async () => {
    const id = await failedSession(1234);
    const check = vi.fn(
      (): ReturnType<FreeSessionsGate["check"]> => ({
        ok: false,
        code: "sign-in-required",
      }),
    );
    const { manager, runDigest } = makeManager();
    registerSessionIpc({
      sessionsRoot,
      sessionManager: manager,
      freeSessions: { check },
    });

    await expect(invoke(IPC_CHANNELS.sessionGenerateDigest, id)).resolves.toEqual({
      refused: "sign-in-required",
    });
    expect(check).toHaveBeenCalledWith({ sessionId: id, startedAt: 1234 });
    await Promise.resolve();
    expect(runDigest).not.toHaveBeenCalled();
  });

  it("allows generate-digest when the check allows it and never charges", async () => {
    const id = await failedSession(1234);
    const charge = vi.fn();
    const { manager, runDigest } = makeManager();
    registerSessionIpc({
      sessionsRoot,
      sessionManager: manager,
      freeSessions: { check: () => ({ ok: true, charge }) },
    });

    await expect(invoke(IPC_CHANNELS.sessionGenerateDigest, id)).resolves.toEqual({});
    await vi.waitFor(() => expect(runDigest).toHaveBeenCalledWith(id, expect.anything()));
    expect(charge).not.toHaveBeenCalled();
  });

  it("skips refused calls in retry-all and reports them, queuing the rest without charging", async () => {
    const refusedId = await failedSession(1000);
    const allowedId = await failedSession(2000);
    const charge = vi.fn();
    const check = vi.fn(({ sessionId }: { sessionId: string }) =>
      sessionId === refusedId
        ? ({ ok: false, code: "sign-in-required" } as const)
        : ({ ok: true, charge } as const),
    );
    const { manager, runDigest } = makeManager();
    registerSessionIpc({
      sessionsRoot,
      sessionManager: manager,
      freeSessions: { check },
    });

    await expect(invoke(IPC_CHANNELS.sessionRedigestFailed)).resolves.toEqual({
      sessionIds: [allowedId],
      refused: [{ sessionId: refusedId, code: "sign-in-required" }],
    });
    await vi.waitFor(() => expect(runDigest).toHaveBeenCalledWith(allowedId, expect.anything()));
    expect(runDigest).not.toHaveBeenCalledWith(refusedId, expect.anything());
    expect(charge).not.toHaveBeenCalled();
  });

  it("skips refused calls in resummarize and reports them", async () => {
    const refusedId = await failedSession(1000);
    const allowedId = await failedSession(2000);
    const { manager, runDigest } = makeManager();
    registerSessionIpc({
      sessionsRoot,
      sessionManager: manager,
      freeSessions: {
        check: ({ sessionId }) =>
          sessionId === refusedId
            ? { ok: false, code: "trial-exhausted" }
            : { ok: true, charge: () => {} },
      },
    });

    await expect(invoke(IPC_CHANNELS.sessionResummarize, [refusedId, allowedId])).resolves.toEqual({
      sessionIds: [allowedId],
      refused: [{ sessionId: refusedId, code: "trial-exhausted" }],
    });
    await vi.waitFor(() => expect(runDigest).toHaveBeenCalledWith(allowedId, expect.anything()));
    expect(runDigest).not.toHaveBeenCalledWith(refusedId, expect.anything());
  });

  it("never checks automatic digests on close, start or continue, even when everything is spent", async () => {
    const check = vi.fn(
      (): ReturnType<FreeSessionsGate["check"]> => ({
        ok: false,
        code: "trial-exhausted",
      }),
    );
    const { manager, runDigest } = makeManager();
    registerSessionIpc({
      sessionsRoot,
      sessionManager: manager,
      freeSessions: { check },
    });

    const { sessionId } = await invoke<{ sessionId: string }>(
      IPC_CHANNELS.sessionStart,
      "a",
      DEFAULTS,
    );
    await invoke(IPC_CHANNELS.sessionClose);
    await vi.waitFor(() => expect(runDigest).toHaveBeenCalledTimes(1));
    await invoke(IPC_CHANNELS.sessionContinue, sessionId);
    await expect(invoke(IPC_CHANNELS.sessionContinue, sessionId)).resolves.toEqual({
      ok: false,
      reason: "another-active",
    });
    expect(check).not.toHaveBeenCalled();
  });
});
