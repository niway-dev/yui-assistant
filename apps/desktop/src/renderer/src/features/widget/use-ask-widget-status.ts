import { useCallback, useEffect, useRef, useState } from "react";
import type { AskStreamEvent } from "@shared/types";

export type AskWidgetStatus = "idle" | "answering" | "ready" | "error";

/**
 * Folds one more `ask:chunk` event into the widget's coarse view of "is
 * something being answered right now". Every non-terminal event (streaming
 * text, a tool call/result, a pending-speech question) reads as `answering`;
 * `done` reads as `ready`; `error`/`refused` read as `error`; `cancelled`
 * drops back to `idle` — there is nothing left to report once the person
 * themselves ended the run.
 */
function nextStatus(previous: AskWidgetStatus, event: AskStreamEvent): AskWidgetStatus {
  switch (event.type) {
    case "text-delta":
    case "tool-call":
    case "tool-result":
    case "context-incomplete":
      return "answering";
    case "done":
      return "ready";
    case "error":
    case "refused":
      return "error";
    case "cancelled":
      return "idle";
    default:
      return previous;
  }
}

/**
 * The widget window's own read of "what is Ask doing right now", for Yui's
 * status dot (spec "Yui becomes the session's status indicator").
 *
 * No new IPC: `ask.ipc.ts`'s `broadcastChunk` already sends `ask:chunk` to
 * *every* window, panel or not — `use-ask.ts` is simply the panel's own
 * consumer of that same broadcast, filtered down to the one askId it started.
 * This hook reads the identical channel and keeps the coarser question
 * instead: not "what is askId X doing", but "is anything being answered for
 * this session at all" — which is all Yui needs to know.
 *
 * `ready` is sticky by design — it has to survive past the `done` chunk that
 * produced it, until the person actually opens the panel and sees the answer
 * (`clearReady`, called from the widget once `panelVisible` turns true).
 * `error` has no such caller: the spec only asks for "answer ready" to clear
 * on panel-open, so an error is left exactly where the next ask's own first
 * event — `answering`, overwriting it — clears it naturally.
 *
 * Reset to `idle` whenever `sessionId` changes (a new session, or the
 * session ending): a status left over from the previous session is not a
 * real answer about this one.
 *
 * It follows one run at a time (spec D8): the first event of an `askId` it
 * has not seen makes that run the current one, and events from any earlier
 * run — a late `cancelled` included — or after the current run's terminal
 * are ignored, so they cannot flip the status of the run being answered.
 */
export function useAskWidgetStatus(sessionId: string | null): {
  status: AskWidgetStatus;
  clearReady: () => void;
} {
  const [status, setStatus] = useState<AskWidgetStatus>("idle");
  const currentAskId = useRef<string | null>(null);
  const seenAskIds = useRef(new Set<string>());
  const currentEnded = useRef(false);

  useEffect(() => {
    setStatus("idle");
    currentAskId.current = null;
    seenAskIds.current = new Set();
    currentEnded.current = false;
  }, [sessionId]);

  useEffect(
    () =>
      window.api.ask.onChunk(({ askId, event }) => {
        if (askId !== currentAskId.current) {
          // An earlier run's straggler.
          if (seenAskIds.current.has(askId)) return;
          currentAskId.current = askId;
          seenAskIds.current.add(askId);
          currentEnded.current = false;
        }
        if (currentEnded.current) return;
        if (
          event.type === "done" ||
          event.type === "error" ||
          event.type === "refused" ||
          event.type === "cancelled"
        ) {
          currentEnded.current = true;
        }
        setStatus((previous) => nextStatus(previous, event));
      }),
    [],
  );

  const clearReady = useCallback((): void => {
    setStatus((previous) => (previous === "ready" ? "idle" : previous));
  }, []);

  return { status, clearReady };
}
