import { randomBytes } from "node:crypto";
import { BrowserWindow, ipcMain } from "electron";
import type { AskOutcome } from "@invisible-assistant/overlay-core/session-context";
import { IPC_CHANNELS, isCaptureCutoff } from "@shared/types";
import { ASK_ACTIONS } from "@shared/types/ask";
import type { AskPendingDecision, AskRequest, AskStreamEvent } from "@shared/types/ask";
import { effectiveAction } from "@shared/source-policy";
import {
  ANALYZE_SCREEN_NEEDS_SCREENSHOT,
  ASK_SAVE_FAILED_MESSAGE,
  NO_PROFILE_MESSAGE_PREFIX,
  runAsk,
  type AskContextPreparation,
  type AskSessionDeps,
} from "../ai/ask-session";
import { log, logError } from "../observability/log";
import type { TranscriptionService } from "../transcription/transcription-service";
import { buildContextPreparation } from "./context-preparation";
import type { TranscriptionIpc } from "./transcription.ipc";

/**
 * The two known pre-provider `error` messages `runAsk` yields (missing
 * profile, `analyze-screen` with no screenshot) — `ask-session.ts`'s own
 * exported constants, matched here rather than carried as a new field on
 * `AskStreamEvent`, since this is the one place that already has to read
 * every terminal event's shape to broadcast it. Anything else typed `error`
 * reaching this switch is a provider-stage failure (a real provider error,
 * the first-chunk/overall timeout, or a stalled stream with no terminal at
 * all) — phase `answer` per the plan.
 */
function isPreProviderAskErrorMessage(message: string): boolean {
  return (
    message.startsWith(NO_PROFILE_MESSAGE_PREFIX) || message === ANALYZE_SCREEN_NEEDS_SCREENSHOT
  );
}

/**
 * Maps one terminal `AskStreamEvent` to the durable outcome it represents, or
 * `null` for every non-terminal event (`text-delta`, `tool-call`,
 * `tool-result`, `context-incomplete`) and for `done` — a real answer is
 * never an outcome (composer cleanup plan, PR 1, decision 3).
 */
function outcomeFor(event: AskStreamEvent): AskOutcome | null {
  switch (event.type) {
    case "refused":
      return {
        kind: "refused",
        phase: "request",
        message: event.reason,
        ...(event.code ? { code: event.code } : {}),
      };
    case "cancelled":
      // Every cancel — whether it happened during the pre-provider cutoff
      // wait or mid-stream — is phase `answer` per the plan; only the three
      // named pre-provider *failures* are phase `request`.
      return { kind: "cancelled", phase: "answer" };
    case "error":
      // The row itself is what failed to write: there is nothing to record
      // it in (spec open question 7).
      if (event.message === ASK_SAVE_FAILED_MESSAGE) return null;
      return {
        kind: "error",
        phase: isPreProviderAskErrorMessage(event.message) ? "request" : "answer",
      };
    default:
      return null;
  }
}

function isTerminal(event: AskStreamEvent): boolean {
  return (
    event.type === "done" ||
    event.type === "error" ||
    event.type === "refused" ||
    event.type === "cancelled"
  );
}

/** What the renderer sees for an unexpected exception in a run; the raw error is logged (spec D9). */
export const ASK_UNEXPECTED_MESSAGE = "Something went wrong while answering. Try again.";

/** How long `abortAll` waits, by default, for in-flight Asks to write their rows (spec open question 6). */
export const ABORT_ALL_WAIT_MS = 1_000;

/**
 * Sends to every live window and never throws (ADR-0033 D6): a destroyed
 * window is skipped, and one window's failing `send` is logged, not allowed
 * to end the run that is broadcasting.
 */
function safeBroadcast(
  channel: string,
  payload: unknown,
  onFailure: (error: unknown) => void,
  windows: readonly BrowserWindow[] = BrowserWindow.getAllWindows(),
): void {
  for (const window of windows) {
    try {
      if (window.isDestroyed() || window.webContents.isDestroyed()) continue;
      window.webContents.send(channel, payload);
    } catch (error) {
      onFailure(error);
    }
  }
}

/**
 * How long consecutive text deltas are coalesced in main before one batch is
 * sent (spec D11): the AI SDK's own UI throttle default. A batch is the
 * concatenation of its deltas, so what is shown is unchanged (spec I3).
 */
export const DELTA_BATCH_MS = 50;

