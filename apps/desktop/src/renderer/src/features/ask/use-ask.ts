import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { effectiveAction, resolveSourcePolicy } from "@shared/source-policy";
import type {
  AskPendingDecision,
  AskRequest,
  AskStreamEvent,
  FreeSessionsRefusal,
} from "@shared/types";

export type AskStatus =
  | "idle"
  | "streaming"
  | "context-incomplete"
  | "done"
  | "error"
  | "refused"
  | "cancelled";

export interface AskState {
  status: AskStatus;
  /** Accumulated display text — grows live during `streaming`, holds the final answer at `done`. */
  text: string;
  /** Set on `error`/`refused`/`context-incomplete`; `null` otherwise. */
  message: string | null;
  /** Set on a `refused` event that carried a free-sessions code; `null` otherwise. */
  code: FreeSessionsRefusal | null;
  toolCalls: { toolCallId: string; toolName: string }[];
  /** How many capture segments are still processing — set by `context-incomplete`, `0` otherwise. */
  pendingSegments: number;
  /**
   * The `askId` `ask:ask` resolved with, or `null` before that round trip
   * settles (including after it rejects outright — no run ever started).
   * Stays set through every terminal status (`done`/`error`/`refused`/
   * `cancelled`), on purpose: `panel.tsx` matches the composer's pending row
   * against the durable event main eventually writes by this id when both
   * carry one, and a cancel in particular can leave accumulated streamed
   * text on `text` that would otherwise never match an outcome row's empty
   * `answer` through the older question/answer fallback.
   */
  askId: string | null;
}

const IDLE_STATE: AskState = {
  status: "idle",
  text: "",
  message: null,
  code: null,
  toolCalls: [],
  pendingSegments: 0,
  askId: null,
};

function isTerminal(event: AskStreamEvent): boolean {
  return (
    event.type === "done" ||
    event.type === "error" ||
    event.type === "refused" ||
    event.type === "cancelled"
  );
}

function applyAskEvent(previous: AskState, event: AskStreamEvent): AskState {
  switch (event.type) {
    case "text-delta":
      return { ...previous, text: previous.text + event.text };
    case "tool-call":
      return {
        ...previous,
        toolCalls: [
          ...previous.toolCalls,
          { toolCallId: event.toolCallId, toolName: event.toolName },
        ],
      };
    case "tool-result":
      return previous;
    case "done":
      return { ...previous, status: "done", text: event.text };
    case "error":
      return { ...previous, status: "error", message: event.message };
    case "refused":
      return {
        ...previous,
        status: "refused",
        message: event.reason,
        code: event.code ?? null,
      };
    case "context-incomplete":
      return {
        ...previous,
        status: "context-incomplete",
        pendingSegments: event.pendingSegments,
        message: event.reason,
      };
    case "cancelled":
      return { ...previous, status: "cancelled" };
    default:
      return previous;
  }
}

/**
 * The Ask feature's live/streaming half (D15: "a single entry point for
 * asking"). This is `@tanstack/ai-react`'s `useChat()` **equivalent**, not a
 * literal usage of it — see the Phase 8 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-8--reasoning-end-to-end) for the full
 * reasoning: this product's IPC wire carries the pure `ProviderPort`'s own
 * small event union (`ProviderStreamEvent` plus a `refused` case), not the
 * AG-UI protocol `useChat()` expects from its transport, so a hand-written
 * hook with the same *ergonomics* (streaming text, tool-call visibility,
 * terminal done/error/refused state) is the honest fit here, over forcing
 * this product's much simpler v1 needs (no durable runs, no interrupts, no
 * MCP — all explicitly out of scope) through AG-UI's much larger protocol.
 *
 * The **durable** half is unrelated to this hook entirely: on a real `done`,
 * the main process appends a completed `ask` event to the session log and
 * broadcasts it exactly like a manual screenshot does — `useThreadEvents()`
 * picks that up on its own, so the completed answer appears in the thread
 * without this hook doing anything about persistence at all.
 */
