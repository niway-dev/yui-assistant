/**
 * Product sentences for how a provider's answer ended, shared by every
 * provider (cloud and local) so the same ending reads the same everywhere
 * (ADR-0034 D3). Plain English like `ASK_TIMEOUT_MESSAGE`; main never
 * localizes them.
 */

/** A completion with nothing in it and no stated reason. */
export const EMPTY_ANSWER_MESSAGE = "The model returned no answer. Try again.";
/** The provider stated it will not answer this request. */
export const BLOCKED_ANSWER_MESSAGE = "The provider declined to answer this request.";
