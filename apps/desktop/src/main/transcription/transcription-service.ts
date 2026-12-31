import { randomBytes } from "node:crypto";
import type { EchoCandidateTurn } from "@invisible-assistant/overlay-core/echo-filter";
import { DEFAULT_ECHO_FILTER_CONFIG } from "@invisible-assistant/overlay-core/echo-filter";
import type { GapReason, SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { speechFromTranscription } from "@invisible-assistant/overlay-core/speech-from-transcription";
import type { TranscriptionPort } from "@invisible-assistant/overlay-core/transcription-port";
import { migrateTranscriptionMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import {
  deriveTranscriptionHealth,
  type ChannelHealth,
  type HealthReason,
  type TranscriptionHealth,
} from "@invisible-assistant/overlay-core/transcription-health";
import { DEFAULT_VAD_CONFIG } from "@invisible-assistant/overlay-core/vad";
import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import {
  CAPTURE_CHANNELS,
  SEGMENT_SAMPLE_RATE,
  isSegmentEndReason,
  type CaptionPreview,
  type CaptureChannel,
  type CaptureStateReport,
  type LiveCaptionUpdate,
  type SubmitSegmentResult,
  type SubmittedSegment,
  type TranscriptionEngineState,
} from "@shared/types";
import { log } from "../observability/log";
import type { TranscriptionMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import { LOCAL_TRANSCRIPTION_MODES, transcriptionEngineFor } from "./engines";
import { type RuntimeResolution } from "./runtime-locator";
import { type EngineProcessHandle } from "./engine-process";
import { LiveCaptions, type PreviewEngine } from "./live-captions";
import type { LiveDiarizerPort, VoiceNextIndex } from "../diarization/live-diarizer";

export interface TranscriptionServiceDeps {
  userData: string;
  /**
   * Read once per `start()`, not once at construction: "the next session
   * uses this" (Settings' `models.nextSession` line) must be true of the
   * *next* `start()` call, not of whatever the app happened to be launched
   * with. A session already running keeps the model it started with — the
   * run captures the answer at `start()` and never re-reads it — which is
   * the whole point of "next session," not "next launch."
   */
  getModelId: () => string;
  /**
   * Which engine the session about to start chose (ADR-0017). Read once at
   * `start()`, exactly like `getModelId`, so a change made while a session
   * runs applies to the next one and never to this one.
   */
  getTranscriptionMode?: () => TranscriptionMode;
  getCurrentSessionId: () => string | null;
  appendAndBroadcast: (event: SessionEvent) => Promise<void>;
  onStateChanged: (state: TranscriptionEngineState) => void;
  /**
   * The `liveCaptions` setting, read on every preview and never cached at
   * `start()`: turning it off takes effect at once. Absent means off.
   */
  getLiveCaptions?: () => boolean;
  /** A channel's provisional caption changed, or was removed. */
  onCaption?: (update: LiveCaptionUpdate) => void;
  /** Test seam. When absent the engine the session chose supplies this (`engines.ts`). */
  locate?: (userData: string, modelId: string) => Promise<RuntimeResolution>;
  startProcess?: (options: {
    binaryPath: string;
    modelPath: string;
    userData: string;
    engineRunId: string;
  }) => Promise<EngineProcessHandle>;
  cleanupOrphans?: (userData: string) => Promise<unknown>;
  createPort?: (baseUrl: string) => TranscriptionPort;
  /**
   * Injected clock for health, latency numbers and the preview lane's rest.
   * Transcript times (`t`, `durationMs`, the echo window) are audio time
   * carried on the segment and do not read it.
   */
  now?: () => number;
  /**
   * Runs `tick` about once a second while a run exists and returns its
   * cancel. Health has two time-based rules — `degraded` decays after 60 s, a
   * capture report older than 3 s marks inputs lost — and neither has an
   * event to hang on. Test seam; defaults to an unref'd `setInterval`.
   */
  scheduleHealthTick?: (tick: () => void) => () => void;
  maxQueueDepth?: number;
  maxSegmentSeconds?: number;
  consecutiveFailureLimit?: number;
  /**
   * Restart intensity (ADR-0036, OTP's `intensity`/`period`): more than this
   * many restarts within `restartWindowMs` and the supervisor gives up with
   * `crash-loop`. Defaults: 3 in 5 minutes.
   */
  maxRestarts?: number;
  restartWindowMs?: number;
  /** The wait before each restart, by its position in the window. Default 1 s, 5 s, 15 s. */
  restartBackoffMs?: readonly number[];
  /** Test seam for the per-decode deadline; defaults to {@link decodeDeadlineMs}. */
  decodeDeadline?: (audioMs: number) => number;
  /**
   * How long a transcript gap waits for an adjacent one to extend it before
   * it is written (ADR-0037). Default 2 s; a long outage is then one event,
   * not twenty.
   */
  gapCoalesceMs?: number;
  /**
   * How long a failed decode waits to see whether the child is exiting. A
   * crashing server closes its socket a moment before Node sees the exit; a
   * decode that failed *because* the child died is the supervisor's to hand
   * back, not a dropped segment. Default 500 ms; `0` does not wait.
   */
  exitGraceMs?: number;
  /**
   * Stage A live speaker clustering (ADR-0096). Absent means speech events
   * carry no `voiceId` and final latency is untouched.
   */
  liveDiarizer?: LiveDiarizerPort;
  /**
   * Highest already-used voice numbers plus one for a stored session, so a
   * continued call never reuses a saved `VoiceId`.
   */
  existingVoiceIndex?: (sessionId: string) => VoiceNextIndex | undefined;
}

/**
 * How long closing a session waits for the last words to be transcribed
 * (owner decision on spec D10): against a measured median decode of
 * 84–230 ms, 3 s covers the queue a person leaves behind when they press Stop.
 */
export const STOP_DRAIN_MS = 3_000;

/** Two gaps on a channel this close in audio time are one hole (ADR-0037). */
const GAP_ADJACENCY_MS = 2_000;

/**
 * Stage A embedding wait after Parakeet returns (ADR-0096). Bounded so a
 * slow WASM pass never pushes a final past the latency budget: when it
 * elapses the event is appended without a `voiceId`.
 */
export const DIARIZATION_POST_PARAKEET_CAP_MS = 150;
/**
 * Total soft budget from the start of a pump, matching the ADR-0094 250 ms p95
 * ceiling: a slow Parakeet decode can shrink the post-Parakeet wait to zero.
 */
export const DIARIZATION_TOTAL_SOFT_CAP_MS = 250;

/**
 * The per-decode deadline (ADR-0036): 4 s plus half the audio's length,
 * capped at 10 s. About twenty times the measured p95, so it fires only on a
 * real wedge — a server that accepted the connection and will never answer.
 */
export function decodeDeadlineMs(audioMs: number): number {
  return Math.min(10_000, 4_000 + 0.5 * audioMs);
}

const DEFAULT_RESTART_BACKOFF_MS = [1_000, 5_000, 15_000] as const;
/** See `exitGraceMs`: a real decode failure is rare, so waiting this long on one costs little. */
const DEFAULT_EXIT_GRACE_MS = 500;
/** A timed-out decode is a failure; this many in a row means the child is wedged. */
const WEDGE_TIMEOUT_LIMIT = 2;

export interface SettleResult {
  settled: boolean;
  pending: number;
  cancelled: boolean;
}

interface Run {
  id: string;
  sessionId: string;
  /** Captured once, at `start()` — never re-read for the life of this run. */
  mode: TranscriptionMode;
  /** Captured once, from `getModelId()`, at `start()` — never re-read for the life of this run. */
  modelId: string;
  handle: EngineProcessHandle | null;
  /**
   * The in-flight `prepare()`, held only so `stop({ awaitChild: true })` can
   * wait for it. Between the spawn and `/health` answering there is a child
   * but no `handle` yet, and it is `prepare`'s own invalidation branch that
   * reaps it — so during that window this promise is the only handle on it.
   */
  preparing: Promise<void> | null;
  port: TranscriptionPort | null;
  queue: SubmittedSegment[];
  inFlight: { segment: SubmittedSegment; abort: AbortController } | null;
  /** Accepted, not yet settled, per channel — the settle barrier's only input. */
  outstanding: Record<CaptureChannel, Set<number>>;
  seen: Record<CaptureChannel, Set<number>>;
  /** The highest final sequence accepted per channel, −1 before the first. */
  lastAccepted: Record<CaptureChannel, number>;
  recentThem: EchoCandidateTurn[];
  consecutiveFailures: number;
  /**
   * Segments this run lost to queue overflow specifically. Distinct from
   * `droppedCount`, which is every drop there is — refused submissions and
   * failed transcriptions included — and so cannot stand in a sentence about
   * transcription falling behind.
   */
  queueOverflowDrops: number;
  invalidated: boolean;
  /**
   * The engine child is a replaceable generation inside the run (ADR-0036).
   * Bumped for every child and on `fail()`/`stop()`, so a stale generation's
   * exit, readiness or decode result is recognised and ignored.
   */
  generation: number;
  /** A later generation is being prepared after a crash or wedge: health reads `recovering`. */
  restarting: boolean;
  restartReason: HealthReason | null;
  /** Epoch ms of each restart still inside the intensity window. */
  restartTimes: number[];
  restartTimer: ReturnType<typeof setTimeout> | null;
  /** The supervisor gave up (or a terminal cause fired): only `retry()` revives the run. */
  down: boolean;
  /** How many times each segment was handed back after a crash — retried once, then dropped. */
  crashRetries: Map<string, number>;
  consecutiveTimeouts: number;
}

interface Waiter {
  barrier: Record<CaptureChannel, number | null>;
  resolve: (r: SettleResult) => void;
  timer: ReturnType<typeof setTimeout>;
  signal?: AbortSignal;
  onAbort?: () => void;
}

const DURATION_TOLERANCE_MS = 1;

function emptyChannels<T>(make: () => T): Record<CaptureChannel, T> {
  return { mic: make(), system: make() };
}

/**
 * The live transcription orchestrator (spec §6). Owns exactly one run at a
 * time; everything session-shaped is re-validated at the two points a stale
 * result could leak — on receipt and just before append.
 */
export class TranscriptionService {
  private run: Run | null = null;
  private readonly captions: LiveCaptions;
  /** When main took each final, for its queue-wait number. */
  private readonly receivedAt = new WeakMap<SubmittedSegment, number>();
  private status: TranscriptionEngineState["status"] = "stopped";
  private detail: string | null = null;
  private droppedCount = 0;
  private speakingChannels: CaptureChannel[] = [];
  private capturePaused = false;
  private waiters = new Set<Waiter>();
  /** Why the engine went to `error`, as the closed set health reports. */
  private downReason: HealthReason | null = null;
  /** The capture owner's last report for this run, with when it arrived. */
  private capture: {
    running: boolean;
    reportedAt: number;
    channels: Record<CaptureChannel, ChannelHealth>;
  } | null = null;
  private lastLoss: { at: number; reason: HealthReason } | null = null;
  private lost = { segments: 0, ms: 0, lastAt: null as number | null };
  private lastSpeechAt: number | null = null;
  private health: TranscriptionHealth | null = null;
  private cancelHealthTick: (() => void) | null = null;
  private readonly maxQueueDepth: number;
  private readonly maxBytes: number;
  private readonly failureLimit: number;
  private readonly exitGraceMs: number;
  private readonly maxRestarts: number;
  private readonly restartWindowMs: number;
  private readonly restartBackoffMs: readonly number[];
  private readonly decodeDeadline: (audioMs: number) => number;
  private readonly gapCoalesceMs: number;
  /** A gap per channel still open to extension, written when its timer fires or the run ends. */
  private pendingGaps: Partial<
    Record<
      CaptureChannel,
      {
        t: number;
        end: number;
        reason: GapReason;
        sessionId: string;
        timer: ReturnType<typeof setTimeout>;
      }
    >
  > = {};

  constructor(private readonly deps: TranscriptionServiceDeps) {
    this.maxQueueDepth = deps.maxQueueDepth ?? 20;
    const maxSeconds = deps.maxSegmentSeconds ?? DEFAULT_VAD_CONFIG.maxSegmentSeconds;
    this.maxBytes = maxSegmentBytes(maxSeconds);
    this.failureLimit = deps.consecutiveFailureLimit ?? 3;
    this.exitGraceMs = deps.exitGraceMs ?? DEFAULT_EXIT_GRACE_MS;
    this.maxRestarts = deps.maxRestarts ?? 3;
    this.restartWindowMs = deps.restartWindowMs ?? 5 * 60_000;
    this.restartBackoffMs = deps.restartBackoffMs ?? DEFAULT_RESTART_BACKOFF_MS;
    this.decodeDeadline = deps.decodeDeadline ?? decodeDeadlineMs;
    this.gapCoalesceMs = deps.gapCoalesceMs ?? 2_000;
    this.captions = new LiveCaptions({
      enabled: () => deps.getLiveCaptions?.() ?? false,
      idleEngine: () => this.idleEngine(),
      isAwaitingFinal: (channel) =>
        this.speakingChannels.includes(channel) || (this.run?.outstanding[channel].size ?? 0) > 0,
      broadcast: (update) => deps.onCaption?.(update),
      now: () => this.now(),
      ...(deps.liveDiarizer
        ? {
            previewVoice: (
              channel: CaptureChannel,
              pcm16: Uint8Array,
              durationMs: number,
              signal: AbortSignal,
            ) =>
              deps.liveDiarizer!.previewVoiceId(
                channel,
                pcm16,
                SEGMENT_SAMPLE_RATE,
                durationMs,
                signal,
              ),
          }
        : {}),
    });
  }

  /**
   * Writes down audio that will never be transcribed (ADR-0037): one durable
   * `gap` event per hole, adjacent holes on a channel merged into one. The
   * hole is in audio time, so the Thread, the digest and the model see it
   * where it happened.
   */
  private recordGap(
    channel: CaptureChannel,
    startMs: number,
    endMs: number,
    reason: GapReason,
  ): void {
    const run = this.run;
    if (!run || run.invalidated || endMs <= startMs) return;
    const pending = this.pendingGaps[channel];
    if (
      pending &&
      startMs <= pending.end + GAP_ADJACENCY_MS &&
      endMs >= pending.t - GAP_ADJACENCY_MS
    ) {
      pending.t = Math.min(pending.t, startMs);
      pending.end = Math.max(pending.end, endMs);
      clearTimeout(pending.timer);
      pending.timer = setTimeout(() => this.writeGap(channel), this.gapCoalesceMs);
      return;
    }
    if (pending) this.writeGap(channel);
    this.pendingGaps[channel] = {
      t: startMs,
      end: endMs,
      reason,
      sessionId: run.sessionId,
      timer: setTimeout(() => this.writeGap(channel), this.gapCoalesceMs),
    };
  }

  private writeGap(channel: CaptureChannel): void {
    const pending = this.pendingGaps[channel];
    if (!pending) return;
    delete this.pendingGaps[channel];
    clearTimeout(pending.timer);
    // A gap belongs to the session whose audio it is; never to the next one.
    if (pending.sessionId !== this.deps.getCurrentSessionId()) return;
    const durationMs = pending.end - pending.t;
    log("warn", "transcription.gap", { channel, reason: pending.reason, durationMs });
    void this.deps
      .appendAndBroadcast({
        t: pending.t,
        kind: "gap",
        channel,
        durationMs,
        reason: pending.reason,
      })
      .catch(() => {});
  }

  private writePendingGaps(): void {
    for (const channel of CAPTURE_CHANNELS) this.writeGap(channel);
  }

  /** A dropped segment's audio, as a gap with the segment's own times. */
  private gapForSegment(segment: SubmittedSegment, reason: GapReason): void {
    this.recordGap(segment.channel, segment.startedAt, segment.closedAt, reason);
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /**
   * Re-derives health from everything this service knows, keeping `since`
   * while the state holds, and logs a transition — once, here, whichever
   * caller noticed it first.
   */
  private currentHealth(): TranscriptionHealth {
    const previous = this.health;
    const status = this.status;
    const next = deriveTranscriptionHealth(
      {
        now: this.now(),
        session: this.run !== null,
        engine: {
          status,
          restarting: this.run?.restarting ?? false,
          restartReason: this.run?.restartReason ?? null,
          downReason: this.downReason,
        },
        capture: this.capture,
        lastLoss: this.lastLoss,
        lost: this.lost,
        lastSpeechAt: this.lastSpeechAt,
      },
      previous,
    );
    if (!previous || previous.state !== next.state || previous.reason !== next.reason) {
      log(next.state === "down" ? "warn" : "info", "transcription.health", {
        state: next.state,
        reason: next.reason,
        lostSegments: next.lost.segments,
        lostMs: next.lost.ms,
      });
    }
    this.health = next;
    return next;
  }

  /** Counts audio this run captured and will never transcribe. */
  private recordLoss(segment: SubmittedSegment, reason: HealthReason): void {
    const at = this.now();
    this.lost = {
      segments: this.lost.segments + 1,
      ms: this.lost.ms + Math.max(0, segment.closedAt - segment.startedAt),
      lastAt: at,
    };
    this.lastLoss = { at, reason };
  }

  private startHealthTick(): void {
    this.cancelHealthTick?.();
    const schedule =
      this.deps.scheduleHealthTick ??
      ((tick: () => void) => {
        const timer = setInterval(tick, 1_000);
        timer.unref?.();
        return () => clearInterval(timer);
      });
    this.cancelHealthTick = schedule(() => {
      const before = this.health;
      const after = this.currentHealth();
      if (!before || before.state !== after.state || before.reason !== after.reason) this.emit();
    });
  }

  private stopHealthTick(): void {
    this.cancelHealthTick?.();
    this.cancelHealthTick = null;
  }

  getState(): TranscriptionEngineState {
    return {
      status: this.status,
      engineRunId: this.run && !this.run.invalidated ? this.run.id : null,
      // The model a live run started with, once one exists; the getter's
      // live answer otherwise — i.e. what "next session" will use.
      modelId: this.run && !this.run.invalidated ? this.run.modelId : this.deps.getModelId(),
      detail: this.detail,
      queueDepth: this.run?.queue.length ?? 0,
      inFlight: this.run?.inFlight !== null && this.run?.inFlight !== undefined,
      speakingChannels: [...this.speakingChannels],
      droppedCount: this.droppedCount,
      health: this.currentHealth(),
    };
  }

  currentRunId(): string | null {
    return this.run && !this.run.invalidated ? this.run.id : null;
  }

  /**
   * Synchronous: assigns the run id and enters `preparing`; locate/spawn/
   * readiness continue in the background and report through `onStateChanged`.
   * Nothing waits on Whisper (spec §7 "Start session").
   */
  start(sessionId: string): { engineRunId: string } {
    if (this.run && !this.run.invalidated) {
      throw new Error("transcription-service: a run is already active; stop it first");
    }
    const run: Run = {
      id: randomBytes(8).toString("hex"),
      sessionId,
      // Read here, once — not `this.deps.getModelId()` again inside
      // `prepare()` — so a selection made after `start()` returns cannot
      // retroactively change which model this run resolves and spawns. The
      // engine is read the same way, and for the same reason.
      modelId: this.deps.getModelId(),
      // A stored `local-whisper` still exists on any machine that chose it
      // before ADR-0025, and no engine implements it — `transcriptionEngineFor`
      // throws. The migration turns it into the only local engine left rather
      // than failing a session on a preference the person cannot now change.
      mode: migrateTranscriptionMode(this.deps.getTranscriptionMode?.()).mode,
      handle: null,
      preparing: null,
      port: null,
      queue: [],
      inFlight: null,
      outstanding: emptyChannels(() => new Set<number>()),
      seen: emptyChannels(() => new Set<number>()),
      lastAccepted: emptyChannels(() => -1),
      recentThem: [],
      consecutiveFailures: 0,
      queueOverflowDrops: 0,
      invalidated: false,
      generation: 0,
      restarting: false,
      restartReason: null,
      restartTimes: [],
      restartTimer: null,
      down: false,
      crashRetries: new Map(),
      consecutiveTimeouts: 0,
    };
    this.run = run;
    const liveDiarizer = this.deps.liveDiarizer;
    if (liveDiarizer) {
      const switchingSession = liveDiarizer.currentSessionId() !== sessionId;
      liveDiarizer.onSessionStarted(
        sessionId,
        switchingSession ? this.deps.existingVoiceIndex?.(sessionId) : undefined,
      );
    }
    this.droppedCount = 0;
    this.detail = null;
    this.speakingChannels = [];
    this.downReason = null;
    this.capture = null;
    this.capturePaused = false;
    this.lastLoss = null;
    this.lost = { segments: 0, ms: 0, lastAt: null };
    this.lastSpeechAt = null;
    this.startHealthTick();
    this.setStatus("preparing");
    run.preparing = this.prepare(run, true);
    return { engineRunId: run.id };
  }

  /**
   * Revives a run that is `down` (the widget's Retry, ADR-0036): a new
   * generation in the same run, so the run id, its sequences and the capture
   * bound to it all stay as they are. `false` when there is nothing to revive.
   */
  retry(): boolean {
    const run = this.run;
    if (!run || run.invalidated || !run.down) return false;
    log("info", "transcription.retry", { cause: this.downReason });
    run.down = false;
    run.restartTimes = [];
    run.consecutiveFailures = 0;
    run.consecutiveTimeouts = 0;
    run.restarting = true;
    this.downReason = null;
    this.detail = null;
    this.setStatus("preparing");
    run.preparing = this.prepare(run, false);
    return true;
  }

  /** {@link retry}, but only when the run is down for exactly `reason` — e.g. the model just finished downloading. */
  retryIfDown(reason: HealthReason): boolean {
    if (!this.run?.down || this.downReason !== reason) return false;
    return this.retry();
  }

  /**
   * Prepares one generation of the run's engine child: the first at
   * `start()`, every later one after a crash, a wedge or a Retry. A
   * generation superseded while it prepares (stop, fail, another restart)
   * reaps what it spawned and touches nothing else.
   */
  private async prepare(run: Run, first: boolean): Promise<void> {
    run.generation += 1;
    this.captions.newGeneration();
    const generation = run.generation;
    const current = (): boolean => !run.invalidated && !run.down && run.generation === generation;
    try {
      // A mode with no engine (`gemini-live`) is a known state with its own
      // reason, not an exception message: health says "not built yet".
      if (!(LOCAL_TRANSCRIPTION_MODES as readonly string[]).includes(run.mode)) {
        this.fail(
          run,
          `No engine implements the "${run.mode}" transcription mode yet`,
          "mode-not-built",
        );
        return;
      }
      const engine = transcriptionEngineFor(run.mode);
      // Once per run: a later generation's predecessor is this process's own
      // child, already reaped by the supervisor.
      if (first) await (this.deps.cleanupOrphans ?? engine.cleanupOrphans)(this.deps.userData);
      const resolution = await (this.deps.locate ?? engine.locate)(this.deps.userData, run.modelId);
      if (!current()) return;
      if (!resolution.ok) {
        this.fail(
          run,
          `${resolution.missing.map((m) => `${m.what} missing: ${m.expectedPath}`).join("; ")}\n${resolution.instructions}`,
          resolution.missing.some((m) => m.what === "binary") ? "engine-missing" : "model-missing",
        );
        return;
      }
      const handle = await (this.deps.startProcess ?? engine.startProcess)({
        binaryPath: resolution.binaryPath,
        modelPath: resolution.modelPath,
        vadModelPath: resolution.vadModelPath,
        userData: this.deps.userData,
        engineRunId: run.id,
      });
      if (!current()) {
        // Awaited, not fired and forgotten: a quit that landed while this
        // child was still loading is waiting on this very promise
        // (`stop({ awaitChild: true })`), and returning before the child is
        // actually reaped would let the app exit out from under it.
        await handle.stop();
        return;
      }
      run.handle = handle;
      run.port = (this.deps.createPort ?? engine.createPort)(handle.baseUrl);
      // A child that dies after readiness is otherwise invisible until three
      // segments have failed against it (spec §4, "Error handling": child exits
      // → `error`). The guard keeps the watcher from resurrecting a run that
      // stop() or fail() already retired — including the exit that stop() itself
      // causes, which is expected, not a failure.
      // A child that dies after readiness is a lost generation, not a dead
      // run (ADR-0036): the supervisor restarts it. The guard ignores the
      // exit that `stop()`, `fail()` or the supervisor itself caused.
      void handle.exited.then((code) => {
        if (current() && this.run === run && run.handle === handle) {
          this.loseGeneration(
            run,
            "engine-crashed",
            `The transcription engine stopped unexpectedly (exit code ${code})`,
          );
        }
      });
      // Which engine and checkpoint a session actually ran is invisible in the
      // transcript itself, so it is recorded here, once per generation.
      log("info", "transcription.ready", {
        engine: run.mode,
        model: resolution.modelId,
        generation,
      });
      run.restarting = false;
      this.setStatus("ready");
      void this.pump(run);
    } catch (error) {
      if (!current()) return;
      const message = error instanceof Error ? error.message : String(error);
      // A first start that cannot spawn is a setup problem the person must
      // see; a restart that cannot spawn is one more crash for the supervisor.
      if (first) this.fail(run, message, "engine-crashed");
      else this.loseGeneration(run, "engine-crashed", message);
    }
  }

  /**
   * The current generation died (`engine-crashed`) or stopped answering
   * (`engine-wedged`). The run survives: the in-flight segment returns to the
   * head of the queue once, the queue and every waiter are kept, and a new
   * generation starts after the backoff — unless this would exceed the
   * restart intensity, in which case the run goes `down` with `crash-loop`.
   */
  private loseGeneration(
    run: Run,
    reason: "engine-crashed" | "engine-wedged",
    message: string,
  ): void {
    if (run.invalidated || run.down) return;
    this.captions.clear();
    const handle = run.handle;
    run.handle = null;
    run.port = null;
    // Stale from here on: the old generation's pump, exit and readiness.
    run.generation += 1;
    const inFlight = run.inFlight;
    run.inFlight = null;
    if (inFlight) {
      inFlight.abort.abort();
      this.handBack(run, inFlight.segment);
    }
    if (handle) {
      if (reason === "engine-wedged" && handle.kill) handle.kill();
      else void handle.stop();
    }
    run.consecutiveFailures = 0;
    run.consecutiveTimeouts = 0;

    const now = this.now();
    run.restartTimes = run.restartTimes.filter((at) => now - at < this.restartWindowMs);
    if (run.restartTimes.length >= this.maxRestarts) {
      this.fail(
        run,
        `${message} — gave up after ${run.restartTimes.length} restarts`,
        "crash-loop",
      );
      return;
    }
    const attempt = run.restartTimes.length + 1;
    const delayMs =
      this.restartBackoffMs[Math.min(attempt - 1, this.restartBackoffMs.length - 1)] ?? 0;
    run.restartTimes.push(now);
    run.restarting = true;
    run.restartReason = reason;
    log("warn", "transcription.restarted", { cause: reason, reason: message, attempt, delayMs });
    this.setStatus("preparing");
    run.restartTimer = setTimeout(() => {
      run.restartTimer = null;
      if (run.invalidated || run.down || this.run !== run) return;
      run.preparing = this.prepare(run, false);
    }, delayMs);
  }

  /**
   * A segment whose decode a crash interrupted goes back to the head of the
   * queue — once. A malformed payload kills this server, so a segment that is
   * in flight for a second crash is dropped rather than allowed to crash-loop.
   */
  private handBack(run: Run, segment: SubmittedSegment): void {
    const key = `${segment.channel}:${segment.sequence}`;
    const retries = run.crashRetries.get(key) ?? 0;
    if (retries < 1) {
      run.crashRetries.set(key, retries + 1);
      run.queue.unshift(segment);
      return;
    }
    run.crashRetries.delete(key);
    this.settle(run, segment, true);
    this.recordLoss(segment, "segment-failed");
    this.gapForSegment(segment, "decode-failed");
  }

  /**
   * Terminal for this generation and every automatic restart: a missing
   * model or engine, a mode with nothing behind it, or the supervisor giving
   * up. The run itself — its id, and the capture bound to it — stays the
   * session's, so `retry()` revives it rather than a new session.
   */
  private fail(run: Run, message: string, reason: HealthReason): void {
    // The raw reason, before any surface makes it friendly (ADR-0027): the
    // status line shows `detail`, but only this record survives the session.
    log("error", "transcription.failed", { engine: run.mode, cause: reason, reason: message });
    this.detail = message;
    this.downReason = reason;
    // Nothing is transcribing any more, so nothing is "in progress" either.
    this.speakingChannels = [];
    this.captions.clear();
    run.down = true;
    run.restarting = false;
    run.generation += 1;
    if (run.restartTimer) clearTimeout(run.restartTimer);
    run.restartTimer = null;
    this.setStatus("error");
    run.inFlight?.abort.abort();
    for (const segment of run.queue) {
      this.settle(run, segment, true);
      this.recordLoss(segment, reason);
      this.gapForSegment(segment, "engine-down");
    }
    run.queue = [];
    if (run.inFlight) {
      this.settle(run, run.inFlight.segment, true);
      this.recordLoss(run.inFlight.segment, reason);
      this.gapForSegment(run.inFlight.segment, "engine-down");
      run.inFlight = null;
    }
    const handle = run.handle;
    run.handle = null;
    run.port = null;
    if (handle) void handle.stop();
    // Every accepted segment is settled — as missing — so a waiting Ask
    // resolves now, and reads `down` from the health it is handed.
    this.resolveWaiters(false);
    this.emit();
  }

  /**
   * Invalidates the run for submissions and results, aborts the in-flight
   * request, discards the queue, reaps the child. Resolves once the run is
   * invalid — not once the child has exited, because spec §7 Close forbids
   * holding the live-session interface for process-exit grace time. The
   * coordinated app quit is the one caller that wants the child reaped before
   * it proceeds, and passes `awaitChild: true`.
   */
  async stop(options?: { awaitChild?: boolean }): Promise<void> {
    const run = this.run;
    if (!run) return;
    // What was already found missing is still the session's to know about.
    this.writePendingGaps();
    this.captions.clear();
    run.invalidated = true;
    run.generation += 1;
    if (run.restartTimer) clearTimeout(run.restartTimer);
    run.restartTimer = null;
    run.inFlight?.abort.abort();
    run.queue = [];
    run.inFlight = null;
    const handle = run.handle;
    const preparing = run.preparing;
    run.handle = null;
    this.run = null;
    this.stopHealthTick();
    this.downReason = null;
    this.capture = null;
    this.capturePaused = false;
    this.speakingChannels = [];
    this.detail = null;
    this.setStatus("stopped");
    this.resolveWaiters(true);
    if (!options?.awaitChild) {
      if (handle) void handle.stop(); // reaped asynchronously (spec §7 Close)
      return;
    }
    if (handle) await handle.stop();
    // A quit that lands while `prepare()` is still running has no handle to
    // reap: the child may already be spawned and loading its model, with
    // `run.handle` not assigned until `/health` answers (about 8 s cold on
    // this machine). `prepare`'s invalidation branch is what stops it, so
    // waiting for the preparation is what makes `awaitChild` mean anything in
    // that window. Bounded, not indefinite: `startWhisperServer` applies its
    // own readiness timeout, so this promise always settles. A preparation
    // that failed reported itself through `fail()`; a quit must not reject on
    // it as well.
    if (preparing) await preparing.catch(() => {});
  }

  /**
   * Waits, at most `timeoutMs`, for every accepted segment to settle — the
   * session-close path, so the last thing said before Stop is transcribed
   * instead of discarded. What is still queued or in flight when time runs
   * out is written down as a `session-closed` gap; `stop()` then discards it.
   * The quit path does not drain: there, waiting is not acceptable.
   */
  async drain(timeoutMs: number): Promise<{ settled: boolean; pending: number }> {
    const run = this.run;
    if (!run || run.invalidated || run.down) return { settled: true, pending: 0 };
    const startedAt = Date.now();
    const result = await this.waitForSettled(this.outstandingBarrier(), timeoutMs);
    if (this.run !== run || run.invalidated) return { settled: false, pending: result.pending };
    if (!result.settled) {
      const left = [...run.queue, ...(run.inFlight ? [run.inFlight.segment] : [])];
      for (const segment of left) this.gapForSegment(segment, "session-closed");
    }
    log("info", "transcription.drain", {
      pending: result.pending,
      durationMs: Date.now() - startedAt,
    });
    return { settled: result.settled, pending: result.pending };
  }

  submit(candidate: unknown): SubmitSegmentResult {
    const run = this.run;
    const refuse = (reason: string): SubmitSegmentResult => {
      this.droppedCount += 1;
      this.emit();
      return { accepted: false, reason };
    };
    if (!run || run.invalidated || this.status === "stopped") {
      return refuse("no active transcription run");
    }
    const v = validateSegment(candidate, this.maxBytes);
    if (!v.ok) return refuse(v.reason);
    const segment = v.segment;
    if (run.down || this.status === "error") {
      // Audio of this very session, refused because the engine is down: a
      // hole the transcript must show (ADR-0037), not a silent drop.
      if (segment.engineRunId === run.id && segment.sessionId === run.sessionId) {
        this.gapForSegment(segment, "engine-down");
      }
      return refuse("transcription is down for this run");
    }
    if (segment.engineRunId !== run.id) return refuse("stale engine run");
    if (
      segment.sessionId !== run.sessionId ||
      segment.sessionId !== this.deps.getCurrentSessionId()
    ) {
      return refuse("segment belongs to another session");
    }
    // A duplicate is refused "without creating duplicate work" (spec §2) but
    // is not a drop: the original was accepted and no audio was lost, so
    // counting it would overstate what the user is missing.
    if (run.seen[segment.channel].has(segment.sequence)) {
      return {
        accepted: false,
        reason: `duplicate sequence ${segment.sequence} on ${segment.channel}`,
      };
    }
    run.seen[segment.channel].add(segment.sequence);
    run.lastAccepted[segment.channel] = Math.max(
      run.lastAccepted[segment.channel],
      segment.sequence,
    );
    this.captions.finalAccepted(segment.channel, segment.sequence);
    this.receivedAt.set(segment, this.now());
    run.outstanding[segment.channel].add(segment.sequence);
    run.queue.push(segment);
    if (run.queue.length > this.maxQueueDepth) {
      const dropped = run.queue.shift()!;
      this.settle(run, dropped, true);
      this.recordLoss(dropped, "falling-behind");
      this.gapForSegment(dropped, "queue-overflow");
      run.queueOverflowDrops += 1;
      // The count has to mean what the sentence says: `droppedCount` also
      // carries refused submissions and failed transcriptions, neither of
      // which is the queue falling behind.
      this.detail = `Transcription is falling behind; ${run.queueOverflowDrops} segment(s) dropped from the queue`;
    }
    this.emit();
    if (this.status === "ready") void this.pump(run);
    return { accepted: true };
  }

  /**
   * An open segment offered for a provisional caption. A refusal is silent: no
   * audio is lost, so nothing is counted, logged or shown.
   */
  submitPreview(preview: CaptionPreview): SubmitSegmentResult {
    const refuse = (reason: string): SubmitSegmentResult => ({ accepted: false, reason });
    const run = this.run;
    if (!run || run.invalidated || run.down || this.status !== "ready") {
      return refuse("transcription is not ready");
    }
    if (preview.engineRunId !== run.id) return refuse("stale engine run");
    if (
      preview.sessionId !== run.sessionId ||
      preview.sessionId !== this.deps.getCurrentSessionId()
    ) {
      return refuse("preview belongs to another session");
    }
    if (this.capturePaused) return refuse("capture is not running");
    if (preview.sequence <= run.lastAccepted[preview.channel]) {
      return refuse("segment already closed");
    }
    if (!this.captions.offer(preview)) return refuse("live captions are off");
    return { accepted: true };
  }

  /** The settings changed: with live captions now off, none stays on screen. */
  applyLiveCaptionsSetting(): void {
    if (!this.deps.getLiveCaptions?.()) this.captions.clear();
  }

  /** The engine as a preview may use it — only when nothing else wants it. */
  private idleEngine(): PreviewEngine | null {
    const run = this.run;
    if (!run || run.invalidated || run.down || this.status !== "ready" || !run.port) return null;
    if (run.inFlight || run.queue.length > 0 || this.waiters.size > 0) return null;
    const generation = run.generation;
    return {
      port: run.port,
      isCurrent: () =>
        this.run === run &&
        run.generation === generation &&
        run.sessionId === this.deps.getCurrentSessionId(),
      lastAccepted: (channel) => run.lastAccepted[channel],
      recentThem: () => run.recentThem,
    };
  }

  reportCaptureState(report: CaptureStateReport): void {
    if (!this.run || report.engineRunId !== this.run.id) return;
    const stopped = this.speakingChannels.filter(
      (channel) => !report.speakingChannels.includes(channel),
    );
    this.speakingChannels = [...report.speakingChannels];
    for (const channel of stopped) this.captions.stoppedSpeaking(channel);
    // Kept apart from `this.capture`: an older sender's report carries no channels.
    this.capturePaused = report.running === false;
    // What Pause sends. A channel merely falling silent removes nothing: that
    // report lands before the segment's final does.
    if (report.running === false) this.captions.clear();
    // Older senders report no channels; they say nothing about liveness, and
    // health then rests on the engine alone.
    for (const gap of report.gaps ?? []) {
      this.recordGap(gap.channel, gap.startMs, gap.endMs, gap.reason);
    }
    if (report.channels) {
      this.capture = {
        running: report.running ?? true,
        reportedAt: this.now(),
        channels: { ...report.channels },
      };
    }
    this.emit();
  }

  /**
   * The highest outstanding sequence per channel right now — the barrier an
   * Ask uses when no input is live to flush, so it still waits for the audio
   * already accepted.
   */
  outstandingBarrier(): Record<CaptureChannel, number | null> {
    const barrier: Record<CaptureChannel, number | null> = { mic: null, system: null };
    const run = this.run;
    if (!run || run.invalidated) return barrier;
    for (const channel of CAPTURE_CHANNELS) {
      for (const sequence of run.outstanding[channel]) {
        barrier[channel] = Math.max(barrier[channel] ?? sequence, sequence);
      }
    }
    return barrier;
  }

  /**
   * Resolves when every accepted segment with sequence ≤ `barrier[channel]`
   * has settled (transcribed, empty, failed or dropped), or at the deadline,
   * or on `stop()`/abort. The barrier is fixed at the call: later speech never
   * extends it, and failure or a drop counts as settled-but-missing, not as
   * successfully transcribed (spec §7 "Ask cutoff and completeness").
   */
  waitForSettled(
    barrier: Record<CaptureChannel, number | null>,
    deadlineMs: number,
    signal?: AbortSignal,
  ): Promise<SettleResult> {
    return new Promise((resolve) => {
      if (!this.run || this.run.invalidated) {
        resolve({ settled: false, pending: 0, cancelled: true });
        return;
      }
      const pending = this.pendingFor(this.run, barrier);
      if (pending === 0) {
        resolve({ settled: true, pending: 0, cancelled: false });
        return;
      }
      const waiter: Waiter = {
        barrier,
        resolve,
        signal,
        timer: setTimeout(() => {
          this.releaseWaiter(waiter);
          resolve({
            settled: false,
            pending: this.run ? this.pendingFor(this.run, barrier) : 0,
            cancelled: false,
          });
        }, deadlineMs),
      };
      if (signal) {
        waiter.onAbort = () => {
          this.releaseWaiter(waiter);
          resolve({
            settled: false,
            pending: this.run ? this.pendingFor(this.run, barrier) : 0,
            cancelled: true,
          });
        };
        signal.addEventListener("abort", waiter.onAbort, { once: true });
      }
      this.waiters.add(waiter);
    });
  }

  private pendingFor(run: Run, barrier: Record<CaptureChannel, number | null>): number {
    let count = 0;
    for (const channel of CAPTURE_CHANNELS) {
      const limit = barrier[channel];
      if (limit === null) continue;
      for (const sequence of run.outstanding[channel]) if (sequence <= limit) count += 1;
    }
    return count;
  }

  /**
   * Every settle re-checks every waiter, so most calls find barriers still
   * short of clear. Those waiters must leave here untouched: cancelling their
   * deadline — as clearing the timer up front would — turns spec §7's bounded
   * wait into an unbounded one, and the stall the deadline exists for (one
   * sequence settles, the next hangs) would never return. Cleanup therefore
   * belongs only on the branches that actually resolve.
   */
  private resolveWaiters(cancelled: boolean): void {
    for (const waiter of this.waiters) {
      const pending = this.run && !cancelled ? this.pendingFor(this.run, waiter.barrier) : 0;
      if (cancelled) waiter.resolve({ settled: false, pending, cancelled: true });
      else if (pending === 0) waiter.resolve({ settled: true, pending: 0, cancelled: false });
      else continue;
      this.releaseWaiter(waiter);
    }
  }

  /** Drops a waiter and everything holding it alive: the deadline and the abort listener. */
  private releaseWaiter(waiter: Waiter): void {
    clearTimeout(waiter.timer);
    if (waiter.onAbort && waiter.signal) {
      waiter.signal.removeEventListener("abort", waiter.onAbort);
    }
    this.waiters.delete(waiter);
  }

  /**
   * Idempotent on purpose: a failing in-flight segment is settled by `pump`'s
   * catch and again by `fail()`, which sweeps whatever is still in flight. The
   * `delete` result is the guard — settling twice must not count two drops.
   */
  private settle(run: Run, segment: SubmittedSegment, dropped: boolean): void {
    if (!run.outstanding[segment.channel].delete(segment.sequence)) return;
    if (dropped) this.droppedCount += 1;
    this.captions.finalSettled(segment.channel, segment.sequence);
    this.resolveWaiters(false);
  }

  /** Whether `handle`'s child exits within the grace period (or already has). */
  private async childExits(handle: EngineProcessHandle): Promise<boolean> {
    if (this.exitGraceMs <= 0) return false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const graceOver = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), this.exitGraceMs);
    });
    try {
      return await Promise.race([handle.exited.then(() => true as const), graceOver]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async pump(run: Run): Promise<void> {
    if (run.inFlight || run.invalidated || run.down || this.status !== "ready" || !run.port) return;
    const generation = run.generation;
    const handle = run.handle;
    const segment = nextSegment(run.queue);
    if (!segment) {
      // Draining the queue clears the overflow notice — and only then is there
      // anything to broadcast. An idle pump over an already-clean state emits
      // nothing, so `ready` is reported once, not once per empty poll.
      if (this.detail?.startsWith("Transcription is falling behind")) {
        this.detail = null;
        this.emit();
      }
      // The engine is free: a preview held back behind the finals may run.
      this.captions.kick();
      return;
    }
    const abort = new AbortController();
    run.inFlight = { segment, abort };
    this.emit();
    // Every decode has a deadline (ADR-0036): a server that accepted the
    // connection and never answers would otherwise freeze this pump for ever.
    let timedOut = false;
    const deadline = setTimeout(
      () => {
        timedOut = true;
        abort.abort();
      },
      this.decodeDeadline(segment.closedAt - segment.startedAt),
    );
    const decodeStartedAt = this.now();
    const durationMs = Math.max(0, segment.closedAt - segment.startedAt);
    const queueWaitMs = Math.max(
      0,
      decodeStartedAt - (this.receivedAt.get(segment) ?? decodeStartedAt),
    );
    const liveDiarizer = this.deps.liveDiarizer;
    // Stage A embedding runs beside the Parakeet decode (ADR-0096). The catch
    // is attached immediately: if Parakeet fails first, the abandoned
    // embedding must never surface as an unhandled rejection.
    const extractPromise = liveDiarizer
      ? liveDiarizer
          .extractForFinal(segment.pcm16, SEGMENT_SAMPLE_RATE, durationMs, abort.signal)
          .catch(() => null)
      : null;
    try {
      const response = await run.port.transcribe(
        encodeWav16(segment.pcm16, SEGMENT_SAMPLE_RATE),
        abort.signal,
      );
      // A result from a generation the supervisor already replaced is not
      // this run's any more: the segment was handed back and will be decoded
      // again, so appending this would say it twice.
      if (run.invalidated || run.generation !== generation) return;
      const decodeMs = Math.max(0, this.now() - decodeStartedAt);
      const stillCurrent =
        this.run === run &&
        segment.sessionId === this.deps.getCurrentSessionId() &&
        segment.engineRunId === run.id;
      if (!stillCurrent) {
        this.settle(run, segment, true);
        return;
      }
      run.consecutiveFailures = 0;
      run.consecutiveTimeouts = 0;
      run.crashRetries.delete(`${segment.channel}:${segment.sequence}`);
      const cutoff = segment.startedAt - DEFAULT_ECHO_FILTER_CONFIG.windowMs;
      run.recentThem = run.recentThem.filter((turn) => turn.t >= cutoff);
      const event = speechFromTranscription(
        {
          channel: segment.channel,
          startedAt: segment.startedAt,
          closedAt: segment.closedAt,
          response,
        },
        run.recentThem,
        {
          // Every score, kept or dropped: the margin real speech keeps above
          // the -0.3 gate is the measurement ADR-0023 asks for before any
          // tuning, and drops alone cannot show it. No text, only its length.
          onScored: (scored) => {
            log("info", "transcription.segmentScored", {
              channel: segment.channel,
              durationMs: segment.closedAt - segment.startedAt,
              chars: scored.chars,
              meanTokenLogProb: scored.meanTokenLogProb ?? null,
              kept: scored.kept,
              reason: scored.reason,
            });
          },
          // The drop itself is the thing to watch while the confidence
          // threshold is calibrated on twelve clips (ADR-0023): a transcript
          // with a hole in it says nothing about why.
          onDropped: (dropped) => {
            log("info", "transcription.segmentDropped", {
              reason: dropped.reason,
              chars: dropped.text.length,
              meanTokenLogProb: dropped.meanTokenLogProb,
            });
          },
          // The Dice score behind every echo verdict (D23's 0.85 threshold),
          // flagged or kept: the margin is what tuning it would need.
          onEchoScored: (scored) => {
            log("info", "transcription.echoScored", {
              isEcho: scored.isEcho,
              similarity: Math.round(scored.similarity * 1000) / 1000,
              words: scored.words,
            });
          },
        },
      );
      if (event) {
        // Only a kept, non-echo turn gets a voice (ADR-0096): echo-flagged mic
        // turns never create or renumber a speaker. The embedding gets one
        // bounded post-Parakeet window; missing it appends without `voiceId`.
        if (!event.echo && liveDiarizer && extractPromise) {
          const elapsedMs = Math.max(0, this.now() - decodeStartedAt);
          const waitBudgetMs = Math.min(
            DIARIZATION_POST_PARAKEET_CAP_MS,
            Math.max(0, DIARIZATION_TOTAL_SOFT_CAP_MS - elapsedMs),
          );
          const embedding = await raceWithTimeout(extractPromise, waitBudgetMs);
          // Currency was checked before `speechFromTranscription`; the await
          // above is a new suspension point, so re-check both the engine
          // generation and the session/run before assigning or appending.
          if (run.invalidated || run.generation !== generation) return;
          const stillCurrentAfterEmbedding =
            this.run === run &&
            segment.sessionId === this.deps.getCurrentSessionId() &&
            segment.engineRunId === run.id &&
            !run.down;
          if (!stillCurrentAfterEmbedding) {
            this.settle(run, segment, true);
            return;
          }
          if (embedding) {
            const voiceId = liveDiarizer.assign(
              segment.channel === "mic" ? "me" : "them",
              embedding,
              durationMs,
            );
            if (voiceId) event.voiceId = voiceId;
          }
        }
        await this.deps.appendAndBroadcast(event);
        this.lastSpeechAt = Math.max(this.lastSpeechAt ?? event.t, event.t);
        if (event.speaker === "them")
          run.recentThem.push({ t: event.t, speaker: "them", text: event.text });
      }
      // Numbers only. `appendedMs` runs from the renderer closing the segment
      // to it being in the log; absent when nothing was appended.
      log("info", "transcription.latency", {
        channel: segment.channel,
        queueWaitMs,
        decodeMs,
        ...(event ? { appendedMs: Math.max(0, this.now() - segment.emittedAt) } : {}),
        ...this.captions.takeStats(segment.channel),
      });
      this.settle(run, segment, false);
    } catch (error) {
      if (run.invalidated || run.down || run.generation !== generation) return;
      // A dead child fails its decode too, often before its exit is seen.
      // That segment is the supervisor's to hand back (once, ADR-0036), not
      // a `decode-failed` drop: the exit watcher normally does it while this
      // waits; if it has not, the generation is lost here.
      if (!timedOut && handle && (await this.childExits(handle))) {
        if (run.invalidated || run.down || run.generation !== generation) return;
        this.loseGeneration(
          run,
          "engine-crashed",
          "The transcription engine stopped unexpectedly during a decode",
        );
        return;
      }
      if (run.invalidated || run.down || run.generation !== generation) return;
      run.consecutiveFailures += 1;
      run.consecutiveTimeouts = timedOut ? run.consecutiveTimeouts + 1 : 0;
      const message = error instanceof Error ? error.message : String(error);
      log("warn", "transcription.segmentFailed", {
        channel: segment.channel,
        sequence: segment.sequence,
        durationMs: segment.closedAt - segment.startedAt,
        consecutiveFailures: run.consecutiveFailures,
        // The engine's own error (a socket close, an abort), never transcript
        // text — logged raw, before the status line makes it friendly.
        cause: timedOut ? "decode-timeout" : message,
      });
      this.settle(run, segment, true);
      this.recordLoss(segment, "segment-failed");
      this.gapForSegment(segment, timedOut ? "decode-timeout" : "decode-failed");
      this.detail = `Transcription failed: ${timedOut ? "decode timed out" : message}`;
      if (run.inFlight?.segment === segment) run.inFlight = null;
      if (run.consecutiveTimeouts >= WEDGE_TIMEOUT_LIMIT) {
        this.loseGeneration(
          run,
          "engine-wedged",
          `${WEDGE_TIMEOUT_LIMIT} decodes timed out in a row`,
        );
        return;
      }
      if (run.consecutiveFailures >= this.failureLimit) {
        this.loseGeneration(
          run,
          "engine-crashed",
          `${this.failureLimit} consecutive transcription failures`,
        );
        return;
      }
    } finally {
      clearTimeout(deadline);
      if (run.generation === generation && run.inFlight?.segment === segment) run.inFlight = null;
      this.emit();
    }
    void this.pump(run);
  }

  private setStatus(status: TranscriptionEngineState["status"]): void {
    this.status = status;
    this.emit();
  }

  private emit(): void {
    this.deps.onStateChanged(this.getState());
  }
}

/** Resolves `null` when `promise` has not settled within `timeoutMs`. */
function raceWithTimeout<T>(promise: Promise<T | null>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/**
 * Takes the next segment to transcribe off `queue`: FIFO, except that a mic
 * segment at the head yields to a queued system segment that started before
 * the mic one closed. The echo filter judges a mic turn against the system
 * turns already known (D23), so the system copy of an overlapping sentence
 * has to be transcribed first (spec 2026-10-13, P11). `speech` events may
 * then land slightly out of audio order across channels, which every reader
 * already tolerates by sorting on `t`.
 */
function nextSegment(queue: SubmittedSegment[]): SubmittedSegment | undefined {
  const head = queue[0];
  if (head?.channel === "mic") {
    const overlapping = queue.findIndex(
      (segment) => segment.channel === "system" && segment.startedAt < head.closedAt,
    );
    if (overlapping > 0) return queue.splice(overlapping, 1)[0];
  }
  return queue.shift();
}

/** The largest PCM16 payload main decodes: a full-length segment and a second of slack. */
export function maxSegmentBytes(maxSegmentSeconds = DEFAULT_VAD_CONFIG.maxSegmentSeconds): number {
  return (maxSegmentSeconds + 1) * SEGMENT_SAMPLE_RATE * 2;
}

type Validation = { ok: true; segment: SubmittedSegment } | { ok: false; reason: string };

/** Spec §2 "Validation on receipt" — trusts nothing from the renderer, even though we wrote it. */
export function validateSegment(candidate: unknown, maxBytes: number): Validation {
  if (typeof candidate !== "object" || candidate === null) {
    return { ok: false, reason: "segment must be an object" };
  }
  const s = candidate as Record<string, unknown>;
  const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
  const isFinite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (typeof s["sessionId"] !== "string" || s["sessionId"].length === 0) {
    return { ok: false, reason: "missing session id" };
  }
  if (typeof s["engineRunId"] !== "string" || s["engineRunId"].length === 0) {
    return { ok: false, reason: "missing engine run id" };
  }
  if (s["channel"] !== "mic" && s["channel"] !== "system") {
    return { ok: false, reason: "unknown channel" };
  }
  if (!isInt(s["sequence"]) || !isInt(s["startSample"]) || !isInt(s["endSample"])) {
    return { ok: false, reason: "sequence and sample indices must be non-negative integers" };
  }
  if (!isFinite(s["startedAt"]) || !isFinite(s["closedAt"]) || !isFinite(s["emittedAt"])) {
    return { ok: false, reason: "timestamps must be finite" };
  }
  if (s["sampleRate"] !== SEGMENT_SAMPLE_RATE) {
    return { ok: false, reason: "sample rate must be 16000" };
  }
  if (!isSegmentEndReason(s["endReason"])) return { ok: false, reason: "unknown end reason" };
  const pcm16 = s["pcm16"];
  if (!(pcm16 instanceof Uint8Array) || pcm16.byteLength === 0) {
    return { ok: false, reason: "pcm16 must be a non-empty Uint8Array" };
  }
  if (pcm16.byteLength % 2 !== 0) return { ok: false, reason: "pcm16 byte length must be even" };
  if (pcm16.byteLength > maxBytes) return { ok: false, reason: "segment too long" };
  const samples = pcm16.byteLength / 2;
  if (s["endSample"] - s["startSample"] !== samples) {
    return { ok: false, reason: "sample range does not match pcm16 length" };
  }
  if (s["startedAt"] > s["closedAt"]) return { ok: false, reason: "startedAt after closedAt" };
  const impliedMs = (samples / SEGMENT_SAMPLE_RATE) * 1000;
  if (Math.abs(s["closedAt"] - s["startedAt"] - impliedMs) > DURATION_TOLERANCE_MS) {
    return { ok: false, reason: "duration does not match samples" };
  }
  return { ok: true, segment: candidate as SubmittedSegment };
}
