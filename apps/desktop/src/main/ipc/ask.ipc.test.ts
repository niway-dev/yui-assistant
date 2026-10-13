import { STOPPED_HEALTH } from "@invisible-assistant/overlay-core/transcription-health";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfile } from "@invisible-assistant/overlay-core/profile";
import type { ReasoningSessionResult } from "@invisible-assistant/overlay-core/reasoning-session";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS, type FlushRequest } from "@shared/types";
import type { AskStreamEvent } from "@shared/types/ask";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogRecord } from "@shared/types/log";
import { ASK_SAVE_FAILED_MESSAGE, type AskSessionDeps } from "../ai/ask-session";
import { clearSinks, registerSink, setLogLevel } from "../observability/log";
import { fakeAskProviderResolver } from "../session/session-manager";
import { ASK_UNEXPECTED_MESSAGE, registerAskIpc } from "./ask.ipc";

/**
 * The transcription health `buildContextPreparation` reads (spec 2026-10-13
 * transcription reliability §4.5): a live run with both inputs delivering, so
 * the flush protocol these tests exercise runs exactly as before.
 */
const liveTranscriptionState = () => ({
  health: { ...STOPPED_HEALTH, state: "live", channels: { mic: "live", system: "live" } },
});

function collector(): LogRecord[] {
  const records: LogRecord[] = [];
  clearSinks();
  setLogLevel("debug");
  registerSink({ name: "collector", write: (r) => records.push(r) });
  return records;
}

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

function invokeAsk(request: unknown): Promise<unknown> {
  return invoke("ask:ask", request);
}

