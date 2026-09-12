import { randomBytes } from "node:crypto";
import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS, isCaptureCutoff } from "@shared/types";
import { ASK_ACTIONS } from "@shared/types/ask";
import type { AskPendingDecision, AskRequest, AskStreamEvent } from "@shared/types/ask";
import {
  runAsk,
  ASK_PREPARATION_LIMIT_MS,
  type AskContextPreparation,
  type AskSessionDeps,
} from "../ai/ask-session";
import { logError } from "../observability/log";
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
  /**
   * The panel window `broadcastAskAboutTheCall` relays to. Resolved fresh on
   * every call, never captured, since the window can be destroyed and
   * recreated across the app's lifetime.
   *
   * Required, unlike the optional dependencies above it: there is exactly one
   * production caller and the panel always exists by the time it runs, so an
   * omitted getter could only ever be a forgotten wire — and a forgotten wire
   * here is a keyboard shortcut that silently does nothing. `ask-cutoff.ipc.ts`'s
   * `captureOwner` is the same shape, for the same two reasons, and is also
   * required.
   */
  getPanelWindow: () => BrowserWindow | null;
}

export interface AskIpc {
  /** Aborts every in-flight ask — session close (spec §7) is the only caller. */
  abortAll(): void;
  /**
   * main -> the panel: the `askAboutTheCall` shortcut fired. The panel is the
   * one window that already knows how to run an ask — its state machine, its
   * streaming updates, its pending-speech decision — so main only tells it
   * to run one with no typed question; it never runs an ask itself.
   */
  broadcastAskAboutTheCall(): void;
  broadcastAnalyzeScreen(): void;
}

const VALID_DECISIONS = new Set<string>(["wait", "proceed", "cancel"]);

function isValidAskRequest(value: unknown): value is AskRequest {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate["profileSlug"] !== "string" || candidate["profileSlug"].length === 0)
    return false;
  // `null` is a real question here — "none typed at all", the shape the
  // `askAboutTheCall` shortcut sends (`ask-session.ts` substitutes the
  // instruction for it). A string is still required to be non-blank: an
  // empty/whitespace-only question is a typed, blank question, never a
  // stand-in for none at all (`AskRequest.question`'s own docstring).
  if (candidate["question"] !== null) {
    if (typeof candidate["question"] !== "string" || candidate["question"].trim().length === 0)
      return false;
  }
  if (
    candidate["mode"] !== undefined &&
    candidate["mode"] !== "context" &&
    candidate["mode"] !== "general"
  )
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
  const action = candidate["action"];
  if (action !== undefined && !(ASK_ACTIONS as readonly string[]).includes(action as string))
    return false;
  const hasImage = typeof candidate["imageRef"] === "string";
  if ((action === "assist-me" || action === "explain") && hasImage) return false;
  if (action === "analyze-screen" && !hasImage) return false;
  if (action === "explain" && typeof candidate["parentAskId"] !== "string") return false;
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

  /**
   * The live thread's own broadcast, for the one event `runAsk` persists.
   *
   * `useThreadEvents()` seeds from `thread:get-events` once and then only
   * grows on `thread:event-appended` — so an event appended to the durable
   * log with no broadcast is invisible until something re-seeds the thread.
   * Every other producer already broadcasts: a manual screenshot and the
   * transcription engine both append through `ThreadIpc.appendAndBroadcast`.
   * A completed ask went through the raw `SessionManager.eventLog.append`
   * instead, so the answer landed in `events.jsonl` and never appeared in
   * the panel — found by the first live Gemini session. Wrapping the log
   * here, rather than handing this module an `appendAndBroadcast`, keeps
   * `runAsk`'s own persistence contract untouched: it still appends once,
   * only on a real `done`, through the log it was given.
   */
  const eventLog: AskSessionDeps["eventLog"] = {
    readAll: () => options.askSessionDeps.eventLog.readAll(),
    append: async (event) => {
      await options.askSessionDeps.eventLog.append(event);
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send(IPC_CHANNELS.threadEventAppended, event);
      }
    },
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
      const deps = { ...options.askSessionDeps, eventLog, prepareContext };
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
      logError("ask.ipc:runAndBroadcast", error, { askId });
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
        "ask:ask expects { profileSlug, question: string | null, action?: 'ask' | 'assist-me' | 'analyze-screen' | 'explain', imageRef? (required for analyze-screen, forbidden for assist-me/explain), parentAskId? (required for explain), captureCutoff? }",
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

  ipcMain.handle(IPC_CHANNELS.askCancel, (_event, payload: unknown) => {
    const candidate = payload as { askId?: unknown } | null;
    if (typeof candidate?.askId !== "string") {
      throw new Error("ask:cancel expects { askId: string }");
    }
    // A run that already finished (or never existed) has no entry left in
    // `controllers` — that is ordinary, not exceptional, so this is a no-op
    // rather than a thrown error. `"user"` travels as the abort reason so
    // `runAsk`'s `ask.cancelled` log can tell this apart from a session
    // close — the only two causes the spec's log contract names.
    controllers.get(candidate.askId)?.abort("user");
  });

  return {
    abortAll: () => {
      for (const controller of controllers.values()) controller.abort("session-closed");
    },
    broadcastAskAboutTheCall: () => {
      options.getPanelWindow()?.webContents.send(IPC_CHANNELS.askAboutTheCall);
    },
    broadcastAnalyzeScreen: () => {
      options.getPanelWindow()?.webContents.send(IPC_CHANNELS.askAnalyzeScreen);
    },
  };
}
