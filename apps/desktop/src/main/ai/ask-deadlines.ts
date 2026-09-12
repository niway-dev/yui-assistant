/**
 * Two deadlines wrapped around a provider stream so an Ask cannot hang
 * forever: a first-chunk timeout (the provider never starts responding) and
 * an overall timeout (the provider starts but never finishes). Neither timer
 * runs on real wall-clock time in tests — `setTimer`/`clearTimer`/`now` are
 * injectable exactly so `ask-deadlines.test.ts` and `ask-session.test.ts` can
 * use milliseconds instead of sleeping for real seconds.
 */

export const ASK_FIRST_CHUNK_TIMEOUT_MS = 20_000;
export const ASK_OVERALL_TIMEOUT_MS = 120_000;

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
 * overall timer. On either expiry it calls `onTimeout(kind)` and stops
 * iterating — it does not itself abort anything; the caller's `onTimeout`
 * decides what "stop" means (here, `runAsk` aborts its own controller, which
 * is what actually cancels the HTTP request).
 */
export function withDeadlines<T>(
  source: AsyncIterable<T>,
  options: DeadlineOptions,
): AsyncIterable<T> {
  return (async function* () {
    const setTimer = options.setTimer ?? setTimeout;
    const clearTimer = options.clearTimer ?? clearTimeout;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let timedOutKind: DeadlineKind | null = null;
    let resolveTimeout: (() => void) | null = null;

    // A pending timeout is raced against the source's next value, not just
    // flagged, because a stalled source's `next()` promise never settles on
    // its own — a flag nothing reads until that promise resolves would never
    // actually stop iteration.
    const armedTimeoutPromise = (): Promise<"timed-out"> =>
      new Promise((resolve) => {
        resolveTimeout = () => resolve("timed-out");
      });

    const arm = (ms: number, kind: DeadlineKind) => {
      timer = setTimer(() => {
        timedOutKind = kind;
        options.onTimeout(kind);
        resolveTimeout?.();
      }, ms);
    };
    const disarm = () => {
      if (timer !== null) {
        clearTimer(timer);
        timer = null;
      }
    };

    if (options.signal.aborted) return;

    try {
      const iterator = source[Symbol.asyncIterator]();
      let first = true;
      for (;;) {
        if (options.signal.aborted) return;

        arm(first ? options.firstChunkMs : options.overallMs, first ? "first-chunk" : "overall");
        const timeoutRace = armedTimeoutPromise();
        const outcome = await Promise.race([
          iterator.next().then((next) => ({ kind: "next" as const, next })),
          timeoutRace.then((result) => ({ kind: "timeout" as const, result })),
        ]);
        disarm();

        if (options.signal.aborted || timedOutKind !== null) return;
        if (outcome.kind === "timeout") return;
        if (outcome.next.done) return;

        first = false;
        yield outcome.next.value;
      }
    } finally {
      disarm();
    }
  })();
}
