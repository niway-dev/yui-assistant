import { useCallback, useEffect, useRef, useState } from "react";
import type { AskStreamEvent } from "@shared/types";

export type AskStatus = "idle" | "streaming" | "done" | "error" | "refused";

export interface AskState {
  status: AskStatus;
  /** Accumulated display text — grows live during `streaming`, holds the final answer at `done`. */
  text: string;
  /** Set on `error`/`refused`; `null` otherwise. */
  message: string | null;
  toolCalls: { toolCallId: string; toolName: string }[];
}

const IDLE_STATE: AskState = { status: "idle", text: "", message: null, toolCalls: [] };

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
  ask: (profileSlug: string, question: string, imageRef?: string | null) => void;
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
    (profileSlug: string, question: string, imageRef?: string | null): void => {
      setState({ status: "streaming", text: "", message: null, toolCalls: [] });
      void window.api.ask.ask({ profileSlug, question, imageRef }).then(({ askId }) => {
        activeAskId.current = askId;
      });
    },
    [],
  );

  return { state, ask };
}
