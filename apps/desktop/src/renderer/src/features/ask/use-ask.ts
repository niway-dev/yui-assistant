import { useCallback, useEffect, useRef, useState } from "react";
import type { AskMode, AskPendingDecision, AskStreamEvent } from "@shared/types";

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
  toolCalls: { toolCallId: string; toolName: string }[];
  /** How many capture segments are still processing — set by `context-incomplete`, `0` otherwise. */
  pendingSegments: number;
}

const IDLE_STATE: AskState = {
  status: "idle",
  text: "",
  message: null,
  toolCalls: [],
  pendingSegments: 0,
};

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
      return { ...previous, status: "refused", message: event.reason };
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
 * literal usage of it — see `docs/progress.md`'s Phase 8 entry for the full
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
  ask: (
    profileSlug: string,
    question: string | null,
    mode?: AskMode,
    imageRef?: string | null,
  ) => void;
  resolvePending: (decision: AskPendingDecision) => void;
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

  useEffect(
    () =>
      window.api.ask.onChunk(({ askId, event }) => {
        if (askId !== activeAskId.current) return;
        setState((previous) => applyAskEvent(previous, event));
      }),
    [],
  );

  const ask = useCallback(
    (
      profileSlug: string,
      question: string | null,
      mode: AskMode = "context",
      imageRef?: string | null,
    ): void => {
      setState({ status: "streaming", text: "", message: null, toolCalls: [], pendingSegments: 0 });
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
      // General chat has no transcript by design, so it neither takes nor
      // waits for a capture cutoff. That makes the selected source boundary
      // visible in latency as well as in the prompt sent to the model.
      const captureCutoff =
        mode === "context" ? window.api.ask.requestCaptureCutoff() : Promise.resolve(null);
      void captureCutoff
        .then((resolvedCutoff) =>
          window.api.ask.ask({
            profileSlug,
            question,
            mode,
            imageRef,
            captureCutoff: resolvedCutoff,
          }),
        )
        .then(({ askId }) => {
          activeAskId.current = askId;
        })
        // Either call can reject before anything streams — a request main
        // refuses, or a handler that throws. Without this the hook would sit
        // on `streaming` for good and the panel would read "Asking…" forever
        // with no way back (found by Phase 11's manual session).
        .catch((error: unknown) => {
          activeAskId.current = null;
          setState({
            status: "error",
            text: "",
            message: error instanceof Error ? error.message : String(error),
            toolCalls: [],
            pendingSegments: 0,
          });
        });
    },
    [],
  );

  const resolvePending = useCallback((decision: AskPendingDecision): void => {
    const askId = activeAskId.current;
    if (!askId) return;
    setState((previous) => ({ ...previous, status: "streaming", message: null }));
    void window.api.ask.resolvePending(askId, decision);
  }, []);

  return { state, ask, resolvePending };
}
