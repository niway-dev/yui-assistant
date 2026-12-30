import { useCallback, useEffect, useRef, useState } from "react";
import type { AskPendingDecision, FreeSessionsRefusal } from "@shared/types";
import type { RecapStreamEvent } from "@shared/types/recap";

export type RecapStatus =
  | "idle"
  | "running"
  | "context-incomplete"
  | "done"
  | "failed"
  | "refused"
  | "cancelled";

export interface RecapState {
  status: RecapStatus;
  /** Set by `progress`; `0` otherwise. */
  chunk: number;
  chunks: number;
  /** Set on `context-incomplete`/`failed`; `null` otherwise. */
  message: string | null;
  /** Set on `refused`; `null` otherwise. */
  code: FreeSessionsRefusal | null;
}

const IDLE_STATE: RecapState = {
  status: "idle",
  chunk: 0,
  chunks: 0,
  message: null,
  code: null,
};

function applyRecapEvent(previous: RecapState, event: RecapStreamEvent): RecapState {
  switch (event.type) {
    case "progress":
      return { ...previous, status: "running", chunk: event.chunk, chunks: event.chunks };
    case "context-incomplete":
      return { ...previous, status: "context-incomplete", message: event.reason };
    case "done":
      return { ...previous, status: "done", message: null };
    case "failed":
      return { ...previous, status: "failed", message: event.message };
    case "refused":
      return { ...previous, status: "refused", message: null, code: event.code };
    case "cancelled":
      // Distinct from `idle`, on purpose (this block's own fix): collapsing
      // straight back to `idle` left a person who cancelled a recap with no
      // feedback at all, indistinguishable from a button that did nothing —
      // `ask-panel.tsx` renders this status as a short notice, the same
      // treatment `use-ask.ts`'s own `cancelled` gets.
      return { ...previous, status: "cancelled", message: null };
    default:
      return previous;
  }
}

/**
 * The manual Recap job's renderer-side transport (spec 2026-09-11 §7),
 * mirroring `use-ask.ts`'s own shape: a cutoff is requested from main (the
 * composer window owns no capture rigs of its own) before `recap.generate()`
 * is invoked, and the run then streams over `recap.onEvent`, filtered to
 * the id this hook's own call started.
 */
export function useRecap(): {
  state: RecapState;
  generate: () => void;
  resolvePending: (decision: AskPendingDecision) => void;
} {
  const [state, setState] = useState<RecapState>(IDLE_STATE);
  // Mirrors `use-ask.ts`'s own `activeAskId`: which in-flight `recapId` this
  // hook's own broadcasts should apply to.
  const activeRecapId = useRef<string | null>(null);

  useEffect(
    () =>
      window.api.recap.onEvent(({ recapId, event }) => {
        if (recapId !== activeRecapId.current) return;
        setState((previous) => applyRecapEvent(previous, event));
      }),
    [],
  );

  const generate = useCallback((): void => {
    setState({ status: "running", chunk: 0, chunks: 0, message: null, code: null });
    void window.api.ask
      .requestCaptureCutoff()
      .then((captureCutoff) => window.api.recap.generate({ captureCutoff }))
      .then(({ recapId }) => {
        activeRecapId.current = recapId;
        // A recap already running (single flight, `recap.ipc.ts`) is not a
        // failure of this call — it is the same run this hook now follows.
        // Crucially, this call's own local `setState({ status: "running" })`
        // above must NOT be trusted here: the owning run may be sitting in
        // `context-incomplete`, showing the person a pending prompt, and
        // overwriting that with a bare "running" would silently destroy the
        // prompt they are being asked to answer (item 1, 2026-09-11 fix
        // wave). The state that matters belongs to whichever run owns the
        // slot; this hook's own broadcast subscription (`onEvent`, above)
        // will bring it current the moment the owning run's next event
        // arrives, so nothing further is done here.
      })
      .catch((error: unknown) => {
        activeRecapId.current = null;
        setState({
          status: "failed",
          chunk: 0,
          chunks: 0,
          message: error instanceof Error ? error.message : String(error),
          code: null,
        });
      });
  }, []);

  const resolvePending = useCallback((decision: AskPendingDecision): void => {
    const recapId = activeRecapId.current;
    if (!recapId) return;
    setState((previous) => ({
      ...previous,
      status: "running",
      message: null,
      code: null,
    }));
    void window.api.recap.resolvePending(recapId, decision);
  }, []);

  return { state, generate, resolvePending };
}
