import { STOPPED_HEALTH } from "@invisible-assistant/overlay-core/transcription-health";
import { BrowserWindow, ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  IPC_CHANNELS,
  type CaptionPreview,
  type CaptureStateReport,
  type ReplayFixture,
  type TranscriptionEngineState,
} from "@shared/types";
import type { TranscriptionService } from "../transcription/transcription-service";
import { registerTranscriptionIpc } from "./transcription.ipc";

/** Same pattern as `thread.ipc.test.ts`/`profiles.ipc.test.ts`: unit-test a module that calls live Electron APIs (`ipcMain.handle`, `BrowserWindow.getAllWindows`) without a live Electron process. */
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

const STATE: TranscriptionEngineState = {
  status: "ready",
  engineRunId: "run",
  modelId: "large-v3-turbo",
  detail: null,
  queueDepth: 0,
  inFlight: false,
  speakingChannels: [],
  droppedCount: 0,
  health: STOPPED_HEALTH,
};

const REPORT: CaptureStateReport = {
  sessionId: "s1",
  engineRunId: "run",
  speakingChannels: ["mic"],
  captureErrors: { mic: null, system: null },
};

/** The service is exercised in `transcription-service.test.ts`; this suite only proves the IPC surface routes to it. */
function fakeService(): TranscriptionService {
  return {
    submit: vi.fn(() => ({ accepted: true })),
    getState: vi.fn(() => STATE),
    reportCaptureState: vi.fn(),
    retry: vi.fn(() => true),
    waitForSettled: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    currentRunId: () => "run",
  } as unknown as TranscriptionService;
}

let sentTo: { channel: string; payload: unknown }[];

