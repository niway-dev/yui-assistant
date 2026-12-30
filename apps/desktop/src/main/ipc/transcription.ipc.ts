import { BrowserWindow, ipcMain } from "electron";
import {
  CAPTURE_CHANNELS,
  CAPTURE_GAP_REASONS,
  IPC_CHANNELS,
  type CaptionPreview,
  type CaptureStateReport,
  type FlushComplete,
  type FlushRequest,
  type LiveCaptionUpdate,
  type ReplayFixture,
  type TranscriptionEngineOption,
  type TranscriptionEngineState,
} from "@shared/types";
import { isChannelHealth } from "@invisible-assistant/overlay-core/transcription-health";
import { maxSegmentBytes, type TranscriptionService } from "../transcription/transcription-service";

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
  /** The `TranscriptionService.onCaption` sink. */
  broadcastCaption: (update: LiveCaptionUpdate) => void;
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

function isCaptureGap(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const g = value as Record<string, unknown>;
  return (
    (g["channel"] === "mic" || g["channel"] === "system") &&
    typeof g["startMs"] === "number" &&
    Number.isFinite(g["startMs"]) &&
    typeof g["endMs"] === "number" &&
    Number.isFinite(g["endMs"]) &&
    g["endMs"] >= g["startMs"] &&
    (CAPTURE_GAP_REASONS as readonly unknown[]).includes(g["reason"])
  );
}

function isCaptureStateReport(value: unknown): value is CaptureStateReport {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const channels = v["channels"];
  return (
    typeof v["sessionId"] === "string" &&
    typeof v["engineRunId"] === "string" &&
    Array.isArray(v["speakingChannels"]) &&
    (v["running"] === undefined || typeof v["running"] === "boolean") &&
    (channels === undefined ||
      (typeof channels === "object" &&
        channels !== null &&
        CAPTURE_CHANNELS.every((channel) =>
          isChannelHealth((channels as Record<string, unknown>)[channel]),
        ))) &&
    (v["gaps"] === undefined || (Array.isArray(v["gaps"]) && v["gaps"].every(isCaptureGap))) &&
    (v["lastFrameAt"] === undefined ||
      (typeof v["lastFrameAt"] === "object" &&
        v["lastFrameAt"] !== null &&
        CAPTURE_CHANNELS.every((channel) => {
          const at = (v["lastFrameAt"] as Record<string, unknown>)[channel];
          return at === null || (typeof at === "number" && Number.isFinite(at));
        })))
  );
}

/** A malformed payload kills the engine server, so a preview is checked like a segment. */
function isCaptionPreview(value: unknown): value is CaptionPreview {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const pcm16 = v["pcm16"];
  return (
    typeof v["sessionId"] === "string" &&
    v["sessionId"].length > 0 &&
    typeof v["engineRunId"] === "string" &&
    v["engineRunId"].length > 0 &&
    (v["channel"] === "mic" || v["channel"] === "system") &&
    typeof v["sequence"] === "number" &&
    Number.isInteger(v["sequence"]) &&
    v["sequence"] >= 0 &&
    typeof v["startedAt"] === "number" &&
    Number.isFinite(v["startedAt"]) &&
    typeof v["endedAt"] === "number" &&
    Number.isFinite(v["endedAt"]) &&
    v["startedAt"] <= v["endedAt"] &&
    pcm16 instanceof Uint8Array &&
    pcm16.byteLength > 0 &&
    pcm16.byteLength % 2 === 0 &&
    pcm16.byteLength <= maxSegmentBytes()
  );
}

/**
 * Spec §2's channel table. One window owns capture in this build; "capture
 * owner" is every window today, filtered by run id on the renderer side.
 *
 * Committed speech reaches the renderer only through the existing
 * `thread:event-appended` broadcast, appended by the service via
 * `ThreadIpc.appendAndBroadcast`; the only text sent from here is the
 * provisional caption, which is never written down. Everything the renderer
 * sends is re-validated here — `submit-segment` inside
 * `TranscriptionService.submit`, the other payloads by the guards above —
 * because the renderer is an untrusted boundary even though we wrote both
 * sides of it.
 */
export function registerTranscriptionIpc(
  options: RegisterTranscriptionIpcOptions,
): TranscriptionIpc {
  const { service } = options;
  const flushWaiters = new Map<string, (reply: FlushComplete) => void>();

  const broadcast = (channel: string, payload: unknown): void => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
  };

  ipcMain.handle(IPC_CHANNELS.transcriptionSubmitSegment, (_event, segment: unknown) =>
    service.submit(segment),
  );

  ipcMain.handle(IPC_CHANNELS.transcriptionSubmitPreview, (_event, preview: unknown) => {
    if (!isCaptionPreview(preview)) {
      throw new Error("transcription:submit-preview expects a CaptionPreview");
    }
    return service.submitPreview(preview);
  });

  ipcMain.handle(IPC_CHANNELS.transcriptionGetState, () => service.getState());

  ipcMain.handle(IPC_CHANNELS.transcriptionReportCaptureState, (_event, report: unknown) => {
    if (!isCaptureStateReport(report)) {
      throw new Error("transcription:report-capture-state expects a CaptureStateReport");
    }
    service.reportCaptureState(report);
  });

  ipcMain.handle(IPC_CHANNELS.transcriptionRetry, () => service.retry());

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
    broadcastCaption: (update) => broadcast(IPC_CHANNELS.transcriptionLiveCaption, update),
  };
}
