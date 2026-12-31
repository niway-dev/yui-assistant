import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { BrowserWindow, ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "@shared/types";
import type { AskSessionDeps } from "../ai/ask-session";
import { fakeAskProviderResolver } from "../session/session-manager";
import { registerAskIpc } from "./ask.ipc";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn() },
}));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function invoke<T>(channel: string, ...args: unknown[]): T {
  let handler: Handler | undefined;
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) handler = call[1] as Handler;
  }
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return handler({}, ...args) as T;
}

let sent: Array<{ channel: string; payload: unknown }>;

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
  sent = [];
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
    {
      isDestroyed: () => false,
      webContents: {
        isDestroyed: () => false,
        send: (channel: string, payload: unknown) => sent.push({ channel, payload }),
      },
    } as unknown as InstanceType<typeof BrowserWindow>,
  ]);
});

describe("registerAskIpc — free sessions", () => {
  it("refuses with the code, broadcasts it, and records the code on the durable outcome row", async () => {
    const events: SessionEvent[] = [];
    const eventLog = {
      append: vi.fn(async (event: SessionEvent) => {
        events.push(event);
      }),
      readAll: vi.fn(async () => events),
    };
    const resolveProvider = vi.fn();
    const check = vi.fn(() => ({ ok: false as const, code: "sign-in-required" as const }));
    const deps: AskSessionDeps = {
      profilesRoot: "/unused",
      eventLog,
      resolveProvider: fakeAskProviderResolver(resolveProvider),
      readScreenshotAsDataUrl: vi.fn(async () => null),
      getLocale: () => "en",
      getSessionDir: () => null,
      freeSessions: { check },
    };
    registerAskIpc({
      askSessionDeps: deps,
      getPanelWindow: () => null,
      bindSessionLog: () => ({
        eventLog,
        getSessionDir: () => null,
        session: { sessionId: "s1", startedAt: 2_000 },
      }),
    });

    const { askId } = invoke<{ askId: string }>(IPC_CHANNELS.askAsk, {
      profileSlug: "interview",
      question: "hi",
    });

    await vi.waitFor(() => {
      expect(sent.some((entry) => entry.channel === IPC_CHANNELS.askChunk)).toBe(true);
    });
    expect(sent).toContainEqual({
      channel: IPC_CHANNELS.askChunk,
      payload: {
        askId,
        event: {
          type: "refused",
          reason: expect.stringContaining("Sign in"),
          code: "sign-in-required",
        },
      },
    });
    expect(check).toHaveBeenCalledWith({ sessionId: "s1", startedAt: 2_000 });
    expect(resolveProvider).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(eventLog.append).toHaveBeenCalledTimes(1));
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "ask",
        askId,
        answer: "",
        outcome: expect.objectContaining({
          kind: "refused",
          phase: "request",
          message: expect.stringContaining("Sign in"),
          code: "sign-in-required",
        }),
      }),
    );
  });
});