/** Events only the panel renders: every other window needs just a run's first event and its terminal (spec D11). */
function isPanelOnly(event: AskStreamEvent): boolean {
  return event.type === "text-delta" || event.type === "tool-call" || event.type === "tool-result";
}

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
  /**
   * Resolves, once per Ask and at its start, the event log and folder of the
   * session current at that moment, so a late write lands in that session or
   * fails — never in whichever session is current by then (ADR-0033 D5).
   * Absent in tests: `askSessionDeps`' own log and folder are used.
   */
  bindSessionLog?: () => Pick<AskSessionDeps, "eventLog" | "getSessionDir"> & {
    session?: AskSessionDeps["session"];
  };
  /**
   * The rail's Ask button asking to run the `askAboutTheCall` flow
   * (`ask:run-about-the-call`). The composer lives in the panel window and
   * the panel's visibility is the router's, so what to do — show the panel,
   * relay the ask — is the composer's (`src/main/index.ts`), not this
   * subsystem's. Absent in tests that do not exercise it.
   */
  onRunAboutTheCall?: () => void;
}

export interface AskIpc {
  /**
   * Aborts every in-flight ask — session close (spec §7) and quit are the
   * callers — and resolves once each has finished writing its row, or after
   * `waitMs` (default {@link ABORT_ALL_WAIT_MS}), whichever comes first.
   */
  abortAll(options?: { waitMs?: number }): Promise<void>;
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
  const inFlight = new Set<Promise<void>>();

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
  const broadcastingLog = (
    inner: AskSessionDeps["eventLog"],
    onAppended: () => void,
    onSendFailure: (error: unknown) => void,
  ): AskSessionDeps["eventLog"] => ({
    readAll: () => inner.readAll(),
    append: async (event) => {
      await inner.append(event);
      onAppended();
      // A send failure after a successful append must not reach the run's
      // `catch`, which would write a second row (spec F11).
      safeBroadcast(IPC_CHANNELS.threadEventAppended, event, onSendFailure);
    },
  });

  const transcription = options.transcription;
  const prepareContext: AskContextPreparation | undefined = buildContextPreparation(
    transcription,
    decisions,
  );

