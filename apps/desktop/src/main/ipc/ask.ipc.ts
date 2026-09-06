import { randomBytes } from "node:crypto";
import { BrowserWindow, ipcMain } from "electron";
import { CAPTURE_CHANNELS, IPC_CHANNELS, type CaptureCutoff } from "@shared/types";
import type { AskPendingDecision, AskRequest, AskStreamEvent } from "@shared/types/ask";
import {
  runAsk,
  ASK_PREPARATION_LIMIT_MS,
  type AskContextPreparation,
  type AskSessionDeps,
} from "../ai/ask-session";
import type { TranscriptionService } from "../transcription/transcription-service";
import type { TranscriptionIpc } from "./transcription.ipc";

export interface RegisterAskIpcOptions {
  askSessionDeps: AskSessionDeps;
  /** Absent when no transcription subsystem is wired: an Ask then waits for nothing. */
  transcription?: {
    ipc: TranscriptionIpc;
    service: TranscriptionService;
    getCurrentSessionId: () => string | null;
  };
}

export interface AskIpc {
  /** Aborts every in-flight ask — session close (spec §7) is the only caller. */
  abortAll(): void;
}

const VALID_DECISIONS = new Set<string>(["wait", "proceed", "cancel"]);

function isCaptureCutoff(value: unknown): value is CaptureCutoff {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate["atEpochMs"] !== "number" || !Number.isFinite(candidate["atEpochMs"])) {
    return false;
  }
  const frames = candidate["lastFrameIndexByChannel"];
  if (typeof frames !== "object" || frames === null) return false;
  const map = frames as Record<string, unknown>;
  return CAPTURE_CHANNELS.every(
    (channel) =>
      map[channel] === null || (typeof map[channel] === "number" && Number.isInteger(map[channel])),
  );
}

function isValidAskRequest(value: unknown): value is AskRequest {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate["profileSlug"] !== "string" || candidate["profileSlug"].length === 0)
    return false;
  if (typeof candidate["question"] !== "string" || candidate["question"].trim().length === 0)
    return false;
  // `undefined` is as absent as a missing key: `AskRequest.imageRef` is
  // optional, and Electron's structured clone *preserves* a key whose value is
  // `undefined` rather than dropping it — so `{ imageRef: undefined }`, which
  // is exactly what `use-ask.ts` sends for an Ask without a screenshot, arrives
  // here with the key present. Without this clause every panel Ask was refused
  // (found by Phase 11's manual session; the `captureCutoff` branch below
  // already had it).
  if (
    "imageRef" in candidate &&
    candidate["imageRef"] !== null &&
    candidate["imageRef"] !== undefined &&
    typeof candidate["imageRef"] !== "string"
  ) {
    return false;
  }
  if (
    "captureCutoff" in candidate &&
    candidate["captureCutoff"] !== null &&
    candidate["captureCutoff"] !== undefined &&
    !isCaptureCutoff(candidate["captureCutoff"])
  ) {
    return false;
  }
  return true;
}

/**
 * The Ask IPC transport (`docs/execution-plan.md` Phase 8): `ask:ask`
 * (invoke) kicks off `runAsk` in the background and returns immediately with
 * an id; every event `runAsk` yields is broadcast on `ask:chunk`, tagged
 * with that same id, to every window — the renderer's own transport
 * (`use-ask.ts`) filters to the run it started. This mirrors
 * `thread.ipc.ts`'s established "one broadcast channel, main owns delivery"
 * shape, not a direct Electron-channel subscription in a React component
 * (`09` §6's own architecture instruction).
 *
 * The cutoff protocol (spec §7) lives here, and not in `ask-session.ts`,
 * because it is the one place that holds both IPC surfaces: it broadcasts
 * `transcription:flush-request` with the cutoff the renderer froze at
 * activation, waits for the matching `flush-complete`, and only then waits on
 * the engine's per-channel barrier — the whole preparation bounded by
 * `ASK_PREPARATION_LIMIT_MS`, after which the person decides.
 */
