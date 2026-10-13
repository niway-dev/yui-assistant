import type { MessageKey } from "@invisible-assistant/i18n";
import type { HealthAction, HealthReason } from "@shared/types";

/**
 * The words for a transcription health reason (ADR-0035). User-facing text
 * comes from these keys, never from the engine's `detail`, which is a raw
 * message for the log.
 */
export const HEALTH_REASON_KEY: Record<HealthReason, MessageKey> = {
  "model-missing": "transcription.reason.modelMissing",
  "engine-missing": "transcription.reason.engineMissing",
  "engine-crashed": "transcription.reason.engineCrashed",
  "engine-wedged": "transcription.reason.engineWedged",
  "crash-loop": "transcription.reason.crashLoop",
  "mode-not-built": "transcription.reason.modeNotBuilt",
  "falling-behind": "transcription.reason.fallingBehind",
  "segment-failed": "transcription.reason.segmentFailed",
  "input-lost": "transcription.reason.inputLost",
  "input-silent": "transcription.reason.inputSilent",
  "all-inputs-lost": "transcription.reason.allInputsLost",
  "permission-denied": "transcription.reason.permissionDenied",
  "waking-up": "transcription.reason.wakingUp",
};

export const HEALTH_ACTION_KEY: Record<HealthAction, MessageKey> = {
  "retry-engine": "widget.healthActionRetry",
  "download-model": "widget.healthActionDownload",
  "open-permissions": "widget.healthActionPermissions",
  "open-settings": "widget.healthActionSettings",
};

/** Whole seconds of lost audio, never "0 s" for a loss that happened. */
export function lostSeconds(ms: number): number {
  return ms > 0 ? Math.max(1, Math.round(ms / 1000)) : 0;
}