let profilesRoot: string;
let sentTo: { channel: string; payload: unknown }[];

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "ask-ipc-"));
  vi.mocked(ipcMain.handle).mockClear();
  sentTo = [];
  vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
    {
      isDestroyed: () => false,
      webContents: {
        isDestroyed: () => false,
        send: (channel: string, payload: unknown) => sentTo.push({ channel, payload }),
      },
      // biome-ignore-next: only the member above is ever touched by this module
    } as unknown as InstanceType<typeof BrowserWindow>,
  ]);
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
  clearSinks();
  setLogLevel("info");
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
      resolveProvider: fakeAskProviderResolver(async () => ({
        ok: true,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
        port: {
          sendToProvider: () =>
            (async function* () {
              yield { type: "text-delta" as const, text: "hi" };
              yield {
                type: "done" as const,
                model: "gemini-2.5-flash",
                text: "hi",
                finishReason: "stop" as const,
              };
            })(),
        },
      })),
      readScreenshotAsDataUrl: async () => null,
      getLocale: () => "en",
      getSessionDir: () => null,
    };

    registerAskIpc({ askSessionDeps: deps, getPanelWindow: () => null });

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

    // Scoped to this channel: a completed ask also broadcasts the durable
    // event on `thread:event-appended` — its own test's subject, below.
    expect(sentTo.filter((s) => s.channel === "ask:chunk")).toEqual([
      {
        channel: "ask:chunk",
        payload: { askId: result.askId, event: { type: "text-delta", text: "hi" } },
      },
      {
        channel: "ask:chunk",
        payload: {
          askId: result.askId,
          event: { type: "done", model: "gemini-2.5-flash", text: "hi", finishReason: "stop" },
        },
      },
    ]);
  });

  it("rejects a malformed request before ever calling resolveProvider", async () => {
    const resolveProvider = vi.fn();
    registerAskIpc({
      // No panel window in these fixtures: they exercise the ask itself,
      // not the relay. Required rather than optional so a real caller
      // cannot forget to wire it and leave the shortcut doing nothing.
      getPanelWindow: () => null,
      askSessionDeps: {
        profilesRoot,
        eventLog: fakeEventLog(),
        resolveProvider: fakeAskProviderResolver(resolveProvider),
        readScreenshotAsDataUrl: async () => null,
        getLocale: () => "en",
        getSessionDir: () => null,
      },
    });

    await expect(invoke("ask:ask", { profileSlug: "" })).rejects.toThrow(/ask:ask expects/);
    await expect(invoke("ask:ask", { question: "hi" })).rejects.toThrow(/ask:ask expects/);
    await expect(invoke("ask:ask", null)).rejects.toThrow(/ask:ask expects/);
    expect(resolveProvider).not.toHaveBeenCalled();
  });

  /**
   * The catch in `runAndBroadcast` is a defensive last resort for a
   * genuinely unexpected exception — `runAsk` itself turns every expected
   * failure into a yielded event, so this is the one path a real hang like
   * 2026-09-11's would take. Before this fix it broadcast the error and
   * logged nothing, leaving that class of failure just as undiagnosable
   * after this observability block as before it.
   */
  it("logs an error record before broadcasting when the provider resolver throws unexpectedly", async () => {
    const records = collector();
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: {
        profilesRoot,
        eventLog: fakeEventLog(),
        resolveProvider: fakeAskProviderResolver(async () => {
          throw new Error("filesystem exploded reading the profile");
        }),
        readScreenshotAsDataUrl: async () => null,
        getLocale: () => "en",
        getSessionDir: () => null,
      },
    });

    const { askId } = (await invokeAsk({ profileSlug: profile.slug, question: "hi" })) as {
      askId: string;
    };

    await vi.waitFor(() => {
      expect(sentTo.some((s) => s.channel === "ask:chunk")).toBe(true);
    });

    const errorRecords = records.filter((r) => r.level === "error");
    expect(errorRecords).toHaveLength(1);
    expect(errorRecords[0]!.err?.message).toContain("filesystem exploded reading the profile");
    expect(errorRecords[0]!.fields?.askId).toBe(askId);
    // Only a product sentence reaches the renderer (spec D9, I6).
    expect(
      sentTo
        .filter((s) => s.channel === "ask:chunk")
        .map((s) => (s.payload as { event: AskStreamEvent }).event),
    ).toEqual([{ type: "error", message: ASK_UNEXPECTED_MESSAGE }]);
  });

  it("rejects an assist-me request that carries an image", async () => {
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: {
        profilesRoot,
        eventLog: fakeEventLog(),
        resolveProvider: fakeAskProviderResolver(vi.fn()),
        readScreenshotAsDataUrl: async () => null,
        getLocale: () => "en",
        getSessionDir: () => null,
      },
    });

    await expect(
      invokeAsk({
        profileSlug: "interview",
        action: "assist-me",
        question: null,
        imageRef: "screenshots/a.png",
      }),
    ).rejects.toThrow(/assist-me/);
  });

  it("rejects analyze-screen without an image and explain without a parent", async () => {
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: {
        profilesRoot,
        eventLog: fakeEventLog(),
        resolveProvider: fakeAskProviderResolver(vi.fn()),
        readScreenshotAsDataUrl: async () => null,
        getLocale: () => "en",
        getSessionDir: () => null,
      },
    });

    await expect(
      invokeAsk({ profileSlug: "interview", action: "analyze-screen", question: null }),
    ).rejects.toThrow(/imageRef/);
    await expect(
      invokeAsk({ profileSlug: "interview", action: "explain", question: null }),
    ).rejects.toThrow(/parentAskId/);
  });

  it("rejects an unknown action and a blank typed question", async () => {
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: {
        profilesRoot,
        eventLog: fakeEventLog(),
        resolveProvider: fakeAskProviderResolver(vi.fn()),
        readScreenshotAsDataUrl: async () => null,
        getLocale: () => "en",
        getSessionDir: () => null,
      },
    });

    await expect(
      invokeAsk({ profileSlug: "interview", action: "recap", question: null } as never),
    ).rejects.toThrow(/action/);
    await expect(invokeAsk({ profileSlug: "interview", question: "  " })).rejects.toThrow();
  });

  /**
   * The exact object `use-ask.ts` sends when the Ask panel is used without a
   * screenshot: `imageRef` is present as a key with the value `undefined`, and
   * Electron's structured clone preserves it rather than dropping it. Found by
   * Phase 11's manual session — the panel's own request was refused here and
   * the panel hung on "Asking…" forever.
   */
  it("accepts the renderer's own request shape, where imageRef is present but undefined", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    // The request only has to get *past validation* — reaching `resolveProvider`
    // at all is the proof. What that provider then answers is another test's
    // subject, so this one refuses in the cheapest valid way.
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: false,
        reason: "no key",
        reasoningMode: "gemini",
      }),
    );
    registerAskIpc({
      // No panel window in these fixtures: they exercise the ask itself,
      // not the relay. Required rather than optional so a real caller
      // cannot forget to wire it and leave the shortcut doing nothing.
      getPanelWindow: () => null,
      askSessionDeps: {
        profilesRoot,
        eventLog: fakeEventLog(),
        resolveProvider: fakeAskProviderResolver(resolveProvider),
        readScreenshotAsDataUrl: async () => null,
        getLocale: () => "en",
        getSessionDir: () => null,
      },
    });

    const result = await invoke<{ askId: string }>("ask:ask", {
      profileSlug: profile.slug,
      question: "hi",
      imageRef: undefined,
      captureCutoff: null,
    });
    expect(result.askId).toEqual(expect.any(String));
    await vi.waitFor(() => {
      expect(resolveProvider).toHaveBeenCalled();
    });
  });

  /**
   * `AskRequest.question` is `string | null` now — the `askAboutTheCall`
   * shortcut sends `null` (`ask-session.ts` substitutes the instruction), and
   * that must reach `runAsk` rather than being refused here as if it were a
   * malformed request.
   */
  it("accepts a null question, the same shape the askAboutTheCall shortcut sends", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: false,
        reason: "no key",
        reasoningMode: "gemini",
      }),
    );
    registerAskIpc({
      // No panel window in these fixtures: they exercise the ask itself,
      // not the relay. Required rather than optional so a real caller
      // cannot forget to wire it and leave the shortcut doing nothing.
      getPanelWindow: () => null,
      askSessionDeps: {
        profilesRoot,
        eventLog: fakeEventLog(),
        resolveProvider: fakeAskProviderResolver(resolveProvider),
        readScreenshotAsDataUrl: async () => null,
        getLocale: () => "en",
        getSessionDir: () => null,
      },
    });

    const result = await invoke<{ askId: string }>("ask:ask", {
      profileSlug: profile.slug,
      question: null,
    });
    expect(result.askId).toEqual(expect.any(String));
    await vi.waitFor(() => {
      expect(resolveProvider).toHaveBeenCalled();
    });
  });

  /** `AskRequest.question`'s own docstring: an empty string is a typed, blank question — never a stand-in for "none at all". */
  it("still rejects an empty or blank string question", async () => {
    const resolveProvider = vi.fn();
    registerAskIpc({
      // No panel window in these fixtures: they exercise the ask itself,
      // not the relay. Required rather than optional so a real caller
      // cannot forget to wire it and leave the shortcut doing nothing.
      getPanelWindow: () => null,
      askSessionDeps: {
        profilesRoot,
        eventLog: fakeEventLog(),
        resolveProvider: fakeAskProviderResolver(resolveProvider),
        readScreenshotAsDataUrl: async () => null,
        getLocale: () => "en",
        getSessionDir: () => null,
      },
    });

    await expect(invoke("ask:ask", { profileSlug: "some-profile", question: "" })).rejects.toThrow(
      /ask:ask expects/,
    );
    await expect(
      invoke("ask:ask", { profileSlug: "some-profile", question: "   " }),
    ).rejects.toThrow(/ask:ask expects/);
    expect(resolveProvider).not.toHaveBeenCalled();
  });
});

