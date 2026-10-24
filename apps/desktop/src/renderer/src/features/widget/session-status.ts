import type { MessageKey } from "@invisible-assistant/i18n";
import type { YuiState } from "@renderer/ui/yui-face";
import type { TranscriptionHealth, TranscriptionHealthState } from "@shared/types";
import type { AskWidgetStatus } from "./use-ask-widget-status";

/**
 * What Yui's dot and label report, replacing the bare `stopCount` that used
 * to be the collapsed bar's only account of "what is happening right now"
 * (spec "Yui becomes the session's status indicator").
 *
 * `starting`, `down`, `recovering` and `degraded` are transcription health
 * (ADR-0035): the widget never says "Listening" unless health is `live`.
 */
export type SessionStatusKind =
  | "listening"
  | "starting"
  | "stopped"
  | "paused"
  | "muted"
  | "transcribing"
  | "thinking"
  | "ready"
  | "failed"
  | "down"
  | "recovering"
  | "degraded"
  | "saving";

/**
 * Priority order, highest first, for the one case more than one thing is
 * true at once (spec 2026-10-13 transcription reliability §4.1): saving the
 * last words after Stop → `down` → Ask failed → Ask thinking → `recovering` →
 * transcribing → `degraded` → Ask ready → paused → muted → stopped → starting →
 * listening.
 *
 * `down` outranks an Ask failure because it persists and explains the
 * failures that follow it. `degraded` sits below work in progress because it
 * is informational, and resolves on its own. Without a health input (a
 * surface that has none) the order is the one this hook always had.
 */
export function deriveSessionStatusKind(input: {
  askStatus: AskWidgetStatus;
  /** Queued plus in-flight transcription segments — same count Stop reads. */
  processing: number;
  paused: boolean;
  health?: TranscriptionHealthState;
  /** Stop was pressed and the last words are being transcribed before the close. */
  saving?: boolean;
  /** The microphone is muted and no other channel is being captured. */
  muted?: boolean;
}): SessionStatusKind {
  if (input.saving) return "saving";
  if (input.health === "down") return "down";
  if (input.askStatus === "error") return "failed";
  if (input.askStatus === "answering") return "thinking";
  if (input.health === "recovering") return "recovering";
  if (input.processing > 0) return "transcribing";
  if (input.health === "degraded") return "degraded";
  if (input.askStatus === "ready") return "ready";
  if (input.paused || input.health === "paused") return "paused";
  if (input.muted) return "muted";
  // Nothing is transcribing: the renderer's state before main's first
  // broadcast (`STOPPED_HEALTH`), or a session with no run. Never "Listening".
  if (input.health === "stopped") return "stopped";
  if (input.health === "starting") return "starting";
  return "listening";
}

/** Yui's own five-state vocabulary (`yui-face.tsx`), one per status. */
export const SESSION_STATUS_YUI_STATE: Record<SessionStatusKind, YuiState> = {
  listening: "idle",
  starting: "idle",
  stopped: "idle",
  paused: "idle",
  muted: "idle",
  transcribing: "thinking",
  thinking: "thinking",
  ready: "ready",
  failed: "failed",
  down: "failed",
  recovering: "thinking",
  degraded: "looking",
  saving: "thinking",
};

/** The short label shown beside the dot, in both the collapsed bar and the expanded header. */
export const SESSION_STATUS_LABEL_KEY: Record<SessionStatusKind, MessageKey> = {
  listening: "widget.statusListening",
  starting: "widget.statusStarting",
  stopped: "widget.statusStopped",
  // Reuses the exact key the paused tag beside the timer already reads —
  // same fact, same word, no reason for a second translation of "Paused".
  paused: "widget.paused",
  muted: "widget.statusMuted",
  transcribing: "widget.statusTranscribing",
  thinking: "widget.statusThinking",
  ready: "widget.statusReady",
  failed: "widget.statusFailed",
  down: "widget.statusDown",
  recovering: "widget.statusRecovering",
  degraded: "widget.statusDegraded",
  saving: "widget.statusSaving",
};

/**
 * The label for `kind`, naming the disconnected input when that is why the
 * session is degraded: "Mic disconnected" says more than "Missed some audio".
 */
export function sessionStatusLabelKey(
  kind: SessionStatusKind,
  health: Pick<TranscriptionHealth, "reason" | "channels"> | null | undefined,
): MessageKey {
  if (kind === "degraded" && health?.reason === "input-lost") {
    if (health.channels.mic === "lost") return "widget.statusMicLost";
    if (health.channels.system === "lost") return "widget.statusCallLost";
  }
  return SESSION_STATUS_LABEL_KEY[kind];
}
