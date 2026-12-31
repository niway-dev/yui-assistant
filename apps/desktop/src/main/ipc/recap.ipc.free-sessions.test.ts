import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfile } from "@invisible-assistant/overlay-core/profile";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { BrowserWindow, ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type CurrentSession, type RecapStreamEvent } from "@shared/types";
import { fakeRecapProviderResolver } from "../session/session-manager";
import { registerRecapIpc } from "./recap.ipc";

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

let profilesRoot: string;
let sent: Array<{ channel: string; payload: unknown }>;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "recap-ipc-free-"));
  vi.mocked(ipcMain.handle).mockClear();
  sent = [];
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
    {
      webContents: {
        send: (channel: string, payload: unknown) => sent.push({ channel, payload }),
      },
    } as unknown as InstanceType<typeof BrowserWindow>,
  ]);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(profilesRoot, { recursive: true, force: true });
});

function fakeEventLog(events: SessionEvent[] = []) {
  return {
    append: vi.fn(async (event: SessionEvent) => {
      events.push(event);
    }),
    readAll: vi.fn(async () => events),
  };
}

const speech: SessionEvent = { kind: "speech", t: 1000, speaker: "them", text: "hello" };

function currentSession(profileSlug: string, sessionId = "sA", startedAt = 10): CurrentSession {
  return {
    sessionId,
    profileSlug,
    startedAt,
    settings: { captureDisplayId: null, reasoningMode: "gemini" } as never,
  };
}

describe("registerRecapIpc — free sessions", () => {
  it("refuses with the code on recap:event and never calls the provider or appends", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog([speech]);
    const resolveProvider = vi.fn();
    const check = vi.fn(() => ({ ok: false as const, code: "sign-in-required" as const }));
    registerRecapIpc({
      recapDeps: {
        profilesRoot,
        eventLog,
        resolveProvider: fakeRecapProviderResolver(resolveProvider),
        freeSessions: { check },
      },
      getCurrentSession: () => currentSession(profile.slug),
    });

    await invoke(IPC_CHANNELS.recapGenerate, { captureCutoff: null });
    await vi.waitFor(() =>
      expect(sent.some((entry) => entry.channel === IPC_CHANNELS.recapEvent)).toBe(true),
    );
    expect(
      sent
        .filter((entry) => entry.channel === IPC_CHANNELS.recapEvent)
        .map((entry) => (entry.payload as { event: RecapStreamEvent }).event),
    ).toEqual([{ type: "refused", code: "sign-in-required" }]);
    expect(check).toHaveBeenCalledWith({ sessionId: "sA", startedAt: 10 });
    expect(resolveProvider).not.toHaveBeenCalled();
    expect(eventLog.append).not.toHaveBeenCalled();
  });

  it("binds the session and its log when the recap starts, not the session current when it ends", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const boundLog = fakeEventLog([speech]);
    const nextLog = fakeEventLog([speech]);
    const check = vi.fn(() => ({ ok: true as const, charge: vi.fn() }));
    const appendSpy = vi.spyOn(boundLog, "append");
    registerRecapIpc({
      recapDeps: {
        profilesRoot,
        eventLog: nextLog,
        resolveProvider: fakeRecapProviderResolver(async () => ({
          ok: true,
          modelId: "gemini-2.5-flash",
          reasoningMode: "gemini",
          port: {
            sendToProvider: () =>
              (async function* () {
                yield {
                  type: "done" as const,
                  model: "gemini-2.5-flash",
                  text: "## Summary\nDone.",
                  finishReason: "stop" as const,
                };
              })(),
          },
        })),
        freeSessions: { check },
      },
      getCurrentSession: () => currentSession(profile.slug),
      bindSessionLog: () => ({
        eventLog: boundLog,
        session: { sessionId: "sA", startedAt: 10 },
      }),
    });

    await invoke(IPC_CHANNELS.recapGenerate, { captureCutoff: null });
    await vi.waitFor(() =>
      expect(
        sent.some(
          (entry) =>
            entry.channel === IPC_CHANNELS.recapEvent &&
            (entry.payload as { event: RecapStreamEvent }).event.type === "done",
        ),
      ).toBe(true),
    );
    expect(check).toHaveBeenCalledWith({ sessionId: "sA", startedAt: 10 });
    expect(appendSpy).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "recap", text: "## Summary\nDone." }),
    );
    expect(nextLog.append).not.toHaveBeenCalled();
  });
});