describe("registerAskIpc — the askAboutTheCall relay (main -> the panel window)", () => {
  function scriptedDeps(): AskSessionDeps {
    return {
      profilesRoot,
      eventLog: fakeEventLog(),
      resolveProvider: fakeAskProviderResolver(vi.fn()),
      readScreenshotAsDataUrl: async () => null,
      getLocale: () => "en",
      getSessionDir: () => null,
    };
  }

  function fakePanelWindow(): {
    window: InstanceType<typeof BrowserWindow>;
    sentToPanel: { channel: string; payload: unknown }[];
  } {
    const sentToPanel: { channel: string; payload: unknown }[] = [];
    return {
      window: {
        webContents: {
          send: (channel: string, payload: unknown) => sentToPanel.push({ channel, payload }),
        },
        // biome-ignore-next: only the member above is ever touched by this module
      } as unknown as InstanceType<typeof BrowserWindow>,
      sentToPanel,
    };
  }

  it("sends askAboutTheCall to the panel window only, not to every window", () => {
    const panel = fakePanelWindow();
    const askIpc = registerAskIpc({
      askSessionDeps: scriptedDeps(),
      getPanelWindow: () => panel.window,
    });

    askIpc.broadcastAskAboutTheCall();

    expect(panel.sentToPanel).toEqual([
      { channel: IPC_CHANNELS.askAboutTheCall, payload: undefined },
    ]);
    // `sentTo` is `BrowserWindow.getAllWindows()`'s own fake target — the
    // relay must never reach it, or the widget would receive the same event
    // the panel is meant to run alone.
    expect(sentTo).toEqual([]);
  });

  it("sends screen analysis to the panel window only", () => {
    const panel = fakePanelWindow();
    const askIpc = registerAskIpc({
      askSessionDeps: scriptedDeps(),
      getPanelWindow: () => panel.window,
    });

    askIpc.broadcastAnalyzeScreen();

    expect(panel.sentToPanel).toEqual([
      { channel: IPC_CHANNELS.askAnalyzeScreen, payload: undefined },
    ]);
    expect(sentTo).toEqual([]);
  });

  it("resolves the panel window fresh on every call, never a value captured once", () => {
    const first = fakePanelWindow();
    const second = fakePanelWindow();
    const getPanelWindow = vi
      .fn()
      .mockReturnValueOnce(first.window)
      .mockReturnValueOnce(second.window);
    const askIpc = registerAskIpc({ askSessionDeps: scriptedDeps(), getPanelWindow });

    askIpc.broadcastAskAboutTheCall();
    askIpc.broadcastAskAboutTheCall();

    expect(getPanelWindow).toHaveBeenCalledTimes(2);
    expect(first.sentToPanel).toHaveLength(1);
    expect(second.sentToPanel).toHaveLength(1);
  });

  it("does nothing when there is no panel window to relay to", () => {
    const askIpc = registerAskIpc({ askSessionDeps: scriptedDeps(), getPanelWindow: () => null });
    expect(() => askIpc.broadcastAskAboutTheCall()).not.toThrow();
  });
});

