import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfile } from "@invisible-assistant/overlay-core/profile";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { BrowserWindow, ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskSessionDeps } from "../ai/ask-session";
import { registerAskIpc } from "./ask.ipc";

/** Same established pattern `thread.ipc.test.ts`/`profiles.ipc.test.ts` already use. */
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
  profilesRoot = await mkdtemp(join(tmpdir(), "ask-ipc-"));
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

describe("registerAskIpc", () => {
  it("ask:ask returns an askId immediately, then broadcasts every streamed event tagged with it on ask:chunk", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    const deps: AskSessionDeps = {
      profilesRoot,
      eventLog,
      resolveProvider: async () => ({
        ok: true,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
        port: {
          sendToProvider: () =>
            (async function* () {
              yield { type: "text-delta" as const, text: "hi" };
              yield { type: "done" as const, text: "hi", finishReason: "stop" as const };
            })(),
        },
      }),
      readScreenshotAsDataUrl: async () => null,
    };

    registerAskIpc({ askSessionDeps: deps });

    const result = await invoke<{ askId: string }>("ask:ask", {
      profileSlug: profile.slug,
      question: "hi",
    });
    expect(result.askId).toEqual(expect.any(String));
    expect(result.askId.length).toBeGreaterThan(0);

    // The broadcast happens asynchronously (runAsk is `void`-fired) — wait for it.
    await vi.waitFor(() => {
      expect(sentTo.filter((s) => s.channel === "ask:chunk")).toHaveLength(2);
    });

    expect(sentTo).toEqual([
      {
        channel: "ask:chunk",
        payload: { askId: result.askId, event: { type: "text-delta", text: "hi" } },
      },
      {
        channel: "ask:chunk",
        payload: { askId: result.askId, event: { type: "done", text: "hi", finishReason: "stop" } },
      },
    ]);
  });

  it("rejects a malformed request before ever calling resolveProvider", async () => {
    const resolveProvider = vi.fn();
    registerAskIpc({
      askSessionDeps: {
        profilesRoot,
        eventLog: fakeEventLog(),
        resolveProvider,
        readScreenshotAsDataUrl: async () => null,
      },
    });

    await expect(invoke("ask:ask", { profileSlug: "" })).rejects.toThrow(/ask:ask expects/);
    await expect(invoke("ask:ask", { question: "hi" })).rejects.toThrow(/ask:ask expects/);
    await expect(invoke("ask:ask", null)).rejects.toThrow(/ask:ask expects/);
    expect(resolveProvider).not.toHaveBeenCalled();
  });
});
