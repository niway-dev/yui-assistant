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

export {
  withDeadlines,
  type DeadlineKind,
  type DeadlineOptions,
} from "@invisible-assistant/overlay-core/stream-deadlines";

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