describe("registerAskIpc — the Ask cutoff protocol (spec §7)", () => {
  /** The same shape the first suite builds inline: a provider that answers at once. */
  function scriptedDeps(): AskSessionDeps {
    return {
      profilesRoot,
      eventLog: fakeEventLog(),
      resolveProvider: fakeAskProviderResolver(async () => ({
        ok: true,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
        port: {
          sendToProvider: () =>
            (async function* () {
              yield {
                type: "done" as const,
                model: "gemini-2.5-flash",
                text: "hi",
                finishReason: "stop" as const,
              };
            })(),
        },
      })),
      readScreenshotAsDataUrl: async () => null,
      getLocale: () => "en",
      getSessionDir: () => null,
    };
  }

  function chunks(): AskStreamEvent[] {
    return sentTo
      .filter((sent) => sent.channel === IPC_CHANNELS.askChunk)
      .map((sent) => (sent.payload as { event: AskStreamEvent }).event);
  }

  it("broadcasts a flush request carrying the renderer's cutoff, waits for the matching reply, then waits for the barrier", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const calls: string[] = [];
    const ipc = {
      requestFlush: vi.fn((_request: FlushRequest) => {
        calls.push("flush");
      }),
      awaitFlushComplete: vi.fn(async () => {
        calls.push("reply");
        return {
          requestId: "x",
          sessionId: "s1",
          engineRunId: "run",
          lastSequenceByChannel: { mic: 2, system: null },
        };
      }),
      broadcastState: vi.fn(),
    };
    const service = {
      waitForSettled: vi.fn(async (barrier: Record<string, number | null>) => {
        calls.push(`settle:${JSON.stringify(barrier)}`);
        return { settled: true, pending: 0, cancelled: false };
      }),
      currentRunId: () => "run",
      getState: liveTranscriptionState,
    };

    registerAskIpc({
      // No panel window in these fixtures: they exercise the ask itself,
      // not the relay. Required rather than optional so a real caller
      // cannot forget to wire it and leave the shortcut doing nothing.
      getPanelWindow: () => null,
      askSessionDeps: scriptedDeps(),
      transcription: {
        ipc: ipc as never,
        service: service as never,
        getCurrentSessionId: () => "s1",
      },
    });

    await invoke(IPC_CHANNELS.askAsk, {
      profileSlug: profile.slug,
      question: "q",
      captureCutoff: { atEpochMs: 1, lastFrameIndexByChannel: { mic: 5, system: null } },
    });

    await vi.waitFor(() => {
      expect(calls).toHaveLength(3);
    });
    expect(calls).toEqual(["flush", "reply", 'settle:{"mic":2,"system":null}']);
    expect(ipc.requestFlush.mock.calls[0]?.[0]).toMatchObject({
      sessionId: "s1",
      engineRunId: "run",
      cutoff: { atEpochMs: 1 },
    });
  });

  it("ask:resolve-pending routes the decision to the waiting ask and rejects unknown decisions", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const ipc = {
      requestFlush: vi.fn(),
      // Nobody confirms the flush, so preparation ends incomplete and the
      // person — not main — decides what to do about it.
      awaitFlushComplete: vi.fn(async () => null),
      broadcastState: vi.fn(),
    };
    const service = {
      waitForSettled: vi.fn(),
      currentRunId: () => "run",
      getState: liveTranscriptionState,
    };

    registerAskIpc({
      // No panel window in these fixtures: they exercise the ask itself,
      // not the relay. Required rather than optional so a real caller
      // cannot forget to wire it and leave the shortcut doing nothing.
      getPanelWindow: () => null,
      askSessionDeps: scriptedDeps(),
      transcription: {
        ipc: ipc as never,
        service: service as never,
        getCurrentSessionId: () => "s1",
      },
    });

    const { askId } = await invoke<{ askId: string }>(IPC_CHANNELS.askAsk, {
      profileSlug: profile.slug,
      question: "q",
      captureCutoff: { atEpochMs: 1, lastFrameIndexByChannel: { mic: 5, system: null } },
    });

    await vi.waitFor(() => {
      expect(chunks().map((event) => event.type)).toContain("context-incomplete");
    });

    await expect(
      invoke(IPC_CHANNELS.askResolvePending, { askId, decision: "later" }),
    ).rejects.toThrow(/decision/);

    await invoke(IPC_CHANNELS.askResolvePending, { askId, decision: "cancel" });
    await vi.waitFor(() => {
      expect(chunks().at(-1)).toEqual({ type: "cancelled" });
    });
    expect(service.waitForSettled).not.toHaveBeenCalled();
  });

  /**
   * Decision 3 (2026-09-13 composer cleanup plan): a cancelled attempt is no
   * longer silent — it becomes exactly one durable row with `outcome`, even
   * though the renderer's own `use-ask.ts` filters its `cancel()` broadcast
   * away locally. The write is main's, not the renderer's, so it happens
   * regardless.
   */
  it("ask:cancel aborts the run for that askId: it yields cancelled and appends exactly one outcome event, never a completed answer", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const ipc = {
      requestFlush: vi.fn(),
      // Nobody confirms the flush, so preparation hangs until cancelled.
      awaitFlushComplete: vi.fn(async () => null),
      broadcastState: vi.fn(),
    };
    const service = {
      waitForSettled: vi.fn(),
      currentRunId: () => "run",
      getState: liveTranscriptionState,
    };
    const eventLog = fakeEventLog();

    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: { ...scriptedDeps(), eventLog },
      transcription: {
        ipc: ipc as never,
        service: service as never,
        getCurrentSessionId: () => "s1",
      },
    });

    const { askId } = await invoke<{ askId: string }>(IPC_CHANNELS.askAsk, {
      profileSlug: profile.slug,
      question: "q",
      captureCutoff: { atEpochMs: 1, lastFrameIndexByChannel: { mic: 5, system: null } },
    });

    await vi.waitFor(() => {
      expect(chunks().map((event) => event.type)).toContain("context-incomplete");
    });

    await invoke(IPC_CHANNELS.askCancel, { askId });

    await vi.waitFor(() => {
      expect(chunks().at(-1)).toEqual({ type: "cancelled" });
    });
    await vi.waitFor(() => {
      expect(eventLog.append).toHaveBeenCalledTimes(1);
    });
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "ask",
        askId,
        question: "q",
        answer: "",
        outcome: { kind: "cancelled", phase: "answer" },
      }),
    );
  });

  it("ask:cancel for an id nobody recognizes (a run that already finished, or never existed) is a no-op, not an error", async () => {
    registerAskIpc({ getPanelWindow: () => null, askSessionDeps: scriptedDeps() });

    await expect(invoke(IPC_CHANNELS.askCancel, { askId: "no-such-ask" })).resolves.toBeUndefined();
  });

  it("session close aborts an ask still preparing: it yields cancelled and appends exactly one outcome event", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const ipc = {
      requestFlush: vi.fn(),
      awaitFlushComplete: vi.fn(async () => ({
        requestId: "x",
        sessionId: "s1",
        engineRunId: "run",
        lastSequenceByChannel: { mic: 1, system: null },
      })),
      broadcastState: vi.fn(),
    };
    // The session closes while the ask waits on the barrier — exactly what
    // `bootstrap()`'s `onClosing` does through `abortAll()`.
    const service = {
      waitForSettled: vi.fn(async () => {
        askIpc.abortAll();
        return { settled: false, pending: 1, cancelled: true };
      }),
      currentRunId: () => "run",
      getState: liveTranscriptionState,
    };
    const eventLog = fakeEventLog();

    const askIpc = registerAskIpc({
      // No panel window in these fixtures: they exercise the ask itself,
      // not the relay. Required rather than optional so a real caller
      // cannot forget to wire it and leave the shortcut doing nothing.
      getPanelWindow: () => null,
      askSessionDeps: { ...scriptedDeps(), eventLog },
      transcription: {
        ipc: ipc as never,
        service: service as never,
        getCurrentSessionId: () => "s1",
      },
    });

    await invoke(IPC_CHANNELS.askAsk, {
      profileSlug: profile.slug,
      question: "q",
      captureCutoff: { atEpochMs: 1, lastFrameIndexByChannel: { mic: 5, system: null } },
    });

    await vi.waitFor(() => {
      expect(chunks().at(-1)).toEqual({ type: "cancelled" });
    });
    await vi.waitFor(() => {
      expect(eventLog.append).toHaveBeenCalledTimes(1);
    });
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "ask",
        answer: "",
        outcome: { kind: "cancelled", phase: "answer" },
      }),
    );
  });
});

