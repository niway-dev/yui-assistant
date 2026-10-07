import type { MessageKey } from "@invisible-assistant/i18n";
import type { YuiState } from "@renderer/ui/yui-face";
import type { AskWidgetStatus } from "./use-ask-widget-status";

/**
 * What Yui's dot and label report, replacing the bare `stopCount` that used
 * to be the collapsed bar's only account of "what is happening right now"
 * (spec "Yui becomes the session's status indicator").
 */
export type SessionStatusKind =
  | "listening"
  | "paused"
  | "transcribing"
  | "thinking"
  | "ready"
  | "failed"
  | "capture-failed";

/**
 * Priority order, highest first, for the one case more than one thing is
 * true at once. Not spelled out end-to-end by the spec — it only fixes two
 * points directly ("answer generation wins over transcribing" and "clears
 * when the panel is shown") — so the rest is this hook's own call, in order
 * of how much the person needs to know right now: a failure is always the
 * most urgent thing to surface, and a capture failure outranks an Ask
 * failure because it means nothing is being heard, which every later Ask
 * inherits; live work (answering or transcribing) beats a result already
 * sitting there; a ready answer outranks "paused" because it is the more
 * actionable fact; "paused" still outranks the quiet default.
 */
export function deriveSessionStatusKind(input: {
  askStatus: AskWidgetStatus;
  /** Main's transient `capture:failure-changed` says a channel is down right now (`use-capture-failures.ts`). */
  captureFailed: boolean;
  /** Queued plus in-flight transcription segments — same count Stop reads. */
  processing: number;
  paused: boolean;
}): SessionStatusKind {
  if (input.captureFailed) return "capture-failed";
  if (input.askStatus === "error") return "failed";
  if (input.askStatus === "answering") return "thinking";
  if (input.processing > 0) return "transcribing";
  if (input.askStatus === "ready") return "ready";
  if (input.paused) return "paused";
  return "listening";
}

/** Yui's own five-state vocabulary (`yui-face.tsx`), one per status. */
export const SESSION_STATUS_YUI_STATE: Record<SessionStatusKind, YuiState> = {
  listening: "idle",
  paused: "idle",
  transcribing: "thinking",
  thinking: "thinking",
  ready: "ready",
  failed: "failed",
  "capture-failed": "failed",
};

/** The short label shown beside the dot, in both the collapsed bar and the expanded header. */
export const SESSION_STATUS_LABEL_KEY: Record<SessionStatusKind, MessageKey> = {
  listening: "widget.statusListening",
  // Reuses the exact key the paused tag beside the timer already reads —
  // same fact, same word, no reason for a second translation of "Paused".
  paused: "widget.paused",
  transcribing: "widget.statusTranscribing",
  thinking: "widget.statusThinking",
  ready: "widget.statusReady",
  failed: "widget.statusFailed",
  // Its own words, not "Something failed": the fix for a dead microphone
  // (Pause, then Resume; or System Settings) is nothing like the fix for a
  // failed answer (ask again), so the label has to say which one it is.
  "capture-failed": "widget.statusCaptureFailed",
};
