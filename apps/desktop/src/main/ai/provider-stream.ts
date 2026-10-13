/**
 * The one streaming block `runAsk` and `runExplain` both used to carry a copy
 * of: run a provider request under `withDeadlines`, forward every event, and
 * guarantee exactly one terminal `AskStreamEvent` leaves the generator on
 * every path (spec — see `ask-session.ts`'s own comment on this guarantee).
 *
 * This module owns only the five behaviours common to both callers:
 *
 * 1. a run-scoped `AbortController`, aborted immediately if the caller's
 *    signal is already aborted, otherwise bridged to it with `{ once: true }`;
 * 2. `withDeadlines(...)` around `port.sendToProvider(...)`, timing out onto
 *    that same run controller;
 * 3. forwarding every event onward, with an optional first-chunk hook;
 * 4. tracking whether a `done` or `error` event was seen;
 * 5. after the loop, yielding exactly one of `cancelled`, a timeout error, or
 *    a no-terminal error when the provider itself never sent one.
 *
 * Everything else — what a caller does with `done`'s text and usage, whether
 * it tracks tool calls, and what it logs — stays at the call site, because
 * the two callers use different event vocabularies (`ask.*` vs `explain.*`).
 */

import type {
  ProviderPort,
  ProviderRequest,
} from "@invisible-assistant/overlay-core/provider-port";
import type { AskStreamEvent } from "@shared/types/ask";
import type { ReasoningMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import {
  ASK_FIRST_CHUNK_TIMEOUT_MS,
  LOCAL_FIRST_CHUNK_TIMEOUT_MS,
  ASK_NO_TERMINAL_MESSAGE,
  ASK_OVERALL_TIMEOUT_MS,
  ASK_TIMEOUT_MESSAGE,
  withDeadlines,
  type DeadlineKind,
} from "./ask-deadlines";

export interface ProviderStreamOptions {
  port: Pick<ProviderPort, "sendToProvider">;
  providerRequest: ProviderRequest;
  /** Aborted when the caller cancels (session close, Cancel button, ...). */
  signal: AbortSignal;
  reasoningMode?: ReasoningMode;
  /** Defaults to the exported `ASK_*_TIMEOUT_MS` constants. */
  deadlines?: { firstChunkMs: number; overallMs: number };
  /** Called once, before the first event is yielded. */
  onFirstChunk?: () => void;
  /** Called when a timeout fires, before the corresponding terminal event is yielded. */
  onTimeout?: (kind: DeadlineKind) => void;
  /**
   * Called exactly when the provider's own stream ended without a terminal
   * `done`/`error` — right before this generator yields the fallback event
   * in its place — so the caller can log with the right vocabulary
   * (`ask.cancelled` vs `explain.cancelled`, etc.) and the right cause.
   */
  onNoProviderTerminal?: (reason: "cancelled" | "timeout" | "no-terminal") => void;
}

/**
 * Runs one provider request end to end, yielding `AskStreamEvent`s as they
 * occur, and guaranteeing exactly one terminal event (`done`, `error`, or the
 * `cancelled`/timeout/no-terminal fallback) leaves this generator on every
 * path that runs to completion. Cleans up on every exit path — a normal
 * finish, a consumer that breaks or throws out of its own `for await` loop
 * early (which the language closes onto this generator as an implicit
 * `return`, propagated in turn onto `withDeadlines`'s own `for await`, whose
 * `finally` clears both deadline timers and returns the provider's source
 * iterator — see `ask-deadlines.ts`), or this generator's own early return
 * when `signal` is already aborted before anything starts. The `finally`
 * below is what removes the caller-signal abort listener on all of those
 * paths too: without it, a consumer that stops pulling early (without ever
 * aborting `signal`) would leave that listener attached to `signal` for as
 * long as `signal` itself lives, since `{ once: true }` alone only removes a
 * listener once it actually fires.
 */
export async function* runProviderStream(
  options: ProviderStreamOptions,
): AsyncGenerator<AskStreamEvent, void, unknown> {
  const { port, providerRequest, signal, onFirstChunk, onTimeout, onNoProviderTerminal } = options;

  let sawTerminal = false;
  let timedOutKind: DeadlineKind | null = null;

  // A controller of this run's own, chained to the incoming `signal` rather
  // than reusing the caller's controller directly — this is what lets a
  // deadline abort the provider's HTTP request without the caller's own
  // controller ever knowing a timeout, rather than a hang, is what ended the
  // run. Two controllers by design, not duplication.
  const runController = new AbortController();
  const onCallerAbort = () => runController.abort();
  if (signal.aborted) runController.abort();
  else signal.addEventListener("abort", onCallerAbort, { once: true });

  try {
    const deadlines = options.deadlines ?? {
      firstChunkMs:
        options.reasoningMode === "local-llama"
          ? LOCAL_FIRST_CHUNK_TIMEOUT_MS
          : ASK_FIRST_CHUNK_TIMEOUT_MS,
      overallMs: ASK_OVERALL_TIMEOUT_MS,
    };

    const stream = withDeadlines(port.sendToProvider(providerRequest, runController.signal), {
      firstChunkMs: deadlines.firstChunkMs,
      overallMs: deadlines.overallMs,
      onTimeout: (kind) => {
        timedOutKind = kind;
        onTimeout?.(kind);
        runController.abort();
      },
      signal: runController.signal,
    });

    let sawFirstChunk = false;
    for await (const event of stream) {
      if (!sawFirstChunk) {
        sawFirstChunk = true;
        onFirstChunk?.();
      }
      yield event;
      if (event.type === "done" || event.type === "error") sawTerminal = true;
    }

    // Exactly one terminal event leaves this generator on every path: the
    // loop above only stops without a terminal `done`/`error` when the
    // caller's signal was aborted (session close), a deadline fired (the
    // provider never started or never finished), or the provider's stream
    // simply ended without ever yielding one of its own.
    if (!sawTerminal) {
      if (signal.aborted) {
        onNoProviderTerminal?.("cancelled");
        yield { type: "cancelled" };
      } else if (timedOutKind !== null) {
        onNoProviderTerminal?.("timeout");
        yield { type: "error", message: ASK_TIMEOUT_MESSAGE };
      } else {
        onNoProviderTerminal?.("no-terminal");
        yield { type: "error", message: ASK_NO_TERMINAL_MESSAGE };
      }
    }
  } finally {
    // Runs on every exit path, including a consumer breaking or throwing out
    // of its own loop early — see the doc comment above.
    signal.removeEventListener("abort", onCallerAbort);
    // A run that ended for any reason — including a consumer that stopped
    // pulling without aborting `signal` — stops the provider's request too,
    // rather than leaving it to stream into nothing (spec D1). A no-op after a
    // normal finish.
    runController.abort();
  }
}
