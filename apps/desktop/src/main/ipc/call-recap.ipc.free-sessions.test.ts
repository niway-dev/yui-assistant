import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeSession, createSession } from "@invisible-assistant/overlay-core/session-store";
import { ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type CallRecapState } from "@shared/types";
import type { FreeSessionsGate } from "../free-sessions/free-sessions-service";
import { registerCallRecapIpc } from "./call-recap.ipc";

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

beforeEach(async () => {
  sessionsRoot = await mkdtemp(join(tmpdir(), "call-recap-ipc-free-"));
  vi.mocked(ipcMain.handle).mockClear();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(sessionsRoot, { recursive: true, force: true });
});

function runner() {
  return {
    regenerate: vi.fn(async (_sessionId: string) => ({ started: true })),
    ensurePending: vi.fn(async () => [] as string[]),
    viewState: vi.fn((state: CallRecapState) => state),
  };
}

describe("call-recap IPC — free sessions", () => {
  it("refuses Regenerate with the code and never starts a run or charges", async () => {
    const handle = await createSession(sessionsRoot, {
      profileSlug: "a",
      startedAt: 4321,
    });
    await closeSession(sessionsRoot, handle.sessionId, 5000);
    const check = vi.fn(
      (): ReturnType<FreeSessionsGate["check"]> => ({
        ok: false,
        code: "sign-in-required",
      }),
    );
    const r = runner();
    registerCallRecapIpc({ sessionsRoot, runner: r, freeSessions: { check } });

    await expect(invoke(IPC_CHANNELS.callRecapRegenerate, handle.sessionId)).resolves.toEqual({
      started: false,
      refused: "sign-in-required",
    });
    expect(check).toHaveBeenCalledWith({ sessionId: handle.sessionId, startedAt: 4321 });
    expect(r.regenerate).not.toHaveBeenCalled();
  });

  it("allows Regenerate when checked and never charges; automatic ensure is never checked", async () => {
    const handle = await createSession(sessionsRoot, {
      profileSlug: "a",
      startedAt: 4321,
    });
    await closeSession(sessionsRoot, handle.sessionId, 5000);
    const charge = vi.fn();
    const check = vi.fn((): ReturnType<FreeSessionsGate["check"]> => ({ ok: true, charge }));
    const r = runner();
    registerCallRecapIpc({ sessionsRoot, runner: r, freeSessions: { check } });

    await expect(invoke(IPC_CHANNELS.callRecapRegenerate, handle.sessionId)).resolves.toEqual({
      started: true,
    });
    expect(r.regenerate).toHaveBeenCalledWith(handle.sessionId);
    expect(charge).not.toHaveBeenCalled();

    check.mockClear();
    await expect(invoke(IPC_CHANNELS.callRecapEnsure)).resolves.toEqual({ queued: [] });
    expect(r.ensurePending).toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });
});