/**
 * Found by the first live Gemini session: the answer reached the durable log
 * (`events.jsonl` held `{"kind":"ask","question":"2 + 2","answer":"4"}`) but
 * neither the thread nor the Answers tab ever showed it. `useThreadEvents()`
 * seeds once and then only grows on `thread:event-appended` broadcasts, and
 * nothing broadcast this one — the transcription engine appends through
 * `ThreadIpc.appendAndBroadcast`, while a completed ask went through the raw,
 * silent `SessionManager.eventLog.append`.
 */
describe("a completed ask reaches the live thread", () => {
  it("broadcasts thread:event-appended for the ask event it persists", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: {
        profilesRoot,
        eventLog,
        resolveProvider: fakeAskProviderResolver(async () => ({
          ok: true,
          modelId: "gemini-2.5-flash",
          reasoningMode: "gemini",
          port: {
            sendToProvider: () =>
              (async function* () {
                yield {
                  type: "done" as const,
                  model: "gemini-2.5-flash",
                  text: "4",
                  finishReason: "stop" as const,
                };
              })(),
          },
        })),
        readScreenshotAsDataUrl: async () => null,
        getLocale: () => "en",
        getSessionDir: () => null,
      },
    });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "2 + 2" });

    await vi.waitFor(() => {
      expect(sentTo.filter((s) => s.channel === "thread:event-appended")).toHaveLength(1);
    });
    const [appended] = sentTo.filter((s) => s.channel === "thread:event-appended");
    expect(appended?.payload).toMatchObject({ kind: "ask", question: "2 + 2", answer: "4" });
    // Still persisted exactly once, through the log it was given.
    expect(eventLog.append).toHaveBeenCalledTimes(1);
  });

  /**
   * A refusal is still not a *completed answer* — `useThreadEvents()` must
   * never receive a `done`-shaped row for it — but it is now a durable
   * outcome row (decision 3), broadcast on the same channel a real answer
   * uses so the panel picks it up without a second subscription.
   */
  it("broadcasts thread:event-appended with an outcome, not a completed answer, when the ask never completes", async () => {
    const eventLog = fakeEventLog();
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: {
        profilesRoot,
        eventLog,
        resolveProvider: fakeAskProviderResolver(async () => ({
          ok: false,
          reason: "no",
          reasoningMode: "gemini",
        })),
        readScreenshotAsDataUrl: async () => null,
        getLocale: () => "en",
        getSessionDir: () => null,
      },
    });

    await invoke("ask:ask", { profileSlug: "missing", question: "2 + 2" });

    await vi.waitFor(() => {
      expect(sentTo.filter((s) => s.channel === "ask:chunk").length).toBeGreaterThan(0);
    });
    await vi.waitFor(() => {
      expect(sentTo.filter((s) => s.channel === "thread:event-appended")).toHaveLength(1);
    });
    // The `missing` profile does not exist, so `runAsk` never reaches
    // `resolveProvider` at all — the outcome is the missing-profile error,
    // not the mocked refusal (that path is `registerAskIpc — durable
    // outcome events`'s own `phase: request` test, below).
    const [appended] = sentTo.filter((s) => s.channel === "thread:event-appended");
    expect(appended?.payload).toMatchObject({
      kind: "ask",
      answer: "",
      outcome: { kind: "error", phase: "request" },
    });
  });
});

