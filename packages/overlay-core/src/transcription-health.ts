/**
 * One transcription health state for a session, derived in main from the
 * engine's state and the capture owner's reports, and read by every surface:
 * the widget, the Thread status line and the Ask (ADR-0035; spec
 * `2026-10-13-transcription-reliability.md` §4.1).
 *
 * "Listening" means the engine is live *and* audio frames are arriving.
 * Anything else has its own state, reason and action, so the app never shows
 * "Listening" over a dead engine or a dead input.
 *
 * Pure: the caller supplies the clock and every input, so each rule is
 * unit-tested without Electron.
 */

export type HealthChannel = "mic" | "system";

export const TRANSCRIPTION_HEALTH_STATES = [
  "starting",
  "live",
  "degraded",
  "recovering",
  "down",
  "paused",
  "stopped",
] as const;
export type TranscriptionHealthState = (typeof TRANSCRIPTION_HEALTH_STATES)[number];

/** Why, as a closed set the renderer translates — never free text. */
export const HEALTH_REASONS = [
  "model-missing",
  "engine-missing",
  "engine-crashed",
  "engine-wedged",
  "crash-loop",
  "mode-not-built",
  "falling-behind",
  "segment-failed",
  "input-lost",
  "input-silent",
  "all-inputs-lost",
  "permission-denied",
  "waking-up",
] as const;
export type HealthReason = (typeof HEALTH_REASONS)[number];

/** What the widget offers for a state: retry the engine, open the download, open permissions or Settings. */
export type HealthAction = "retry-engine" | "download-model" | "open-permissions" | "open-settings";

/**
 * One capture channel as the capture owner sees it: `off` when the session's
 * audio mode does not want it, `wanted` while it is being acquired, `live`
 * when frames arrive, `lost` when its input died and is being re-acquired,
 * `silent` when it delivers nothing but digital silence, `denied` when the OS
 * refused it, `muted` when the person muted it from the rail (its input stays
 * open, nothing from it is transcribed — not a wanted channel while it lasts).
 */
export const CHANNEL_HEALTH_VALUES = [
  "off",
  "wanted",
  "live",
  "lost",
  "silent",
  "denied",
  "muted",
] as const;
export type ChannelHealth = (typeof CHANNEL_HEALTH_VALUES)[number];

export interface TranscriptionHealth {
  state: TranscriptionHealthState;
  /** Epoch ms the current state (and reason) began. */
  since: number;
  reason: HealthReason | null;
  action: HealthAction | null;
  channels: Record<HealthChannel, ChannelHealth>;
  /** Audio not transcribed this session, by cause — what `droppedCount` should have been. */
  lost: { segments: number; ms: number; lastAt: number | null };
  /** Audio time of the last appended speech event, for "transcript stopped at 10:32". */
  lastSpeechAt: number | null;
}

/** How long a loss keeps the state `degraded`; the count itself stays in `lost`. */
export const DEGRADED_WINDOW_MS = 60_000;
/**
 * A capture owner reports at least once a second while it runs, so a report
 * this old means it stopped reporting — a renderer that died says nothing, and
 * its silence is the signal.
 */
export const CAPTURE_REPORT_STALE_MS = 3_000;

export interface HealthInputs {
  now: number;
  /** Whether a session (and so a transcription run) exists at all. */
  session: boolean;
  engine: {
    status: "preparing" | "ready" | "error" | "stopped";
    /** A later generation is preparing after a crash or wedge (ADR-0036). */
    restarting: boolean;
    /** Why it is restarting; `null` reads as a crash. */
    restartReason?: HealthReason | null;
    /** Why the engine went to `error`; `null` reads as a crash. */
    downReason: HealthReason | null;
  };
  /** The capture owner's last report, `null` before it sent one. */
  capture: {
    running: boolean;
    reportedAt: number;
    channels: Record<HealthChannel, ChannelHealth>;
  } | null;
  /** The most recent loss of audio, and its cause. */
  lastLoss: { at: number; reason: HealthReason } | null;
  lost: { segments: number; ms: number; lastAt: number | null };
  lastSpeechAt: number | null;
}

const NO_CHANNELS: Record<HealthChannel, ChannelHealth> = { mic: "off", system: "off" };

export function actionForReason(reason: HealthReason | null): HealthAction | null {
  switch (reason) {
    case "model-missing":
      return "download-model";
    case "engine-missing":
    case "mode-not-built":
      return "open-settings";
    case "engine-crashed":
    case "engine-wedged":
    case "crash-loop":
      return "retry-engine";
    case "permission-denied":
      return "open-permissions";
    default:
      return null;
  }
}

