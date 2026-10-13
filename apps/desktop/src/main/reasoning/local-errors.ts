/**
 * The product sentences a local-model failure is shown as (spec D9, I6). The
 * raw cause — `llama-server`'s status or payload, a socket error, a startup
 * failure — goes to the log only (ADR-0027, whose non-goal on this module the
 * spec lifts), so these are the whole closed set the person can see.
 */

/** The profile names a model that is not in the catalog or not runnable. */
export const LOCAL_NOT_VERIFIED_MESSAGE =
  "This local model is not set up. Choose a verified model in Settings.";
/** A text-only model was asked about a screenshot. */
export const LOCAL_IMAGE_MESSAGE =
  "This local model is text-only and cannot analyse images. Switch this profile to a cloud provider to ask about a screenshot.";
/** `llama-server` could not be started. */
export const LOCAL_START_FAILED_MESSAGE =
  "The local model could not start. Check it in Settings and try again.";
/** `llama-server` answered with an error status or an in-stream error. */
export const LOCAL_SERVER_ERROR_MESSAGE = "The local model returned an error. Try again.";
/** The connection to `llama-server` failed or dropped mid-answer. */
export const LOCAL_CONNECTION_LOST_MESSAGE =
  "The connection to the local model was lost. Try again.";

export const LOCAL_FRIENDLY_MESSAGES: readonly string[] = [
  LOCAL_NOT_VERIFIED_MESSAGE,
  LOCAL_IMAGE_MESSAGE,
  LOCAL_START_FAILED_MESSAGE,
  LOCAL_SERVER_ERROR_MESSAGE,
  LOCAL_CONNECTION_LOST_MESSAGE,
];
