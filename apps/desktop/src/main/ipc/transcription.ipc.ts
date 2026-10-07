import { BrowserWindow, ipcMain } from "electron";
import {
  CAPTURE_CHANNELS,
  IPC_CHANNELS,
  captureFailuresFrom,
  type CaptureChannel,
  type CaptureFailure,
  type CaptureFailureEvent,
  type CaptureStateReport,
  type FlushComplete,
  type FlushRequest,
  type ReplayFixture,
  type TranscriptionEngineOption,
  type TranscriptionEngineState,
} from "@shared/types";
import { log } from "../observability/log";
import type { TranscriptionService } from "../transcription/transcription-service";

export interface RegisterTranscriptionIpcOptions {
  service: TranscriptionService;
  /**
   * Which local engines can run right now (ADR-0017). Injected rather than
   * computed here so a test needs no runtime on disk, and re-read on every
   * call: a person can install Parakeet while the app is open.
   */
  listEngines: () => Promise<TranscriptionEngineOption[]>;
  /** Env-gated test audio (`transcription/replay-fixtures.ts`) — empty in every normal run. */
  getReplayFixtures: () => Promise<ReplayFixture[]>;
}

export interface TranscriptionIpc {
  /** main -> capture owner broadcast: close the open segments up to the Ask cutoff. */
  requestFlush: (request: FlushRequest) => void;
  /** Resolves with the reply carrying `requestId`, or `null` once `timeoutMs` elapses. */
  awaitFlushComplete: (requestId: string, timeoutMs: number) => Promise<FlushComplete | null>;
  /** The `TranscriptionService.onStateChanged` sink — see `bootstrap()`. */
  broadcastState: (state: TranscriptionEngineState) => void;
}

function isSequenceMap(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const map = value as Record<string, unknown>;
  return CAPTURE_CHANNELS.every(
    (channel) =>
      map[channel] === null || (typeof map[channel] === "number" && Number.isInteger(map[channel])),
  );
}

function isFlushComplete(value: unknown): value is FlushComplete {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["requestId"] === "string" &&
    typeof v["sessionId"] === "string" &&
    typeof v["engineRunId"] === "string" &&
    isSequenceMap(v["lastSequenceByChannel"])
  );
}

function isCaptureErrors(value: unknown): value is Record<CaptureChannel, string | null> {
  if (typeof value !== "object" || value === null) return false;
  const map = value as Record<string, unknown>;
  return CAPTURE_CHANNELS.every(
    (channel) => map[channel] === null || typeof map[channel] === "string",
  );
}

function isCaptureStateReport(value: unknown): value is CaptureStateReport {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["sessionId"] === "string" &&
    typeof v["engineRunId"] === "string" &&
    Array.isArray(v["speakingChannels"]) &&
    isCaptureErrors(v["captureErrors"])
  );
}

function sameFailures(a: CaptureFailure[], b: CaptureFailure[]): boolean {
  return (
    a.length === b.length &&
    a.every((f, i) => f.channel === b[i]!.channel && f.message === b[i]!.message)
  );
}

/**
 * Spec §2's channel table. One window owns capture in this build; "capture
 * owner" is every window today, filtered by run id on the renderer side.
 *
 * Nothing here carries transcribed text: speech reaches the renderer only
 * through the existing `thread:event-appended` broadcast, appended by the
 * service via `ThreadIpc.appendAndBroadcast`. Everything the renderer sends is
 * re-validated here — `submit-segment` inside `TranscriptionService.submit`,
 * the two smaller payloads by the guards above — because the renderer is an
 * untrusted boundary even though we wrote both sides of it.
 */
export function registerTranscriptionIpc(
  options: RegisterTranscriptionIpcOptions,
): TranscriptionIpc {
  const { service } = options;
  const flushWaiters = new Map<string, (reply: FlushComplete) => void>();
  /**
   * The failures last broadcast, per engine run. A capture-state report
   * arrives on every speaking change and carries the same `captureErrors`
   * each time, so the transient `capture:failure-changed` event fires only
   * on a transition: when a channel first fails, when the set of failed
   * channels changes, and when it empties again — "capture recovered". A
   * new run starts from "nothing failed", so its first clean report says
   * nothing. This is what the 2026-10-05 session was missing: capture was
   * lost and no window had any signal to show it.
   */
  let lastFailures: { engineRunId: string; failures: CaptureFailure[] } | null = null;

  const broadcast = (channel: string, payload: unknown): void => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
  };

  ipcMain.handle(IPC_CHANNELS.transcriptionSubmitSegment, (_event, segment: unknown) =>
    service.submit(segment),
  );

  ipcMain.handle(IPC_CHANNELS.transcriptionGetState, () => service.getState());

  const broadcastCaptureFailure = (report: CaptureStateReport): void => {
    // Same filter the service applies to the rest of the report: a late
    // report from a superseded run says nothing about the current one.
    if (report.engineRunId !== service.currentRunId()) return;
    const failures = captureFailuresFrom(report.captureErrors);
    const previous = lastFailures?.engineRunId === report.engineRunId ? lastFailures.failures : [];
    lastFailures = { engineRunId: report.engineRunId, failures };
    if (sameFailures(previous, failures)) return;
    const fields = { sessionId: report.sessionId, engineRunId: report.engineRunId };
    for (const failure of failures) {
      log("warn", "capture.failed", {
        ...fields,
        channel: failure.channel,
        message: failure.message,
      });
    }
    if (failures.length === 0) log("info", "capture.recovered", fields);
    const event: CaptureFailureEvent = { sessionId: report.sessionId, failures };
    broadcast(IPC_CHANNELS.captureFailureChanged, event);
  };

  ipcMain.handle(IPC_CHANNELS.transcriptionReportCaptureState, (_event, report: unknown) => {
    if (!isCaptureStateReport(report)) {
      throw new Error("transcription:report-capture-state expects a CaptureStateReport");
    }
    service.reportCaptureState(report);
    broadcastCaptureFailure(report);
  });

  ipcMain.handle(IPC_CHANNELS.transcriptionFlushComplete, (_event, reply: unknown) => {
    if (!isFlushComplete(reply)) {
      throw new Error("transcription:flush-complete expects a FlushComplete");
    }
    // A reply nobody is waiting for (a late flush, a cancelled Ask) is simply
    // dropped — the waiter's own deadline already answered for it.
    flushWaiters.get(reply.requestId)?.(reply);
  });

  ipcMain.handle(IPC_CHANNELS.transcriptionGetReplayFixtures, () => options.getReplayFixtures());

  ipcMain.handle(IPC_CHANNELS.transcriptionEngines, () => options.listEngines());

  return {
    requestFlush: (request) => broadcast(IPC_CHANNELS.transcriptionFlushRequest, request),
    awaitFlushComplete: (requestId, timeoutMs) =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          flushWaiters.delete(requestId);
          resolve(null);
        }, timeoutMs);
        flushWaiters.set(requestId, (reply) => {
          clearTimeout(timer);
          flushWaiters.delete(requestId);
          resolve(reply);
        });
      }),
    broadcastState: (state) => broadcast(IPC_CHANNELS.transcriptionStateChanged, state),
  };
}