describe("registerAskIpc — durable outcome events (composer cleanup plan, decision 3)", () => {
  function scriptedDeps(overrides: Partial<AskSessionDeps> = {}): AskSessionDeps {
    return {
      profilesRoot,
      eventLog: fakeEventLog(),
      resolveProvider: fakeAskProviderResolver(vi.fn()),
      readScreenshotAsDataUrl: async () => null,
      getLocale: () => "en",
      getSessionDir: () => null,
      ...overrides,
    };
  }

  it("writes phase: request for a missing profile, and never a completed-answer shape", async () => {
    const eventLog = fakeEventLog();
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: scriptedDeps({ eventLog }),
    });

    await invoke("ask:ask", { profileSlug: "no-such-profile", question: "hi" });

    await vi.waitFor(() => expect(eventLog.append).toHaveBeenCalledTimes(1));
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "ask",
        question: "hi",
        answer: "",
        outcome: expect.objectContaining({ kind: "error", phase: "request" }),
      }),
    );
  });

  it("writes phase: answer for a provider error mid-stream", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: scriptedDeps({
        eventLog,
        resolveProvider: fakeAskProviderResolver(async () => ({
          ok: true,
          modelId: "gemini-2.5-flash",
          reasoningMode: "gemini",
          port: {
            sendToProvider: () =>
              (async function* () {
                yield { type: "error" as const, message: "provider unavailable" };
              })(),
          },
        })),
      }),
    });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "hi" });

    await vi.waitFor(() => expect(eventLog.append).toHaveBeenCalledTimes(1));
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "ask",
        answer: "",
        outcome: { kind: "error", phase: "answer" },
      }),
    );
  });

  it("never writes an outcome for a successful done", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: scriptedDeps({
        eventLog,
        resolveProvider: fakeAskProviderResolver(async () => ({
          ok: true,
          modelId: "gemini-2.5-flash",
          reasoningMode: "gemini",
          port: {
            sendToProvider: () =>
              (async function* () {
                yield {
                  type: "done" as const,
                  model: "gemini-2.5-flash",
                  text: "4",
                  finishReason: "stop" as const,
                };
              })(),
          },
        })),
      }),
    });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "2 + 2" });

    await vi.waitFor(() => expect(eventLog.append).toHaveBeenCalledTimes(1));
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "ask", answer: "4" }),
    );
    expect(vi.mocked(eventLog.append).mock.calls[0]![0]).not.toHaveProperty("outcome");
  });

  it("never writes an outcome for a failed explain — its own row already reports the failure", async () => {
    const eventLog = fakeEventLog();
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: scriptedDeps({ eventLog }),
    });

    await invoke("ask:ask", {
      profileSlug: "some-profile",
      action: "explain",
      question: null,
      parentAskId: "parent-1",
    });

    await vi.waitFor(() => {
      expect(sentTo.filter((s) => s.channel === "ask:chunk").length).toBeGreaterThan(0);
    });
    expect(eventLog.append).not.toHaveBeenCalled();
  });
});

/**
 * ADR-0033: exactly one terminal per `askId`, one row per `askId`, written
 * to the session that was current when the Ask started, and broadcasting
 * never throws.
 */
