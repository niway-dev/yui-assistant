/**
 * Two deadlines wrapped around a provider stream so an Ask cannot hang
 * forever: a first-chunk timeout (the provider never starts responding) and
 * an overall timeout (the provider starts but never finishes). Neither timer
 * runs on real wall-clock time in tests — `setTimer`/`clearTimer`/`now` are
 * injectable exactly so `ask-deadlines.test.ts` and `ask-session.test.ts` can
 * use milliseconds instead of sleeping for real seconds.
 */

export const ASK_FIRST_CHUNK_TIMEOUT_MS = 20_000;
/** Includes bounded cold model loading and prompt evaluation on the local CPU/GPU. */
export const LOCAL_FIRST_CHUNK_TIMEOUT_MS = 90_000;
export const ASK_OVERALL_TIMEOUT_MS = 120_000;
/**
 * An explanation thinks at `medium` on purpose (ADR-0026's 2026-10-01
 * amendment), and a thinking model sends nothing until it has finished
 * thinking. 20 s cut a real one off on 2026-10-01; it is asked for after the
 * answer, so it can afford to wait.
 */
export const EXPLAIN_FIRST_CHUNK_TIMEOUT_MS = 60_000;

export type DeadlineKind = "first-chunk" | "overall";

/**
 * `AskStreamEvent.error.message` is already a provider-supplied English
 * string elsewhere in this app, and the renderer renders it verbatim through
 * `ask.error` — so these two messages live here as plain English constants
 * rather than as i18n keys; main never localizes them.
 */
export const ASK_TIMEOUT_MESSAGE =
  "The model did not respond in time. Nothing was saved — try again, or switch models in Settings.";
export const ASK_NO_TERMINAL_MESSAGE =
  "The model closed the connection without finishing an answer. Nothing was saved — try again.";

export interface DeadlineOptions {
  firstChunkMs: number;
  overallMs: number;
  onTimeout: (kind: DeadlineKind) => void;
  signal: AbortSignal;
  now?: () => number;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
}

/**
 * Wraps a provider stream so it ends if the first event is late or the whole
 * run runs long. Yields everything the source yields, then returns.
 *
 * Arms a first-chunk timer; the first yielded item disarms it and arms the
 * overall timer ONCE, for whatever budget remains out of `overallMs`
 * measured from the start of this call (via the injected `now`) — not
 * re-armed on every later chunk. A stream that emits sparse, tiny chunks
 * forever is exactly the case a wall-clock budget exists to catch, and a
 * per-chunk timer would never catch it. On either timer's expiry it calls
 * `onTimeout(kind)` and stops iterating — it does not itself abort anything;
 * the caller's `onTimeout` decides what "stop" means (here, `runAsk` aborts
 * its own controller, which is what actually cancels the HTTP request).
 * An abort of `signal` is raced too, so it ends iteration at once even while
 * the source's `next()` is still pending.
 */
export function withDeadlines<T>(
  source: AsyncIterable<T>,
  options: DeadlineOptions,
): AsyncIterable<T> {
  return (async function* () {
    const setTimer = options.setTimer ?? setTimeout;
    const clearTimer = options.clearTimer ?? clearTimeout;
    const now = options.now ?? Date.now;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let timedOutKind: DeadlineKind | null = null;
    let resolveTimeout: (() => void) | null = null;

    // Returns the promise to race against the source's `next()` for this
    // phase — reused across loop iterations by the caller until it fires or
    // a new phase (first-chunk -> overall) replaces it with a fresh one. A
    // stalled source's `next()` promise never settles on its own, so this,
    // not a flag, is what actually stops iteration.
    const arm = (ms: number, kind: DeadlineKind): Promise<"timed-out"> => {
      const timeoutPromise = new Promise<"timed-out">((resolve) => {
        resolveTimeout = () => resolve("timed-out");
      });
      timer = setTimer(() => {
        timedOutKind = kind;
        options.onTimeout(kind);
        resolveTimeout?.();
      }, ms);
      return timeoutPromise;
    };
    const disarm = () => {
      if (timer !== null) {
        clearTimer(timer);
        timer = null;
      }
    };

    if (options.signal.aborted) return;

    const startedAt = now();
    let iterator: AsyncIterator<T> | undefined;

    // The third racer: a source that does not honour abort would otherwise
    // hold a Cancel until its next chunk or a deadline (spec D1, I4).
    let resolveAborted: (value: { kind: "aborted" }) => void = () => {};
    const aborted = new Promise<{ kind: "aborted" }>((resolve) => {
      resolveAborted = resolve;
    });
    const onAbort = () => resolveAborted({ kind: "aborted" });
    options.signal.addEventListener("abort", onAbort, { once: true });

    try {
      iterator = source[Symbol.asyncIterator]();
      let first = true;
      let timeoutPromise = arm(options.firstChunkMs, "first-chunk");

      for (;;) {
        if (options.signal.aborted) return;

        const pending = iterator.next();
        // Left to settle on its own when another racer wins; its rejection
        // belongs to an abandoned request.
        pending.catch(() => {});
        const outcome = await Promise.race([
          pending.then((next) => ({ kind: "next" as const, next })),
          timeoutPromise.then((result) => ({ kind: "timeout" as const, result })),
          aborted,
        ]);

        if (options.signal.aborted || timedOutKind !== null) return;
        if (outcome.kind !== "next") return;
        if (outcome.next.done) return;

        if (first) {
          first = false;
          disarm();
          const elapsedSinceStart = now() - startedAt;
          timeoutPromise = arm(Math.max(0, options.overallMs - elapsedSinceStart), "overall");
        }

        yield outcome.next.value;
      }
    } finally {
      disarm();
      options.signal.removeEventListener("abort", onAbort);
      // Closes the source's own resources (e.g. an HTTP response body) on
      // every exit path, not just the ones today's callers happen to cover
      // by cancelling the underlying request themselves — a future source
      // that cleans up in its own `finally` should still get the chance to.
      void iterator?.return?.();
    }
  })();
}
