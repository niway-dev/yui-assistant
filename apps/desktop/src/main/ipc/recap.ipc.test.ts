import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfile } from "@invisible-assistant/overlay-core/profile";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { BrowserWindow, ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RecapSessionDeps } from "../ai/recap-session";
import { fakeRecapProviderResolver } from "../session/session-manager";
import { registerRecapIpc } from "./recap.ipc";

/** Same established pattern `ask.ipc.test.ts` already uses. */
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

let profilesRoot: string;
let sentTo: { channel: string; payload: unknown }[];

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "recap-ipc-"));
  vi.mocked(ipcMain.handle).mockClear();
  sentTo = [];
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
    {
      webContents: {
        send: (channel: string, payload: unknown) => sentTo.push({ channel, payload }),
      },
      // biome-ignore-next: only the member above is ever touched by this module
    } as unknown as InstanceType<typeof BrowserWindow>,
  ]);
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
});

function fakeEventLog() {
  const events: SessionEvent[] = [];
  return {
    append: vi.fn(async (event: SessionEvent) => {
      events.push(event);
    }),
    readAll: vi.fn(async () => events),
  };
}

/** A provider that never resolves — used to keep a run "in flight" for the single-flight test. */
function hangingResolver() {
  return fakeRecapProviderResolver(() => new Promise(() => {}));
}

describe("registerRecapIpc", () => {
  it("recap:generate returns a recapId and broadcasts progress then done", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    await eventLog.append({
      t: 1_000,
      kind: "speech",
      speaker: "them",
      text: "Let's discuss the roadmap.",
      channel: "system",
      echo: false,
    } as unknown as SessionEvent);

    const recapDeps: RecapSessionDeps = {
      profilesRoot,
      eventLog,
      resolveProvider: fakeRecapProviderResolver(async () => ({
        ok: true,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
        port: {
          sendToProvider: () =>
            (async function* () {
              yield {
                type: "done" as const,
                text: "## Summary\nDone.",
                finishReason: "stop" as const,
              };
            })(),
        },
      })),
    };

    registerRecapIpc({
      recapDeps,
      getCurrentSession: () => ({
        sessionId: "s1",
        profileSlug: profile.slug,
        startedAt: 0,
        settings: { captureDisplayId: null, reasoningMode: "gemini" } as never,
      }),
    });

    const result = await invoke<{ recapId: string; alreadyRunning: boolean }>("recap:generate", {
      captureCutoff: null,
    });
    expect(result.recapId).toEqual(expect.any(String));
    expect(result.alreadyRunning).toBe(false);

    await vi.waitFor(() => {
      expect(sentTo.some((s) => s.channel === "recap:event")).toBe(true);
    });
    await vi.waitFor(() => {
      const events = sentTo.filter((s) => s.channel === "recap:event");
      expect(
        events.some((e) => (e.payload as { event: { type: string } }).event.type === "done"),
      ).toBe(true);
    });

    const events = sentTo.filter((s) => s.channel === "recap:event");
    expect(events[0]!.payload).toEqual({
      recapId: result.recapId,
      event: { type: "progress", chunk: 1, chunks: 1 },
    });
  });

  it("a second recap:generate while one is running returns the same id with alreadyRunning: true", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    await eventLog.append({
      t: 1_000,
      kind: "speech",
      speaker: "them",
      text: "Hello there.",
      channel: "system",
      echo: false,
    } as unknown as SessionEvent);

    registerRecapIpc({
      recapDeps: { profilesRoot, eventLog, resolveProvider: hangingResolver() },
      getCurrentSession: () => ({
        sessionId: "s1",
        profileSlug: profile.slug,
        startedAt: 0,
        settings: { captureDisplayId: null, reasoningMode: "gemini" } as never,
      }),
    });

    const first = await invoke<{ recapId: string; alreadyRunning: boolean }>("recap:generate", {
      captureCutoff: null,
    });
    const second = await invoke<{ recapId: string; alreadyRunning: boolean }>("recap:generate", {
      captureCutoff: null,
    });

    expect(second.recapId).toBe(first.recapId);
    expect(second.alreadyRunning).toBe(true);
  });

  it("recap:generate throws with no active session", async () => {
    registerRecapIpc({
      recapDeps: { profilesRoot, eventLog: fakeEventLog(), resolveProvider: hangingResolver() },
      getCurrentSession: () => null,
    });

    await expect(invoke("recap:generate", { captureCutoff: null })).rejects.toThrow(
      /recap:generate requires an active session/,
    );
  });

  it("recap:resolve-pending forwards a decision", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    await eventLog.append({
      t: 1_000,
      kind: "speech",
      speaker: "them",
      text: "Hello there.",
      channel: "system",
      echo: false,
    } as unknown as SessionEvent);

    let capturedDecision: string | null = null;
    registerRecapIpc({
      recapDeps: {
        profilesRoot,
        eventLog,
        resolveProvider: fakeRecapProviderResolver(async () => ({
          ok: true,
          modelId: "gemini-2.5-flash",
          reasoningMode: "gemini",
          port: {
            sendToProvider: () =>
              (async function* () {
                yield {
                  type: "done" as const,
                  text: "## Summary\nOk.",
                  finishReason: "stop" as const,
                };
              })(),
          },
        })),
        prepareContext: {
          prepare: async () => ({ pending: 1, reason: "still processing" }),
          awaitDecision: async (_recapId, _signal) => {
            capturedDecision = "proceed";
            return "proceed";
          },
        },
      },
      getCurrentSession: () => ({
        sessionId: "s1",
        profileSlug: profile.slug,
        startedAt: 0,
        settings: { captureDisplayId: null, reasoningMode: "gemini" } as never,
      }),
    });

    const { recapId } = await invoke<{ recapId: string }>("recap:generate", {
      captureCutoff: { atEpochMs: 1_000, channel: "system" } as never,
    });

    await invoke("recap:resolve-pending", { recapId, decision: "proceed" });

    await vi.waitFor(() => {
      expect(capturedDecision).toBe("proceed");
    });
  });
});