describe("registerAskIpc — terminal discipline (spec D5, D6)", () => {
  /** `port` is any fake `ProviderPort`; typed loosely so each test can script its own. */
  function answeringDeps(eventLog: ReturnType<typeof fakeEventLog>, port: unknown): AskSessionDeps {
    return {
      profilesRoot,
      eventLog,
      resolveProvider: fakeAskProviderResolver(async () => ({
        ok: true,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
        port: port as never,
      })),
      readScreenshotAsDataUrl: async () => null,
      getLocale: () => "en",
      getSessionDir: () => null,
    };
  }

  const answer = {
    sendToProvider: () =>
      (async function* () {
        yield { type: "text-delta" as const, text: "4" };
        yield {
          type: "done" as const,
          model: "gemini-2.5-flash",
          text: "4",
          finishReason: "stop" as const,
        };
      })(),
  };

  function terminals(): AskStreamEvent[] {
    return chunkEvents().filter((event) =>
      ["done", "error", "refused", "cancelled"].includes(event.type),
    );
  }

  function chunkEvents(): AskStreamEvent[] {
    return sentTo
      .filter((s) => s.channel === IPC_CHANNELS.askChunk)
      .map((s) => (s.payload as { event: AskStreamEvent }).event);
  }

  function windowsWith(throwing: (channel: string) => boolean) {
    const healthy = {
      isDestroyed: () => false,
      webContents: {
        isDestroyed: () => false,
        send: (channel: string, payload: unknown) => sentTo.push({ channel, payload }),
      },
    };
    const broken = {
      isDestroyed: () => false,
      webContents: {
        isDestroyed: () => false,
        send: (channel: string) => {
          if (throwing(channel)) throw new Error("Render frame was disposed");
        },
      },
    };
    vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
      broken,
      healthy,
    ] as unknown as InstanceType<typeof BrowserWindow>[]);
  }

  it("a window whose send throws cannot end the run: one terminal, one row, no rejection (I1, I7)", async () => {
    windowsWith(() => true);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    registerAskIpc({ getPanelWindow: () => null, askSessionDeps: answeringDeps(eventLog, answer) });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "2 + 2" });

    await vi.waitFor(() => expect(terminals()).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    process.off("unhandledRejection", unhandled);
    expect(terminals()).toEqual([
      { type: "done", model: "gemini-2.5-flash", text: "4", finishReason: "stop" },
    ]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("a thread:event-appended send that throws after a successful append writes no second row", async () => {
    windowsWith((channel) => channel === IPC_CHANNELS.threadEventAppended);
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    registerAskIpc({ getPanelWindow: () => null, askSessionDeps: answeringDeps(eventLog, answer) });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "2 + 2" });

    await vi.waitFor(() => expect(terminals()).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(terminals()).toEqual([
      { type: "done", model: "gemini-2.5-flash", text: "4", finishReason: "stop" },
    ]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.not.objectContaining({ outcome: expect.anything() }),
    );
  });

  it("a save failure is one error terminal, never a done first, and no outcome row (I2)", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    eventLog.append.mockRejectedValue(new Error("disk full"));
    registerAskIpc({ getPanelWindow: () => null, askSessionDeps: answeringDeps(eventLog, answer) });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "2 + 2" });

    await vi.waitFor(() => expect(terminals()).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(terminals()).toEqual([{ type: "error", message: ASK_SAVE_FAILED_MESSAGE }]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
  });

  it("writes the row to the session that was current when the Ask started (I7)", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionA = fakeEventLog();
    const sessionB = fakeEventLog();
    let current = sessionA;
    let release: () => void = () => {};
    const gated = {
      sendToProvider: () =>
        (async function* () {
          yield { type: "text-delta" as const, text: "4" };
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "4",
            finishReason: "stop" as const,
          };
        })(),
    };
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: answeringDeps(fakeEventLog(), gated),
      bindSessionLog: () => {
        const bound = current;
        return { eventLog: bound, getSessionDir: () => null };
      },
    });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "2 + 2" });
    await vi.waitFor(() => expect(chunkEvents()).toHaveLength(1));
    current = sessionB;
    release();

    await vi.waitFor(() => expect(terminals()).toHaveLength(1));
    expect(sessionA.append).toHaveBeenCalledTimes(1);
    expect(sessionB.append).not.toHaveBeenCalled();
  });

  it("abortAll resolves once every in-flight Ask has written its row", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    const hanging = {
      // Never yields; ends (with no terminal) once its signal aborts.
      sendToProvider: (_request: unknown, signal?: AbortSignal) => ({
        [Symbol.asyncIterator]: () => ({
          next: () =>
            new Promise<IteratorResult<never>>((resolve) =>
              signal?.addEventListener("abort", () => resolve({ done: true, value: undefined })),
            ),
        }),
      }),
    };
    const askIpc = registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: answeringDeps(eventLog, hanging),
    });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "2 + 2" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await askIpc.abortAll();

    expect(terminals()).toEqual([{ type: "cancelled" }]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
  });

  it("an error after text writes one interrupted row and no outcome row (ADR-0032, I7)", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    const failing = {
      sendToProvider: () =>
        (async function* () {
          yield { type: "text-delta" as const, text: "Use " };
          yield { type: "error" as const, message: "Gemini is unavailable right now." };
        })(),
    };
    registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: answeringDeps(eventLog, failing),
    });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "2 + 2" });

    await vi.waitFor(() => expect(terminals()).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(eventLog.append).toHaveBeenCalledTimes(1);
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        answer: "Use ",
        outcome: { kind: "interrupted", phase: "answer", cause: "error" },
      }),
    );
  });

  it("a session close mid-answer writes the interrupted row before abortAll resolves", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    const streaming = {
      sendToProvider: (_request: unknown, signal?: AbortSignal) =>
        (async function* () {
          yield { type: "text-delta" as const, text: "Half an answer" };
          await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve()));
        })(),
    };
    const askIpc = registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: answeringDeps(eventLog, streaming),
    });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "2 + 2" });
    await vi.waitFor(() => expect(chunkEvents()).toHaveLength(1));
    await askIpc.abortAll();

    expect(terminals()).toEqual([{ type: "cancelled" }]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        answer: "Half an answer",
        outcome: { kind: "interrupted", phase: "answer", cause: "session-closed" },
      }),
    );
  });

  it("abortAll stops waiting after its cap when an Ask cannot finish", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    eventLog.append.mockImplementation(() => new Promise<void>(() => {}));
    const askIpc = registerAskIpc({
      getPanelWindow: () => null,
      askSessionDeps: answeringDeps(eventLog, answer),
    });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "2 + 2" });
    await vi.waitFor(() => expect(eventLog.append).toHaveBeenCalled());

    await expect(askIpc.abortAll({ waitMs: 20 })).resolves.toBeUndefined();
  });
});

