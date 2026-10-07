import { BrowserWindow, ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  IPC_CHANNELS,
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

describe("capture:failure-changed", () => {
  function register(currentRunId: () => string | null = () => "run"): TranscriptionService {
    const service = { ...fakeService(), currentRunId } as unknown as TranscriptionService;
    registerTranscriptionIpc({
      service,
      getReplayFixtures: async () => [],
      listEngines: async () => [],
    });
    return service;
  }

  const failureEvents = () =>
    sentTo.filter((s) => s.channel === IPC_CHANNELS.captureFailureChanged).map((s) => s.payload);

  const report = (captureErrors: CaptureStateReport["captureErrors"], engineRunId = "run") =>
    invoke(IPC_CHANNELS.transcriptionReportCaptureState, {
      ...REPORT,
      engineRunId,
      captureErrors,
    });

  it("broadcasts a failure once a channel fails, and an empty set once it recovers", async () => {
    register();

    await report({ mic: "Permission denied by system", system: null });
    expect(failureEvents()).toEqual([
      {
        sessionId: "s1",
        failures: [{ channel: "mic", message: "Permission denied by system" }],
      },
    ]);

    await report({ mic: null, system: null });
    expect(failureEvents()).toHaveLength(2);
    expect(failureEvents()[1]).toEqual({ sessionId: "s1", failures: [] });
  });

  /** Reports arrive on every speaking change and repeat the same errors; the event is a transition, not a heartbeat. */
  it("does not repeat an unchanged failure set", async () => {
    register();

    await report({ mic: "boom", system: null });
    await report({ mic: "boom", system: null });
    await report({ mic: "boom", system: null });

    expect(failureEvents()).toHaveLength(1);
  });

  it("broadcasts again when the set of failed channels changes", async () => {
    register();

    await report({ mic: "boom", system: null });
    await report({ mic: "boom", system: "no source" });

    expect(failureEvents()).toHaveLength(2);
    expect(failureEvents()[1]).toEqual({
      sessionId: "s1",
      failures: [
        { channel: "mic", message: "boom" },
        { channel: "system", message: "no source" },
      ],
    });
  });

  /** A run that starts clean has nothing to clear, so its first report says nothing — "recovered" only ever follows a failure. */
  it("says nothing for a clean report when nothing had failed", async () => {
    register();

    await report({ mic: null, system: null });
    await report({ mic: null, system: null });

    expect(failureEvents()).toEqual([]);
  });

  it("forgets the previous run's failures: a new run starts clean", async () => {
    let runId = "run";
    register(() => runId);

    await report({ mic: "boom", system: null }, "run");
    runId = "run-2";
    await report({ mic: null, system: null }, "run-2");

    // No "recovered" for run-2: it never failed. The one event is run's failure.
    expect(failureEvents()).toHaveLength(1);
  });

  it("ignores a report from a run that is no longer current", async () => {
    register(() => "run-2");

    await report({ mic: "boom", system: null }, "run");

    expect(failureEvents()).toEqual([]);
  });

  it("refuses a report whose captureErrors are not per-channel strings or null", async () => {
    const service = register();

    await expect(
      invoke(IPC_CHANNELS.transcriptionReportCaptureState, {
        ...REPORT,
        captureErrors: { mic: 3, system: null },
      }),
    ).rejects.toThrow(/report-capture-state/);
    expect(service.reportCaptureState).not.toHaveBeenCalled();
  });
});

describe("registerTranscriptionIpc", () => {
  it("routes submit/get-state/report to the service and broadcasts state changes", async () => {
    const submit = vi.fn(() => ({ accepted: true }));
    const service = {
      submit,
      getState: vi.fn(() => STATE),
      reportCaptureState: vi.fn(),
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
    expect(service.reportCaptureState).not.toHaveBeenCalled();
  });
});