beforeEach(() => {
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

describe("registerTranscriptionIpc", () => {
  it("routes submit/get-state/report to the service and broadcasts state changes", async () => {
    const submit = vi.fn(() => ({ accepted: true }));
    const service = {
      submit,
      getState: vi.fn(() => STATE),
      reportCaptureState: vi.fn(),
      retry: vi.fn(() => true),
      waitForSettled: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      currentRunId: () => "run",
    } as unknown as TranscriptionService;

    const ipc = registerTranscriptionIpc({
      service,
      getReplayFixtures: async () => [],
      listEngines: async () => [],
    });

    expect(await invoke(IPC_CHANNELS.transcriptionSubmitSegment, { any: "thing" })).toEqual({
      accepted: true,
    });
    expect(submit).toHaveBeenCalledWith({ any: "thing" });
    expect(await invoke(IPC_CHANNELS.transcriptionGetState)).toBe(STATE);
    await invoke(IPC_CHANNELS.transcriptionReportCaptureState, REPORT);
    expect(service.reportCaptureState).toHaveBeenCalledWith(REPORT);
    expect(await invoke(IPC_CHANNELS.transcriptionRetry)).toBe(true);
    expect(service.retry).toHaveBeenCalledTimes(1);

    ipc.broadcastState(STATE);
    expect(sentTo).toContainEqual({
      channel: IPC_CHANNELS.transcriptionStateChanged,
      payload: STATE,
    });
  });

  it("requestFlush broadcasts and awaitFlushComplete resolves with the matching reply, null on timeout", async () => {
    const ipc = registerTranscriptionIpc({
      service: fakeService(),
      getReplayFixtures: async () => [],
      listEngines: async () => [],
    });
    const request = { requestId: "r1", sessionId: "s1", engineRunId: "run", cutoff: null };

    const waiting = ipc.awaitFlushComplete("r1", 200);
    ipc.requestFlush(request);
    expect(sentTo).toContainEqual({
      channel: IPC_CHANNELS.transcriptionFlushRequest,
      payload: request,
    });

    const reply = {
      requestId: "r1",
      sessionId: "s1",
      engineRunId: "run",
      lastSequenceByChannel: { mic: 3, system: null },
    };
    await invoke(IPC_CHANNELS.transcriptionFlushComplete, { ...reply, requestId: "other" }); // ignored
    await invoke(IPC_CHANNELS.transcriptionFlushComplete, reply);

    await expect(waiting).resolves.toEqual(reply);
    await expect(ipc.awaitFlushComplete("never", 20)).resolves.toBeNull();
  });

  it("rejects a malformed flush-complete and serves replay fixtures", async () => {
    const fixtures: ReplayFixture[] = [
      { channel: "mic", sampleRate: 16000, pcm16: new Uint8Array(2) },
    ];
    registerTranscriptionIpc({
      service: fakeService(),
      getReplayFixtures: async () => fixtures,
      listEngines: async () => [],
    });

    await expect(invoke(IPC_CHANNELS.transcriptionFlushComplete, { requestId: 1 })).rejects.toThrow(
      /flush-complete/,
    );
    expect(await invoke(IPC_CHANNELS.transcriptionGetReplayFixtures)).toBe(fixtures);
  });

  it("rejects a malformed capture-state report before it reaches the service", async () => {
    const service = fakeService();
    registerTranscriptionIpc({
      service,
      getReplayFixtures: async () => [],
      listEngines: async () => [],
    });

    await expect(
      invoke(IPC_CHANNELS.transcriptionReportCaptureState, { sessionId: "s1" }),
    ).rejects.toThrow(/report-capture-state/);
    // Channel health is a closed set: anything else is refused, not trusted.
    await expect(
      invoke(IPC_CHANNELS.transcriptionReportCaptureState, {
        ...REPORT,
        running: true,
        channels: { mic: "on fire", system: "live" },
      }),
    ).rejects.toThrow(/report-capture-state/);
    await expect(
      invoke(IPC_CHANNELS.transcriptionReportCaptureState, { ...REPORT, running: "yes" }),
    ).rejects.toThrow(/report-capture-state/);
    await expect(
      invoke(IPC_CHANNELS.transcriptionReportCaptureState, {
        ...REPORT,
        gaps: [{ channel: "mic", startMs: 5, endMs: 1, reason: "input-lost" }],
      }),
    ).rejects.toThrow(/report-capture-state/);
    expect(service.reportCaptureState).not.toHaveBeenCalled();
  });
});

describe("registerTranscriptionIpc live captions", () => {
  const PREVIEW: CaptionPreview = {
    sessionId: "s1",
    engineRunId: "run",
    channel: "mic",
    sequence: 3,
    startedAt: 10_000,
    endedAt: 10_800,
    pcm16: new Uint8Array(25_600),
  };

  function register() {
    const submitPreview = vi.fn(() => ({ accepted: true }));
    const ipc = registerTranscriptionIpc({
      service: { ...fakeService(), submitPreview } as unknown as TranscriptionService,
      getReplayFixtures: async () => [],
      listEngines: async () => [],
    });
    return { ipc, submitPreview };
  }

  it("routes a well-formed preview to the service", async () => {
    const { submitPreview } = register();

    await expect(invoke(IPC_CHANNELS.transcriptionSubmitPreview, PREVIEW)).resolves.toEqual({
      accepted: true,
    });
    expect(submitPreview).toHaveBeenCalledWith(PREVIEW);
  });

  it.each([
    ["not an object", null],
    ["no session id", { ...PREVIEW, sessionId: "" }],
    ["no run id", { ...PREVIEW, engineRunId: undefined }],
    ["an unknown channel", { ...PREVIEW, channel: "room" }],
    ["a fractional sequence", { ...PREVIEW, sequence: 1.5 }],
    ["a negative sequence", { ...PREVIEW, sequence: -1 }],
    ["empty pcm16", { ...PREVIEW, pcm16: new Uint8Array(0) }],
    ["odd-length pcm16", { ...PREVIEW, pcm16: new Uint8Array(3) }],
    ["pcm16 that is not bytes", { ...PREVIEW, pcm16: [1, 2] }],
    ["pcm16 over the size limit", { ...PREVIEW, pcm16: new Uint8Array(13 * 16_000 * 2 + 2) }],
    ["a non-finite start", { ...PREVIEW, startedAt: Number.NaN }],
    ["a non-finite end", { ...PREVIEW, endedAt: Number.POSITIVE_INFINITY }],
    ["a start after the end", { ...PREVIEW, startedAt: 10_801 }],
  ])("refuses %s before it reaches the engine", async (_name, payload) => {
    const { submitPreview } = register();

    await expect(
      Promise.resolve().then(() => invoke(IPC_CHANNELS.transcriptionSubmitPreview, payload)),
    ).rejects.toThrow("CaptionPreview");
    expect(submitPreview).not.toHaveBeenCalled();
  });

  it("broadcasts a caption to every window", () => {
    const { ipc } = register();
    const update = {
      sessionId: "s1",
      channel: "mic" as const,
      caption: { sequence: 3, startedAt: 10_000, text: "so far" },
    };

    ipc.broadcastCaption(update);

    expect(sentTo).toEqual([{ channel: IPC_CHANNELS.transcriptionLiveCaption, payload: update }]);
  });
});