/** Spec D11: batch deltas in main, and send them only to the window that renders them. */
describe("registerAskIpc — delta batching and routing (spec D11)", () => {
  function fakeWindow(
    name: string,
    log: Array<{ window: string; channel: string; payload: unknown }>,
  ) {
    return {
      isDestroyed: () => false,
      webContents: {
        isDestroyed: () => false,
        send: (channel: string, payload: unknown) => log.push({ window: name, channel, payload }),
      },
    } as unknown as InstanceType<typeof BrowserWindow>;
  }

  function depsWith(port: unknown): AskSessionDeps {
    return {
      profilesRoot,
      eventLog: fakeEventLog(),
      resolveProvider: fakeAskProviderResolver(async () => ({
        ok: true,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
        port: port as never,
      })),
      readScreenshotAsDataUrl: async () => null,
      getLocale: () => "en",
      getSessionDir: () => null,
    };
  }

  const WORDS = Array.from({ length: 40 }, (_, i) => `word${i} `);
  const manyDeltas = {
    sendToProvider: () =>
      (async function* () {
        for (const word of WORDS) yield { type: "text-delta" as const, text: word };
        yield {
          type: "done" as const,
          model: "gemini-2.5-flash",
          text: WORDS.join(""),
          finishReason: "stop" as const,
        };
      })(),
  };

  function eventsFor(
    log: Array<{ window: string; channel: string; payload: unknown }>,
    window: string,
  ): AskStreamEvent[] {
    return log
      .filter((entry) => entry.window === window && entry.channel === IPC_CHANNELS.askChunk)
      .map((entry) => (entry.payload as { event: AskStreamEvent }).event);
  }

  it("coalesces deltas, keeping their order and text, and the terminal last (I3)", async () => {
    const log: Array<{ window: string; channel: string; payload: unknown }> = [];
    const panel = fakeWindow("panel", log);
    vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([panel]);
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    registerAskIpc({ getPanelWindow: () => panel, askSessionDeps: depsWith(manyDeltas) });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "q" });
    await vi.waitFor(() => expect(eventsFor(log, "panel").at(-1)?.type).toBe("done"));

    const events = eventsFor(log, "panel");
    const deltas = events.filter((event) => event.type === "text-delta");
    expect(deltas.length).toBeLessThan(WORDS.length);
    expect(deltas.map((event) => (event as { text: string }).text).join("")).toBe(WORDS.join(""));
    expect(events.at(-1)).toMatchObject({ type: "done", text: WORDS.join("") });
    expect(events.slice(0, -1).every((event) => event.type === "text-delta")).toBe(true);
  });

  it("sends deltas only to the panel; every window gets the first event and the terminal", async () => {
    const log: Array<{ window: string; channel: string; payload: unknown }> = [];
    const panel = fakeWindow("panel", log);
    const widget = fakeWindow("widget", log);
    vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([panel, widget]);
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    registerAskIpc({ getPanelWindow: () => panel, askSessionDeps: depsWith(manyDeltas) });

    await invoke("ask:ask", { profileSlug: profile.slug, question: "q" });
    await vi.waitFor(() => expect(eventsFor(log, "widget").at(-1)?.type).toBe("done"));

    expect(eventsFor(log, "widget")).toEqual([
      { type: "text-delta", text: WORDS[0] },
      expect.objectContaining({ type: "done" }),
    ]);
    expect(eventsFor(log, "panel").length).toBeGreaterThan(2);
  });
});