export function useAsk(): {
  state: AskState;
  /**
   * `question: null` is the `askAboutTheCall` shortcut deliberately asking
   * about the call with nothing typed — main substitutes its own instruction
   * (`ask-session.ts`), so this hook sends it through exactly like any other
   * question. An empty *string* is a different thing entirely — a person
   * pressing Ask with nothing typed, a mistake this hook has no opinion on;
   * that refusal is the composer's own (`AskPanel`'s `submit`), not this
   * hook's, and stays there.
   */
  ask: (request: Omit<AskRequest, "captureCutoff">) => void;
  resolvePending: (decision: AskPendingDecision) => void;
  /**
   * Ends the active ask on purpose — the composer's Cancel button, not
   * {@link resolvePending}'s "cancel" decision (that one answers a
   * pending-speech question; this one aborts the run itself). A no-op with
   * no active ask.
   */
  cancel: () => void;
} {
  const [state, setState] = useState<AskState>(IDLE_STATE);
  // Which in-flight `askId` this hook's own broadcasts should apply to — an
  // event tagged with any other id (e.g. a stale run from before a fast
  // re-ask) is ignored. Set synchronously from `ask:ask`'s own resolved
  // value, before any `ask:chunk` broadcast for that id can arrive in
  // practice (the main process only starts broadcasting after its handler
  // has already returned the id) — the same "accepted, vanishingly small
  // race, not overlooked" class `use-thread-events.ts` already documents for
  // its own seed/broadcast ordering.
  const activeAskId = useRef<string | null>(null);
  // A local token per `ask()` call (spec D8). A run whose `ask:ask` round
  // trip resolves after a newer `ask()` started is superseded: it is
  // cancelled in main and never becomes the active run, so it cannot stream
  // into the newer Ask's state.
  const runSeq = useRef(0);
  // The run `cancel()` was clicked for before its `ask()` IPC round trip
  // (plus, when one applies, the capture-cutoff wait it precedes) recorded an
  // `askId` — the window a fast click can land in, since the Cancel button
  // appears the instant `ask()` sets `streaming`. Honoured the moment that
  // run's id arrives. Keyed by run, so a quick re-ask cannot clear it for the
  // old run.
  const cancelRequestedFor = useRef<number | null>(null);
  // Every `askId` whose terminal this hook already applied: anything later
  // for it is dropped (spec I2). Main sends one terminal per Ask; this is the
  // second line, not the fix.
  const terminalSeen = useRef(new Set<string>());

  const t = useTranslations();
  // Read inside the `session:changed` subscriber below rather than closed
  // over at subscribe time — the subscription is set up once (`[]`
  // dependencies) but must always see the *current* status, not whichever
  // one was live the moment it was installed.
  const statusRef = useRef(state.status);
  statusRef.current = state.status;

  useEffect(
    () =>
      window.api.ask.onChunk(({ askId, event }) => {
        if (askId !== activeAskId.current) return;
        if (terminalSeen.current.has(askId)) return;
        if (isTerminal(event)) terminalSeen.current.add(askId);
        setState((previous) => applyAskEvent(previous, event));
      }),
    [],
  );

  // Spec §5.5: an active session disappearing mid-stream (main died, or the
  // session closed from elsewhere) must not leave the composer stuck on
  // `streaming` forever with no way out but a Cancel button that fires an
  // IPC into a process that no longer has this ask running.
  useEffect(
    () =>
      window.api.session.onChanged((session) => {
        if (session !== null || statusRef.current !== "streaming") return;
        activeAskId.current = null;
        // A run whose id has not arrived yet is over too.
        runSeq.current += 1;
        setState((previous) => ({
          status: "error",
          text: "",
          message: t("ask.sessionEnded"),
          code: null,
          toolCalls: [],
          pendingSegments: 0,
          askId: previous.askId,
        }));
      }),
    [t],
  );

  const ask = useCallback(
    (request: Omit<AskRequest, "captureCutoff">): void => {
      runSeq.current += 1;
      const seq = runSeq.current;
      // Events of an earlier run stop applying now, not when this run's id
      // arrives; a run still waiting for its id is cancelled by its own
      // `.then` below.
      activeAskId.current = null;
      setState({
        status: "streaming",
        text: "",
        message: null,
        code: null,
        toolCalls: [],
        pendingSegments: 0,
        askId: null,
      });
      // Ask refers to conversation captured up to its activation (spec §7):
      // the cutoff is frozen right now, never from a later moment — and it is
      // frozen by the capture owner, which is a different window from this
      // one. This hook renders in the panel window, which holds no capture
      // rigs at all, so it asks main to broker the freeze from the window that
      // does (`main/ipc/ask-cutoff.ipc.ts`) and passes back exactly what it
      // gets. `null` means there was honestly nothing to freeze — no session,
      // no capture owner, a capture owner that is not capturing, or no answer
      // in time — and main then waits on nothing, the same as before this
      // composer had a window of its own.
      // Which action/mode combination waits for a cutoff at all is decided
      // by the pure source policy, not by this hook — the same policy main
      // itself enforces, so what the composer waits on always matches what
      // main is actually going to read.
      const policy = resolveSourcePolicy(effectiveAction(request), request.mode ?? "context");
      const captureCutoff = policy.waitForCutoff
        ? window.api.ask.requestCaptureCutoff()
        : Promise.resolve(null);
      void captureCutoff
        .then((resolvedCutoff) => window.api.ask.ask({ ...request, captureCutoff: resolvedCutoff }))
        .then(({ askId }) => {
          // Superseded by a newer `ask()` (or by the session ending) while this
          // round trip was in flight: stop it in main, touch nothing here.
          if (seq !== runSeq.current) {
            void window.api.ask.cancel(askId);
            return;
          }
          // A cancel arrived before this askId existed — honour it now rather
          // than having silently dropped it (found in review: the Cancel
          // button appears the instant `ask()` sets `streaming`, well before
          // this round trip, including any capture-cutoff wait, resolves).
          if (cancelRequestedFor.current === seq) {
            cancelRequestedFor.current = null;
            setState((previous) => ({ ...previous, askId }));
            void window.api.ask.cancel(askId);
            return;
          }
          activeAskId.current = askId;
          setState((previous) => ({ ...previous, askId }));
        })
        // Either call can reject before anything streams — a request main
        // refuses, or a handler that throws. Without this the hook would sit
        // on `streaming` for good and the panel would read "Asking…" forever
        // with no way back (found by Phase 11's manual session). No askId was
        // ever obtained, so there is nothing for `runAndBroadcast` to have
        // written an outcome row against either.
        // The raw rejection is main's or the IPC layer's own text; only a
        // product sentence reaches the person (spec D9, I6).
        .catch(() => {
          if (seq !== runSeq.current) return;
          activeAskId.current = null;
          setState({
            status: "error",
            text: "",
            message: t("ask.requestFailed"),
            code: null,
            toolCalls: [],
            pendingSegments: 0,
            askId: null,
          });
        });
    },
    [t],
  );

  const resolvePending = useCallback((decision: AskPendingDecision): void => {
    const askId = activeAskId.current;
    if (!askId) return;
    setState((previous) => ({ ...previous, status: "streaming", message: null }));
    void window.api.ask.resolvePending(askId, decision);
  }, []);

  const cancel = useCallback((): void => {
    const askId = activeAskId.current;
    if (!askId) {
      // The `ask:ask` round trip (plus any capture-cutoff wait) has not
      // resolved yet, so there is no id to cancel — but the composer is
      // already showing `streaming` and its Cancel button, so the click is a
      // real intent, not a stray one. Record it: `ask()`'s own `.then()`
      // honours it the moment an askId exists, rather than the click being
      // silently swallowed.
      cancelRequestedFor.current = runSeq.current;
      setState((previous) => ({ ...previous, status: "cancelled" }));
      return;
    }
    // Return the composer to a usable state right away rather than waiting
    // for main's own `cancelled` broadcast to complete the round trip — the
    // person asked to stop, not to wait for confirmation that stopping
    // worked. A `cancelled` broadcast that still arrives for this askId (the
    // ordinary case) is filtered out below since it is no longer active.
    activeAskId.current = null;
    setState((previous) => ({ ...previous, status: "cancelled" }));
    void window.api.ask.cancel(askId);
  }, []);

  return { state, ask, resolvePending, cancel };
}
