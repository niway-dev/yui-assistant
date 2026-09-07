import { ipcMain } from "electron";
import { IPC_CHANNELS, type CaptureCutoff } from "@shared/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ASK_CUTOFF_LIMIT_MS,
  registerAskCutoffIpc,
  type AskCutoffIpc,
  type CutoffTarget,
} from "./ask-cutoff.ipc";

/** Same established pattern `ask.ipc.test.ts`/`thread.ipc.test.ts` already use. */
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function getHandlers(): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    handlers.set(call[0] as string, call[1] as Handler);
  }
  return handlers;
}

/**
 * `async` on purpose, exactly as `ask.ipc.test.ts`'s own helper is: a handler
 * that throws synchronously reaches a real renderer as a rejected `invoke`,
 * and a helper that let the throw escape would test something Electron never
 * does. The handler itself still runs before this returns, so what main sent
 * the capture owner is observable immediately.
 */
async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = getHandlers().get(channel);
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return handler({}, ...args) as Promise<T>;
}

const CUTOFF: CaptureCutoff = { atEpochMs: 1234, lastFrameIndexByChannel: { mic: 42, system: -1 } };

/**
 * Stands in for the widget window's `webContents`: it records what main sent
 * it, and `answerLast` is that renderer replying with a cutoff it froze from
 * its own rigs. A window that owns no run simply never calls `answerLast`.
 */
function fakeCaptureOwner(): CutoffTarget & {
  sent: { channel: string; payload: unknown }[];
  answerLast: (cutoff: CaptureCutoff) => Promise<void>;
} {
  const sent: { channel: string; payload: unknown }[] = [];
  return {
    sent,
    send: (channel, payload) => sent.push({ channel, payload }),
    answerLast: (cutoff) => {
      const last = sent.at(-1)?.payload as { requestId: string } | undefined;
      if (!last) throw new Error("main sent no cutoff request to answer");
      return invoke(IPC_CHANNELS.askCutoffReply, { requestId: last.requestId, cutoff });
    },
  };
}

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
});

/**
 * The Ask cutoff has to be frozen by the window that owns capture, and the
 * window that activates an Ask is no longer that window (spec "Two windows,
 * both protected"). Main is the only thing that can see both, so it brokers:
 * these tests pin the four answers it can honestly give.
 */
describe("registerAskCutoffIpc", () => {
  it("brokers the capture owner's own cutoff back to the window that asked", async () => {
    const owner = fakeCaptureOwner();
    registerAskCutoffIpc({ captureOwner: () => owner, isSessionActive: () => true });

    const pending = invoke<CaptureCutoff | null>(IPC_CHANNELS.askRequestCutoff);
    await Promise.resolve();
    await owner.answerLast(CUTOFF);

    await expect(pending).resolves.toEqual(CUTOFF);
    expect(owner.sent[0]?.channel).toBe(IPC_CHANNELS.askCutoffRequest);
    expect(owner.sent[0]?.payload).toMatchObject({ requestId: expect.any(String) });
  });

  it("gives every request its own id, so two Asks in flight never answer each other", async () => {
    const owner = fakeCaptureOwner();
    registerAskCutoffIpc({ captureOwner: () => owner, isSessionActive: () => true });

    void invoke<CaptureCutoff | null>(IPC_CHANNELS.askRequestCutoff);
    await Promise.resolve();
    void invoke<CaptureCutoff | null>(IPC_CHANNELS.askRequestCutoff);
    await Promise.resolve();

    const ids = owner.sent.map((entry) => (entry.payload as { requestId: string }).requestId);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("returns null, and asks nobody, when no window owns capture", async () => {
    registerAskCutoffIpc({ captureOwner: () => null, isSessionActive: () => true });

    await expect(invoke(IPC_CHANNELS.askRequestCutoff)).resolves.toBeNull();
  });

  it("returns null, and asks nobody, when no session is running", async () => {
    const owner = fakeCaptureOwner();
    registerAskCutoffIpc({ captureOwner: () => owner, isSessionActive: () => false });

    await expect(invoke(IPC_CHANNELS.askRequestCutoff)).resolves.toBeNull();
    expect(owner.sent).toEqual([]);
  });

  /**
   * The one failure that must never become a hang: an Ask that cannot get a
   * cutoff still has to reach the model. `null` is the same value the composer
   * itself produced when capture was not running, so the barrier is skipped
   * exactly as it legitimately was before.
   */
  it("returns null rather than hanging when the capture owner never answers", async () => {
    vi.useFakeTimers();
    try {
      const owner = fakeCaptureOwner();
      const ipc = registerAskCutoffIpc({ captureOwner: () => owner, isSessionActive: () => true });

      const pending = invoke<CaptureCutoff | null>(IPC_CHANNELS.askRequestCutoff);
      await vi.advanceTimersByTimeAsync(ASK_CUTOFF_LIMIT_MS - 1);
      expect(ipc.pendingRequests()).toBe(1);

      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toBeNull();
      // The waiter and its timer are both gone: a request per Ask that never
      // cleared would leak for the life of the app.
      expect(ipc.pendingRequests()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a cutoff that arrives after the deadline instead of leaving it to resolve anything", async () => {
    vi.useFakeTimers();
    let ipc: AskCutoffIpc;
    const owner = fakeCaptureOwner();
    try {
      ipc = registerAskCutoffIpc({ captureOwner: () => owner, isSessionActive: () => true });
      const pending = invoke<CaptureCutoff | null>(IPC_CHANNELS.askRequestCutoff);
      await vi.advanceTimersByTimeAsync(ASK_CUTOFF_LIMIT_MS);
      await expect(pending).resolves.toBeNull();
    } finally {
      vi.useRealTimers();
    }

    // The late reply is accepted by the channel and simply goes nowhere —
    // never a throw, and never a second answer for a request already over.
    await expect(owner.answerLast(CUTOFF)).resolves.toBeUndefined();
    expect(ipc.pendingRequests()).toBe(0);
  });

  it("refuses a reply that is not a real cutoff rather than passing it on", async () => {
    registerAskCutoffIpc({ captureOwner: () => fakeCaptureOwner(), isSessionActive: () => true });

    await expect(
      invoke(IPC_CHANNELS.askCutoffReply, { requestId: "r1", cutoff: { atEpochMs: "soon" } }),
    ).rejects.toThrow(/ask:cutoff-reply/);
    await expect(invoke(IPC_CHANNELS.askCutoffReply, null)).rejects.toThrow(/ask:cutoff-reply/);
  });
});