function effectiveChannels(input: HealthInputs): Record<HealthChannel, ChannelHealth> {
  const capture = input.capture;
  if (!capture) return NO_CHANNELS;
  if (!capture.running || input.now - capture.reportedAt <= CAPTURE_REPORT_STALE_MS) {
    return capture.channels;
  }
  const stale = (value: ChannelHealth): ChannelHealth =>
    value === "off" || value === "denied" || value === "muted" ? value : "lost";
  return { mic: stale(capture.channels.mic), system: stale(capture.channels.system) };
}

function classify(
  input: HealthInputs,
  channels: Record<HealthChannel, ChannelHealth>,
): { state: TranscriptionHealthState; reason: HealthReason | null } {
  if (!input.session || input.engine.status === "stopped")
    return { state: "stopped", reason: null };
  if (input.engine.status === "error") {
    return { state: "down", reason: input.engine.downReason ?? "engine-crashed" };
  }

  // A muted channel is the person's choice, like one the audio mode left off:
  // it is neither lost nor silent, and never a reason to degrade.
  const wanted = (Object.values(channels) as ChannelHealth[]).filter(
    (c) => c !== "off" && c !== "muted",
  );
  const reported = input.capture !== null && wanted.length > 0;
  if (reported && wanted.every((c) => c === "denied")) {
    return { state: "down", reason: "permission-denied" };
  }
  if (input.capture && !input.capture.running) {
    // Capture is not running: a start that reached no input at all is a dead
    // end the person must see; anything else is the person's own Pause.
    if (wanted.some((c) => c === "lost")) return { state: "down", reason: "all-inputs-lost" };
    return { state: "paused", reason: null };
  }

  if (input.engine.status === "preparing") {
    return input.engine.restarting
      ? { state: "recovering", reason: input.engine.restartReason ?? "engine-crashed" }
      : { state: "starting", reason: null };
  }
  if (reported && wanted.every((c) => c === "lost" || c === "denied")) {
    return { state: "recovering", reason: "all-inputs-lost" };
  }
  if (input.lastLoss && input.now - input.lastLoss.at < DEGRADED_WINDOW_MS) {
    return { state: "degraded", reason: input.lastLoss.reason };
  }
  if (reported && wanted.some((c) => c === "lost" || c === "denied")) {
    return {
      state: "degraded",
      reason: wanted.includes("lost") ? "input-lost" : "permission-denied",
    };
  }
  if (reported && wanted.some((c) => c === "silent")) {
    return { state: "degraded", reason: "input-silent" };
  }
  // ADR-0035 point 3: live is the engine ready *and* frames arriving on every
  // wanted channel. Before the capture owner's first report, or while a
  // wanted channel is still being acquired, the second half is not known yet.
  if (input.capture === null || wanted.some((c) => c === "wanted")) {
    return { state: "starting", reason: null };
  }
  return { state: "live", reason: null };
}

/**
 * The health for `input`, keeping `previous.since` while the state and reason
 * hold — so "Not transcribing since 10:32" does not move on every tick.
 */
export function deriveTranscriptionHealth(
  input: HealthInputs,
  previous: TranscriptionHealth | null,
): TranscriptionHealth {
  const channels = effectiveChannels(input);
  const { state, reason } = classify(input, channels);
  const unchanged = previous !== null && previous.state === state && previous.reason === reason;
  return {
    state,
    since: unchanged ? previous.since : input.now,
    reason,
    // An action belongs to a state the person must act on; a degraded or
    // recovering state resolves on its own.
    action: state === "down" ? actionForReason(reason) : null,
    channels,
    lost: { ...input.lost },
    lastSpeechAt: input.lastSpeechAt,
  };
}

/** What a surface shows before main has said anything: nothing is running. */
export const STOPPED_HEALTH: TranscriptionHealth = {
  state: "stopped",
  since: 0,
  reason: null,
  action: null,
  channels: NO_CHANNELS,
  lost: { segments: 0, ms: 0, lastAt: null },
  lastSpeechAt: null,
};

export function isTranscriptionHealthState(value: unknown): value is TranscriptionHealthState {
  return (
    typeof value === "string" && (TRANSCRIPTION_HEALTH_STATES as readonly string[]).includes(value)
  );
}

export function isChannelHealth(value: unknown): value is ChannelHealth {
  return typeof value === "string" && (CHANNEL_HEALTH_VALUES as readonly string[]).includes(value);
}