  const runAndBroadcast = async (askId: string, request: AskRequest): Promise<void> => {
    // Computed once, up front: it never depends on how the run ends, and the
    // outcome write below needs it to decide whether to write at all
    // (never for `explain` — a failed explain is already reported on its
    // parent row) and to record what was actually attempted.
    const action = effectiveAction(request);
    const controller = new AbortController();
    controllers.set(askId, controller);
    // Per-run state (ADR-0033): the first terminal is latched, and the
    // success row and the outcome row are mutually exclusive.
    let terminalSent = false;
    let rowWritten = false;
    let anyEventSent = false;
    let sendFailureLogged = false;
    const onSendFailure = (error: unknown): void => {
      if (sendFailureLogged) return;
      sendFailureLogged = true;
      logError("ask.ipc:broadcast", error, { askId });
    };
    // Sends one event: a run's first event and every non-panel event go to
    // every window; deltas and tool events only to the panel, the one window
    // that renders them (every window, when no panel exists).
    const send = (event: AskStreamEvent): void => {
      const panel = anyEventSent && isPanelOnly(event) ? options.getPanelWindow() : null;
      anyEventSent = true;
      safeBroadcast(
        IPC_CHANNELS.askChunk,
        { askId, event },
        onSendFailure,
        panel ? [panel] : undefined,
      );
    };
    // Consecutive deltas are coalesced and flushed every `DELTA_BATCH_MS`, or
    // at once before any other event, so order is kept and the terminal
    // always follows the last delta (spec D11).
    let pendingText = "";
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const flush = (): void => {
      if (flushTimer !== null) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (pendingText.length === 0) return;
      const text = pendingText;
      pendingText = "";
      send({ type: "text-delta", text });
    };
    const broadcastChunk = (event: AskStreamEvent): void => {
      if (terminalSent) {
        if (isTerminal(event)) log("warn", "ask.extra_terminal", { askId, type: event.type });
        return;
      }
      // The first word goes out at once; later ones are batched.
      if (event.type === "text-delta" && anyEventSent) {
        pendingText += event.text;
        flushTimer ??= setTimeout(flush, DELTA_BATCH_MS);
        return;
      }
      flush();
      if (isTerminal(event)) terminalSent = true;
      send(event);
    };
    const bound = options.bindSessionLog?.() ?? {
      eventLog: options.askSessionDeps.eventLog,
      getSessionDir: options.askSessionDeps.getSessionDir,
      session: options.askSessionDeps.session ?? null,
    };
    const eventLog = broadcastingLog(
      bound.eventLog,
      () => {
        rowWritten = true;
      },
      onSendFailure,
    );
    let outcome: AskOutcome | null = null;
    try {
      const deps: AskSessionDeps = {
        ...options.askSessionDeps,
        eventLog,
        getSessionDir: bound.getSessionDir,
        session: bound.session ?? null,
        prepareContext,
      };
      for await (const event of runAsk(request, deps, askId, controller.signal)) {
        broadcastChunk(event);
        outcome = outcomeFor(event) ?? outcome;
      }
    } catch (error) {
      // A defensive last resort — `runAsk` itself already turns every
      // expected failure (missing profile, refusal, provider error, a failed
      // save) into a yielded event; this only fires for a genuinely
      // unexpected exception (e.g. a filesystem error reading the profile).
      // It reports it on the same channel only when no terminal went out yet,
      // rather than leaving the renderer's pending state hanging forever.
      logError("ask.ipc:runAndBroadcast", error, { askId });
      if (!terminalSent) {
        broadcastChunk({ type: "error", message: ASK_UNEXPECTED_MESSAGE });
        outcome = { kind: "error", phase: anyEventSent ? "answer" : "request" };
      }
    } finally {
      // Nothing is left behind in a batch, whatever ended the run.
      flush();
      controllers.delete(askId);
      decisions.delete(askId);
    }

    // Decision 3 (2026-09-13 composer cleanup plan): every attempt that ends
    // in error/refused/cancelled becomes a durable row, written once here —
    // `runAndBroadcast` is the one place that sees every terminal event for
    // every path (`runAsk`'s early yields, the provider stream, the abort,
    // and the defensive `catch` above). Uses the same broadcast-wrapping
    // `eventLog` the success path already reads through this module's own
    // `deps`, so the panel sees it via `thread:event-appended` exactly like
    // a completed answer.
    if (outcome && action !== "explain" && !rowWritten) {
      try {
        await eventLog.append({
          t: Date.now(),
          kind: "ask",
          askId,
          action,
          question: request.question,
          answer: "",
          outcome,
        });
      } catch (appendError) {
        // A session that ended mid-ask has no log left to append to — the
        // renderer already learned the attempt failed from the broadcast
        // chunk above; only the durable row is lost, and that is logged
        // rather than thrown from a function nothing awaits the result of.
        logError("ask.ipc:runAndBroadcast:outcome", appendError, { askId });
      }
    }
  };

  ipcMain.handle(IPC_CHANNELS.askAsk, (_event, request: unknown) => {
    if (!isValidAskRequest(request)) {
      throw new Error(
        "ask:ask expects { profileSlug, question: string | null, action?: 'ask' | 'assist-me' | 'analyze-screen' | 'explain', imageRef? (required for analyze-screen, forbidden for assist-me/explain), parentAskId? (required for explain), captureCutoff? }",
      );
    }
    const askId = randomBytes(8).toString("hex");
    // Awaited by nothing, so it ends in a backstop `.catch`; tracked so
    // `abortAll` can wait for it to write its row.
    const run = runAndBroadcast(askId, request).catch((error: unknown) => {
      logError("ask.ipc:runAndBroadcast:unhandled", error, { askId });
    });
    inFlight.add(run);
    void run.finally(() => inFlight.delete(run));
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

  ipcMain.handle(IPC_CHANNELS.askRunAboutTheCall, () => options.onRunAboutTheCall?.());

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
    abortAll: async ({ waitMs = ABORT_ALL_WAIT_MS } = {}) => {
      for (const controller of controllers.values()) controller.abort("session-closed");
      if (inFlight.size === 0) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cap = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, waitMs);
      });
      try {
        await Promise.race([Promise.allSettled(inFlight).then(() => undefined), cap]);
      } finally {
        clearTimeout(timer);
      }
    },
    broadcastAskAboutTheCall: () => {
      options.getPanelWindow()?.webContents.send(IPC_CHANNELS.askAboutTheCall);
    },
    broadcastAnalyzeScreen: () => {
      options.getPanelWindow()?.webContents.send(IPC_CHANNELS.askAnalyzeScreen);
    },
  };
}