export function registerAskIpc(options: RegisterAskIpcOptions): AskIpc {
  const decisions = new Map<string, (decision: AskPendingDecision) => void>();
  const controllers = new Map<string, AbortController>();

  const broadcastChunk = (askId: string, event: AskStreamEvent): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.askChunk, { askId, event });
    }
  };

  const transcription = options.transcription;
  const prepareContext: AskContextPreparation | undefined = transcription
    ? {
        prepare: async (cutoff, signal) => {
          const sessionId = transcription.getCurrentSessionId();
          const engineRunId = transcription.service.currentRunId();
          // No session or no run: there is no capture to flush and nothing
          // outstanding, so the ask is complete by definition.
          if (!sessionId || !engineRunId) return { pending: 0, reason: null };
          const startedAt = Date.now();
          const requestId = randomBytes(8).toString("hex");
          transcription.ipc.requestFlush({ requestId, sessionId, engineRunId, cutoff });
          const reply = await transcription.ipc.awaitFlushComplete(
            requestId,
            ASK_PREPARATION_LIMIT_MS,
          );
          if (!reply) {
            return { pending: 1, reason: "The capture owner did not confirm the flush in time" };
          }
          // The limit covers the whole preparation, not each half of it: what
          // the flush already spent is not spent again on the barrier.
          const remaining = Math.max(0, ASK_PREPARATION_LIMIT_MS - (Date.now() - startedAt));
          const result = await transcription.service.waitForSettled(
            reply.lastSequenceByChannel,
            remaining,
            signal,
          );
          if (result.cancelled) {
            return { pending: result.pending, reason: "The session closed while preparing" };
          }
          return {
            pending: result.pending,
            reason:
              result.pending > 0
                ? `${result.pending} segment(s) of recent speech still transcribing`
                : null,
          };
        },
        awaitDecision: (askId, signal) =>
          new Promise((resolve) => {
            // A signal aborted *before* this promise exists never fires its
            // listener, and the ask would then wait for a decision nobody can
            // give — the close already happened. Cancel it here instead.
            if (signal.aborted) {
              resolve("cancel");
              return;
            }
            const onAbort = (): void => {
              decisions.delete(askId);
              resolve("cancel");
            };
            signal.addEventListener("abort", onAbort, { once: true });
            decisions.set(askId, (decision) => {
              signal.removeEventListener("abort", onAbort);
              decisions.delete(askId);
              resolve(decision);
            });
          }),
      }
    : undefined;

  const runAndBroadcast = async (askId: string, request: AskRequest): Promise<void> => {
    const controller = new AbortController();
    controllers.set(askId, controller);
    try {
      const deps = { ...options.askSessionDeps, prepareContext };
      for await (const event of runAsk(request, deps, askId, controller.signal)) {
        broadcastChunk(askId, event);
      }
    } catch (error) {
      // A defensive last resort — `runAsk` itself already turns every
      // expected failure (missing profile, refusal, provider error) into a
      // yielded event; this only fires for a genuinely unexpected exception
      // (e.g. a filesystem error reading the profile), and still reports it
      // on the same channel rather than leaving the renderer's pending state
      // hanging forever.
      const message = error instanceof Error ? error.message : "An unknown error occurred.";
      broadcastChunk(askId, { type: "error", message });
    } finally {
      controllers.delete(askId);
      decisions.delete(askId);
    }
  };

  ipcMain.handle(IPC_CHANNELS.askAsk, (_event, request: unknown) => {
    if (!isValidAskRequest(request)) {
      throw new Error(
        "ask:ask expects { profileSlug: string, question: string, imageRef?: string | null, captureCutoff?: CaptureCutoff | null }",
      );
    }
    const askId = randomBytes(8).toString("hex");
    void runAndBroadcast(askId, request);
    return { askId };
  });

  ipcMain.handle(IPC_CHANNELS.askResolvePending, (_event, payload: unknown) => {
    const candidate = payload as { askId?: unknown; decision?: unknown } | null;
    if (
      typeof candidate?.askId !== "string" ||
      typeof candidate.decision !== "string" ||
      !VALID_DECISIONS.has(candidate.decision)
    ) {
      throw new Error(
        "ask:resolve-pending expects { askId: string, decision: 'wait' | 'proceed' | 'cancel' }",
      );
    }
    // An answer nobody is waiting for (a cancelled ask, a stale window) is
    // simply dropped — the ask itself already moved on.
    decisions.get(candidate.askId)?.(candidate.decision as AskPendingDecision);
  });

  return {
    abortAll: () => {
      for (const controller of controllers.values()) controller.abort();
    },
  };
}
