import { floatTo16BitPcm } from "@invisible-assistant/overlay-core/audio-math";
import {
  chunkIntoFrames,
  createVadChannel,
  DEFAULT_VAD_CONFIG,
  type VadChannel,
  type VadSegment,
} from "@invisible-assistant/overlay-core/vad";
import {
  audioModeWantsChannel,
  CAPTURE_CHANNELS,
  SEGMENT_SAMPLE_RATE,
  type AudioMode,
  type CaptionPreview,
  type CaptureChannel,
  type CaptureGap,
  type ChannelHealth,
  type CaptureCutoff,
  type CaptureState,
  type DesktopApi,
  type FlushRequest,
  type PermissionStatus,
  type ReplayFixture,
  type SubmittedSegment,
  type SystemAudioStrategy,
} from "@shared/types";
import {
  computeCaptureChannelState,
  describeAcquisitionError,
  isPermissionRefusal,
} from "./capture-state";
// 320 samples — 20 ms at 16 kHz, the frame the worklet emits and the VAD
// consumes. Shared with the worklet itself, which builds frames of exactly
// this size (`frame-size.ts`).
import { FRAME_SAMPLES } from "./frame-size";
import { computeMeterLevel } from "./level-meter";
import { log } from "@renderer/lib/log";
import {
  acquireMicStream,
  isAliasDeviceId,
  listAudioInputs,
  onAudioDeviceChange,
  resolveConcreteInput,
  type AudioInput,
} from "./mic-capture";
import pcmTapWorkletUrl from "./pcm-tap.worklet?worker&url";
import { acquireSystemAudioStream } from "./system-audio-capture";

const ANALYSER_FFT_SIZE = 1024;
/** One worklet frame's span of audio, in ms. */
const FRAME_DURATION_MS = (FRAME_SAMPLES / SEGMENT_SAMPLE_RATE) * 1000;
/** A channel offers its open segment for a live caption at most this often. */
const PREVIEW_INTERVAL_MS = 600;
/** Less open audio than this is not worth decoding yet. */
const PREVIEW_MIN_SAMPLES = (600 / 1000) * SEGMENT_SAMPLE_RATE;

/**
 * Little-endian signed 16-bit PCM bytes → Web-Audio floats, the inverse of
 * `floatTo16BitPcm` for the one place this renderer receives PCM rather than
 * producing it (replay fixtures). Divides by 32768, the same convention
 * `overlay-core`'s own WAV decoder uses, so the full negative range maps
 * inside `[-1, 1]`.
 */
function pcm16ToFloat(pcm16: Uint8Array): Float32Array {
  const view = new DataView(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
  const samples = new Float32Array(Math.floor(pcm16.byteLength / 2));
  for (let i = 0; i < samples.length; i += 1) samples[i] = view.getInt16(i * 2, true) / 32768;
  return samples;
}

export interface CaptureErrors {
  mic: string | null;
  system: string | null;
}

/** The session a capture run submits into. `engineRunId` scopes every sequence and flush reply. */
export interface CaptureSession {
  sessionId: string;
  engineRunId: string;
}

export interface CaptureEngineSnapshot {
  /** `mic`/`system` channel status, computed the same way on every platform (`capture-state.ts`). */
  captureState: CaptureState;
  /** 0..1, published at `meterIntervalMs`. Only meaningful while the corresponding channel is `active`. */
  micLevel: number;
  systemLevel: number;
  isRunning: boolean;
  isStarting: boolean;
  /** The real error from the last acquisition attempt, per channel — never fabricated, cleared on the next attempt. */
  errors: CaptureErrors;
  /** Channels with an open (not yet closed) VAD segment right now. */
  speakingChannels: CaptureChannel[];
  session: CaptureSession | null;
  /** The microphone this run is pinned to; `null` before one was acquired. */
  micDeviceId: string | null;
  /** The display system audio is captured from; `null` is the primary display. */
  captureDisplayId: string | null;
  /**
   * The person muted the microphone from the rail. Its stream stays open (no
   * re-acquisition, no new permission prompt on unmute) but its tracks are
   * disabled and the voice detector is fed silence, so nothing said reaches
   * the transcript. Outlives a Pause/Resume; the session window resets it
   * when the session ends.
   */
  micMuted: boolean;
}

export interface StartCaptureOptions {
  audioMode: AudioMode;
  captureDisplayId: string | null;
  session: CaptureSession | null;
  /**
   * The microphone to capture, by device id; `null` or absent takes the
   * system default at start. Either way capture then stays on that device
   * for the run, and warns when it disappears (owner decision, 2026-10-13).
   */
  micDeviceId?: string | null;
}

/**
 * Input liveness timings (spec 2026-10-13 §4.3). Events alone are not
 * reliable across devices and sleep, so a frame-arrival watchdog is the
 * backstop that makes "audio is flowing" a measured fact.
 */
export interface LivenessTimings {
  watchdogIntervalMs: number;
  /** A wanted channel with no frame for this long has stalled. */
  frameStallMs: number;
  /** A track muted for this long reads `silent`. */
  mutedSilentMs: number;
  /** Exact-zero microphone frames for this long read `silent`: a real microphone never produces them. */
  digitalSilenceMs: number;
  /** How long a stalled context gets to resume before the whole run is rebuilt. */
  resumeTimeoutMs: number;
  /** Waits between re-acquisition attempts for a lost input; the last repeats. */
  reacquireBackoffMs: readonly number[];
}

export const DEFAULT_LIVENESS: LivenessTimings = {
  watchdogIntervalMs: 1_000,
  frameStallMs: 2_000,
  mutedSilentMs: 2_000,
  digitalSilenceMs: 10_000,
  resumeTimeoutMs: 2_000,
  reacquireBackoffMs: [500, 2_000, 5_000, 10_000],
};

export interface CaptureEngineDeps {
  api: DesktopApi;
  createAudioContext: () => AudioContext;
  loadWorklet: (context: AudioContext) => Promise<void>;
  createTap: (
    context: AudioContext,
    stream: MediaStream,
    /** `contextTime` is the `AudioContext` clock the worklet stamped the frame with (seconds); absent only if a tap cannot supply one. */
    onFrame: (frame: Float32Array, contextTime?: number) => void,
  ) => { disconnect(): void };
  acquireMic: (deviceId: string | null) => Promise<MediaStream>;
  /**
   * The concrete audio inputs the OS lists now (no `default` alias) — how a
   * vanished microphone is told from a quiet one, and how an alias the track
   * reports is resolved to the device behind it. The picker reads the same list.
   */
  listAudioInputs: () => Promise<AudioInput[]>;
  /** `navigator.mediaDevices`' `devicechange`. Returns the unsubscribe. */
  onDeviceChange: (listener: () => void) => () => void;
  liveness: LivenessTimings;
  acquireSystem: (strategy: SystemAudioStrategy, sourceId: string | null) => Promise<MediaStream>;
  now: () => number;
  meterIntervalMs: number;
  /**
   * How often a running capture re-sends its report even when nothing
   * changed. Main treats a report older than 3 s as a dead capture owner
   * (ADR-0035), so this must stay well under that.
   */
  heartbeatMs: number;
}

/**
 * A second consumer of the audio the voice detector hears: the call recorder
 * (`features/recording/`). Called once per 20 ms frame, after the voice
 * detector took it, with the frame's start on the same epoch clock speech
 * onsets are stamped on (`clockOriginMs + frameIndex * 20`, see `submit`).
 *
 * A muted microphone delivers silent frames (what the voice detector is fed);
 * a stopped engine (Pause) delivers none. `frame` may be a buffer the engine
 * reuses: copy it to keep it past the call. A listener that throws is
 * ignored, so it can never take the transcript's audio path down with it.
 */
export type CaptureFrameListener = (
  channel: CaptureChannel,
  frame: Float32Array,
  frameEpochMs: number,
) => void;

export interface CaptureEngine {
  getSnapshot(): CaptureEngineSnapshot;
  subscribe(listener: () => void): () => void;
  start(options: StartCaptureOptions): Promise<void>;
  /**
   * Tears the run down at once. With `flush: true` (Pause, Stop) every open
   * segment is closed through its last frame and submitted first, and the
   * promise resolves once main acknowledged those submissions; without it
   * (a restart, a superseded start) the open segment is discarded.
   */
  stop(options?: { flush?: boolean }): Promise<void>;
  /** Frozen at Ask activation: last received frame index per channel + wall clock. */
  markCutoff(): CaptureCutoff;
  /** Closes open audio through the cutoff on each channel and submits it; resolves with the last submitted sequence per channel after the submissions were acknowledged. */
  flush(cutoff: CaptureCutoff | null): Promise<Record<CaptureChannel, number | null>>;
  /** Re-reads the platform inputs `captureState` depends on: the OS permission status and this platform's system-audio strategy. */
  refreshPermissions(): Promise<void>;
  /**
   * Moves the microphone to `deviceId` mid-session (the session toolbar's
   * source picker): the open segment is kept, sequences continue, and the
   * new device is the one capture stays on from then on. `false`, with the
   * old microphone untouched, when the new one cannot be opened. While
   * capture is stopped the choice applies to the next start.
   */
  switchMic(deviceId: string | null): Promise<boolean>;
  /** The same for the display system audio is captured from. */
  switchDisplay(displayId: string | null): Promise<boolean>;
  /**
   * Mutes or unmutes the microphone without touching its stream (the rail's
   * Mute button). Muting closes and submits what was being said first, so
   * the words just before it are still transcribed; main is told the channel
   * is `muted`, which health counts as not wanted rather than silent or lost.
   * Applies to the current microphone rig and to any rig built later in the
   * run (a switch, a re-acquisition, a Resume).
   */
  setMicMuted(muted: boolean): void;
  /**
   * Turns live-caption previews on or off, mid-call included (the
   * `liveCaptions` setting). While on, each channel's open segment is offered
   * to main as it grows; off, nothing is sent. The segments submitted for the
   * transcript are the same either way.
   */
  setLiveCaptions(enabled: boolean): void;
  /** Adds a frame listener (`CaptureFrameListener`); returns its removal. */
  onFrame(listener: CaptureFrameListener): () => void;
}

interface ChannelRig {
  channel: CaptureChannel;
  stream: MediaStream;
  analyser: AnalyserNode;
  // `AnalyserNode.getFloatTimeDomainData` requires a plain-`ArrayBuffer`-backed
  // Float32Array specifically (TypeScript's DOM lib types, not just any
  // ArrayBufferLike) — spelled out explicitly rather than left to inference.
  buffer: Float32Array<ArrayBuffer>;
  tap: { disconnect(): void };
  vad: VadChannel;
  sequence: number;
  lastSubmitted: number | null;
  /** `deps.now()` at the last preview, `null` before the first. */
  lastPreviewAt: number | null;
  /** The last frame index a preview included: none is sent again without new audio. */
  lastPreviewEndFrame: number;
  /**
   * Submissions handed to main but not yet acknowledged. `flush()` waits on
   * these as well as on what it closes itself — audio that closed moments
   * before an Ask is still pre-cutoff audio, and answering "nothing on this
   * channel" while it is mid-IPC would be a lie.
   */
  pending: Set<Promise<void>>;
  /**
   * Epoch ms at which *this channel's* frame index 0 started — audio time is
   * sample positions counted forward from here.
   *
   * `null` until the channel's first frame arrives, because that frame is what
   * anchors it: on the shared `AudioContext` epoch (the wall clock of the
   * context's `currentTime === 0`) plus the context time the frame itself
   * carries. Each channel's frame 0 happens at a different wall time — the
   * microphone tap delivers as soon as its source is connected, the system tap
   * only after `getScreenSource`/`getDisplayMedia` resolve — so a single
   * per-run origin shared by both stamps the same acoustic instant differently
   * on each, by the system-acquisition time, and stamps both early by the
   * whole acquisition path. Anchoring per channel on one monotonic context
   * clock makes the two comparable *and* absolute: comparable enough for D23's
   * backward-looking echo window, absolute enough for the Ask's epoch cutoff
   * and for ordering against `screen`/`ask` events stamped with `Date.now()`.
   *
   * The replay path has no `AudioContext` and needs none — see `startReplay`.
   */
  clockOriginMs: number | null;
  /** `deps.now()` at the last frame — the watchdog's input, and where a lost input's gap begins. */
  lastFrameAt: number | null;
  /** When this rig was built; the watchdog's reference until the first frame arrives. */
  builtAt: number;
  /** When the current run of exact-zero frames began (microphone only). */
  zeroSince: number | null;
  digitalSilence: boolean;
  /** A muted track (`mute` without `unmute`) for longer than `mutedSilentMs`. */
  muted: boolean;
  mutedTimer: ReturnType<typeof setTimeout> | null;
  /** The device this rig captures, from its track's settings. */
  deviceId: string | null;
  /** Removes the track listeners this rig installed. */
  detach: () => void;
  /**
   * Set on a rig that replaces a lost or stalled one: where the hole in this
   * channel's audio began. Its first frame closes the hole and reports it as
   * a transcript gap (ADR-0037).
   */
  gapStart: { at: number; reason: CaptureGap["reason"] } | null;
}

/** A wanted channel whose input died, waiting to be re-acquired. */
interface LostChannel {
  /** Epoch ms of the channel's last frame — where its gap begins. */
  since: number;
  attempt: number;
  timer: ReturnType<typeof setTimeout> | null;
}

function isExactZero(frame: Float32Array): boolean {
  for (let i = 0; i < frame.length; i += 1) if (frame[i] !== 0) return false;
  return true;
}

let cachedSilentFrame = new Float32Array(FRAME_SAMPLES);
/** An all-zero frame of `length` samples — what a muted microphone feeds its voice detector, 50 times a second, without allocating each time. */
function silentFrame(length: number): Float32Array {
  if (cachedSilentFrame.length !== length) cachedSilentFrame = new Float32Array(length);
  return cachedSilentFrame;
}

const DEFAULT_DEPS: CaptureEngineDeps = {
  // Resolved lazily through `window.api` (see `resolveApi` below): this module
  // constructs its singleton at import time, before a test's fake bridge — or
  // the real preload bridge — has necessarily been installed.
  api: undefined as unknown as DesktopApi,
  createAudioContext: () => new AudioContext({ sampleRate: SEGMENT_SAMPLE_RATE }),
  loadWorklet: (context) => context.audioWorklet.addModule(pcmTapWorkletUrl),
  createTap: (context, stream, onFrame) => {
    const node = new AudioWorkletNode(context, "pcm-tap", {
      numberOfInputs: 1,
      numberOfOutputs: 0,
    });
    context.createMediaStreamSource(stream).connect(node);
    node.port.onmessage = (event: MessageEvent<{ samples: Float32Array; contextTime: number }>) =>
      onFrame(event.data.samples, event.data.contextTime);
    return {
      disconnect: () => {
        node.port.onmessage = null;
        node.disconnect();
      },
    };
  },
  acquireMic: acquireMicStream,
  listAudioInputs,
  onDeviceChange: onAudioDeviceChange,
  liveness: DEFAULT_LIVENESS,
  acquireSystem: acquireSystemAudioStream,
  now: Date.now,
  /**
   * How often level readings are read from the analyser and published — not
   * on every audio callback. `general-knowledge/desktop/media-pipeline.md`'s
   * own established pattern for this workspace's other Electron apps is "the
   * heavy pipeline lives outside React, throttled state into it"; 10 Hz is
   * plainly enough for a level meter a human is watching.
   */
  meterIntervalMs: 100,
  heartbeatMs: 1_000,
};

/**
 * The capture pipeline outside React (spec §9, `media-pipeline.md`'s store
 * pattern): a module singleton that survives tab switches and remounts, owns
 * the streams, the worklet taps and one VAD per channel, and is the only
 * thing that ever calls `transcription.submitSegment`. `useCapture` is a thin
 * `useSyncExternalStore` binding over it.
 *
 * "Two independent channels, each with its own failure handling"
 * (`09-reimplementation-reference.md` §2) is structural here: `start()`
 * attempts the microphone and system audio acquisition independently, in an
 * isolated try/catch each, so a failure on one channel (e.g. a denied
 * microphone) never prevents or masks the other succeeding.
 *
 * `createCaptureEngine` exists as a test seam; production code uses the
 * `captureEngine` singleton exported at the bottom of this file.
 */
export function createCaptureEngine(overrides: Partial<CaptureEngineDeps> = {}): CaptureEngine {
  const deps: CaptureEngineDeps = { ...DEFAULT_DEPS, ...overrides };
  const resolveApi = (): DesktopApi => overrides.api ?? window.api;

  const listeners = new Set<() => void>();
  const frameListeners = new Set<CaptureFrameListener>();
  let snapshot: CaptureEngineSnapshot = {
    captureState: { mic: "available", system: "available" },
    micLevel: 0,
    systemLevel: 0,
    isRunning: false,
    isStarting: false,
    errors: { mic: null, system: null },
    speakingChannels: [],
    session: null,
    micDeviceId: null,
    captureDisplayId: null,
    micMuted: false,
  };
  let permissionStatus: PermissionStatus | null = null;
  let strategy: SystemAudioStrategy = "unavailable";
  let context: AudioContext | null = null;
  const rigs: Partial<Record<CaptureChannel, ChannelRig>> = {};
  let liveCaptions = false;
  let meterTimer: ReturnType<typeof setInterval> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  /** One pacing timer per replayed fixture (test/benchmark only) — released by `stop()` like every other run-owned resource. */
  let replayTimers: ReturnType<typeof setInterval>[] = [];
  // "The attempt is the truth" (ADR-0011): a real `NotAllowedError` from the
  // last acquisition marks that channel denied in the meter, whatever the OS
  // pre-check said. Re-tested, never remembered: cleared by the next `start()`.
  let refused: Record<CaptureChannel, boolean> = { mic: false, system: false };
  let wanted: Record<CaptureChannel, boolean> = { mic: false, system: false };
  let unsubscribeFlush: (() => void) | null = null;
  let unsubscribePower: (() => void) | null = null;
  let unsubscribeDevices: (() => void) | null = null;
  let watchdogTimer: ReturnType<typeof setInterval> | null = null;
  /** Armed when the context stops rendering; the run is rebuilt if it has not resumed by then. */
  let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
  /** Wall clock of the committed run's `AudioContext` at `currentTime === 0` — re-acquired rigs anchor on it too. */
  let runContextEpochMs = 0;
  /** The options the committed run started with, so it can be rebuilt as it was. */
  let lastStart: StartCaptureOptions | null = null;
  /** The microphone this run stays on (owner decision): the one asked for, else the one the first acquisition got. */
  let pinnedMicId: string | null = null;
  /** The engine run `pinnedMicId` was chosen for: a Resume in the same run keeps the device. */
  let pinnedForRun: string | null = null;
  const lost: Partial<Record<CaptureChannel, LostChannel>> = {};
  /** Holes found in this run's audio, sent with the next report (ADR-0037). */
  let pendingGaps: CaptureGap[] = [];
  /** Where each channel's audio stopped before a rebuild — the new rigs' gap starts. */
  let rebuildGapStarts: Partial<Record<CaptureChannel, number>> = {};
  /**
   * Sequences continue across rebuilds and Pause/Resume within one engine
   * run. Main refuses a sequence it has already seen as a duplicate, so a
   * new rig starting again at 0 for the same run would be silently ignored
   * until it passed the old count.
   */
  let sequenceCarry: { engineRunId: string | null } & Record<CaptureChannel, number> = {
    engineRunId: null,
    mic: 0,
    system: 0,
  };
  /**
   * Identifies the current start attempt. `stop()` and every later `start()`
   * bump it, so a start still sitting on one of its awaits knows it has been
   * superseded and must release what it acquired instead of overwriting the
   * newer run's rigs, meter timer and flush subscription.
   */
  let runToken = 0;

  // ---------------------------------------------------------------- snapshot

  const publish = (patch: Partial<CaptureEngineSnapshot>): void => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };

  const recompute = (): void => {
    publish({
      captureState: {
        mic: computeCaptureChannelState({
          supported: true,
          permission: refused.mic ? "denied" : (permissionStatus?.microphone ?? "not-determined"),
          requested: snapshot.isRunning && wanted.mic,
          acquired: rigs.mic !== undefined,
        }),
        system: computeCaptureChannelState({
          supported: strategy !== "unavailable",
          permission: refused.system ? "denied" : (permissionStatus?.screen ?? "not-determined"),
          requested: snapshot.isRunning && wanted.system,
          acquired: rigs.system !== undefined,
        }),
      },
    });
  };

  /**
   * Each channel as this run sees it, for main's health state: not wanted,
   * refused, delivering (a rig exists), failed (an error and no rig), or still
   * being acquired.
   */
  const channelHealth = (): Record<CaptureChannel, ChannelHealth> => {
    const one = (channel: CaptureChannel): ChannelHealth => {
      if (!wanted[channel]) return "off";
      if (refused[channel]) return "denied";
      // Muted outranks lost: a microphone the person switched off is not an
      // input to worry about until they switch it back on.
      if (channel === "mic" && snapshot.micMuted) return "muted";
      if (lost[channel]) return "lost";
      const rig = rigs[channel];
      if (rig) return rig.digitalSilence || rig.muted ? "silent" : "live";
      if (snapshot.errors[channel]) return "lost";
      return "wanted";
    };
    return { mic: one("mic"), system: one("system") };
  };

  const reportCaptureState = (): void => {
    const session = snapshot.session;
    if (!session) return;
    void resolveApi().transcription.reportCaptureState({
      sessionId: session.sessionId,
      engineRunId: session.engineRunId,
      speakingChannels: snapshot.speakingChannels,
      captureErrors: snapshot.errors,
      running: snapshot.isRunning,
      channels: channelHealth(),
      lastFrameAt: {
        mic: rigs.mic?.lastFrameAt ?? lost.mic?.since ?? null,
        system: rigs.system?.lastFrameAt ?? lost.system?.since ?? null,
      },
      ...(pendingGaps.length > 0 ? { gaps: pendingGaps } : {}),
    });
    pendingGaps = [];
  };

  const startHeartbeat = (): void => {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(reportCaptureState, deps.heartbeatMs);
  };

  /**
   * Disables or re-enables a microphone rig's tracks to match `micMuted`. A
   * disabled track delivers exact zeros downstream (meter and tap alike), so
   * nothing said while muted is even metered; the device itself stays open.
   */
  const applyMicMute = (rig: ChannelRig | undefined): void => {
    if (!rig || rig.channel !== "mic") return;
    for (const track of rig.stream.getAudioTracks?.() ?? []) track.enabled = !snapshot.micMuted;
  };

  const setSpeaking = (channel: CaptureChannel, speaking: boolean): void => {
    const current = new Set(snapshot.speakingChannels);
    if (speaking) current.add(channel);
    else current.delete(channel);
    const next = CAPTURE_CHANNELS.filter((c) => current.has(c));
    if (next.join() === snapshot.speakingChannels.join()) return;
    publish({ speakingChannels: next });
    reportCaptureState();
  };

  // ------------------------------------------------------------------ submit

  /**
   * Where a run of frames sits in audio time. Times come from sample positions
   * counted forward from this channel's clock origin — never from a
   * `Date.now()` taken when the audio was *detected*, which is always late by
   * the silence-confirmation window. The origin was anchored by this rig's
   * first frame, and audio exists only because frames arrived, so it is a
   * number by the time anything is sent; the fallback only keeps the
   * arithmetic total.
   */
  const audioSpan = (
    rig: ChannelRig,
    startFrameIndex: number,
    endFrameIndex: number,
  ): { startSample: number; endSample: number; startedAt: number; endedAt: number } => {
    const startSample = startFrameIndex * FRAME_SAMPLES;
    const endSample = (endFrameIndex + 1) * FRAME_SAMPLES;
    const clockOriginMs = rig.clockOriginMs ?? deps.now();
    return {
      startSample,
      endSample,
      startedAt: Math.round(clockOriginMs + (startSample / SEGMENT_SAMPLE_RATE) * 1000),
      endedAt: Math.round(clockOriginMs + (endSample / SEGMENT_SAMPLE_RATE) * 1000),
    };
  };

  const submit = async (rig: ChannelRig, segment: VadSegment): Promise<void> => {
    const session = snapshot.session;
    // Without a session there is nowhere to submit to: frames still drive the
    // meters and the VAD, they are simply never sent.
    if (!session) return;

    const { startSample, endSample, startedAt, endedAt } = audioSpan(
      rig,
      segment.startFrameIndex,
      segment.endFrameIndex,
    );
    const samples = new Float32Array(segment.frames.length * FRAME_SAMPLES);
    segment.frames.forEach((frame, i) => samples.set(frame, i * FRAME_SAMPLES));

    const sequence = rig.sequence;
    rig.sequence += 1;
    const submitted: SubmittedSegment = {
      sessionId: session.sessionId,
      engineRunId: session.engineRunId,
      channel: rig.channel,
      sequence,
      startSample,
      endSample,
      startedAt,
      closedAt: endedAt,
      emittedAt: deps.now(),
      endReason: segment.endReason,
      sampleRate: SEGMENT_SAMPLE_RATE,
      pcm16: floatTo16BitPcm(samples),
    };

    const result = await resolveApi().transcription.submitSegment(submitted);
    // Acknowledgements can arrive out of order; `lastSubmitted` is a
    // high-water mark, so a late ack for an earlier segment must never walk it
    // backwards and make main re-wait for audio it already has.
    if (result.accepted && (rig.lastSubmitted === null || sequence > rig.lastSubmitted)) {
      rig.lastSubmitted = sequence;
    }
  };

  /** Submits and registers the promise on the rig, so `flush()` can wait for it. */
  const submitTracked = (rig: ChannelRig, segment: VadSegment): Promise<void> => {
    const inFlight: Promise<void> = submit(rig, segment).finally(() => {
      rig.pending.delete(inFlight);
    });
    rig.pending.add(inFlight);
    return inFlight;
  };

  // -------------------------------------------------------------------- rigs

  /** Where a new rig's sequences start: after the last one this engine run used. */
  const startSequence = (channel: CaptureChannel, engineRunId: string | null): number =>
    engineRunId !== null && sequenceCarry.engineRunId === engineRunId ? sequenceCarry[channel] : 0;

  /** Remembers how far a retiring rig's sequences got, for the next rig of the same run. */
  const carrySequence = (rig: ChannelRig, engineRunId: string | null): void => {
    if (engineRunId === null) return;
    if (sequenceCarry.engineRunId !== engineRunId) {
      sequenceCarry = { engineRunId, mic: 0, system: 0 };
    }
    sequenceCarry[rig.channel] = Math.max(sequenceCarry[rig.channel], rig.sequence);
  };

  /**
   * Hands the frame the voice detector just took to every frame listener,
   * stamped on the clock `submit` uses for speech onsets. Synchronous and
   * guarded: a listener's failure is swallowed here, never seen by the VAD.
   */
  const teeFrame = (rig: ChannelRig, frame: Float32Array): void => {
    if (frameListeners.size === 0 || rig.clockOriginMs === null) return;
    const frameEpochMs = rig.clockOriginMs + rig.vad.lastFrameIndex() * FRAME_DURATION_MS;
    for (const listener of frameListeners) {
      try {
        listener(rig.channel, frame, frameEpochMs);
      } catch {
        // The recorder reports its own failures; the transcript keeps going.
      }
    }
  };

  /**
   * Offers the open segment for a live caption when it is due. Fire and
   * forget: a refused or failed preview touches nothing — no gap, no capture
   * state, and never the segment that will be submitted when this one closes.
   */
  const offerPreview = (rig: ChannelRig): void => {
    const session = snapshot.session;
    if (!liveCaptions || !session) return;
    if (rig.channel === "mic" && snapshot.micMuted) return;
    const now = deps.now();
    if (rig.lastPreviewAt !== null && now - rig.lastPreviewAt < PREVIEW_INTERVAL_MS) return;
    // `snapshot()` copies the open audio, so it is asked only once one is due.
    const open = rig.vad.snapshot();
    if (!open || open.samples.length < PREVIEW_MIN_SAMPLES) return;
    if (open.endFrameIndex <= rig.lastPreviewEndFrame) return;
    rig.lastPreviewAt = now;
    rig.lastPreviewEndFrame = open.endFrameIndex;

    const { startedAt, endedAt } = audioSpan(rig, open.startFrameIndex, open.endFrameIndex);
    const preview: CaptionPreview = {
      sessionId: session.sessionId,
      engineRunId: session.engineRunId,
      channel: rig.channel,
      // Not consumed: it is the number this segment's final will carry.
      sequence: rig.sequence,
      startedAt,
      endedAt,
      pcm16: floatTo16BitPcm(open.samples),
    };
    void resolveApi()
      .transcription.submitPreview(preview)
      .catch(() => {});
  };

  /**
   * What follows every frame the voice detector took, live and replayed alike:
   * the frame listeners, the speaking state, the closed segment's submission
   * and the open one's preview.
   */
  const afterVadFrame = (rig: ChannelRig, frame: Float32Array, closed: VadSegment | null): void => {
    teeFrame(rig, frame);
    // Spec §7's "open audio" is the VAD's own segment state — asked for, not
    // re-derived here, so the two can never disagree about an unconfirmed
    // onset or a mid-utterance max-length cut.
    setSpeaking(rig.channel, rig.vad.isSpeaking());
    // A submission that fails is main's to report; it must not take the
    // audio path down with it. `flush()` still observes it via `rig.pending`.
    if (closed) void submitTracked(rig, closed).catch(() => {});
    offerPreview(rig);
  };

  const buildRig = async (
    ctx: AudioContext,
    channel: CaptureChannel,
    stream: MediaStream,
    /** Wall clock of this run's `AudioContext` at `currentTime === 0` (`start()`). */
    contextEpochMs: number,
    engineRunId: string | null = null,
  ): Promise<ChannelRig> => {
    const analyser = ctx.createAnalyser();
    analyser.fftSize = ANALYSER_FFT_SIZE;
    ctx.createMediaStreamSource(stream).connect(analyser);

    const rig: ChannelRig = {
      channel,
      stream,
      analyser,
      buffer: new Float32Array(analyser.fftSize),
      tap: { disconnect: () => {} },
      vad: createVadChannel(channel),
      sequence: startSequence(channel, engineRunId),
      lastSubmitted: null,
      lastPreviewAt: null,
      lastPreviewEndFrame: -1,
      pending: new Set(),
      clockOriginMs: null,
      lastFrameAt: null,
      builtAt: deps.now(),
      zeroSince: null,
      digitalSilence: false,
      muted: false,
      mutedTimer: null,
      deviceId: null,
      detach: () => {},
      gapStart: null,
    };

    // The track says when its source is gone for good (`ended`) or not
    // delivering for now (`mute`). Neither is relied on alone — the watchdog
    // is the backstop — but both are faster than it when they fire.
    const track = stream.getAudioTracks?.()[0];
    if (track) {
      // An alias (`default`) is never a device: `resolveMicPin` finds the
      // real one behind it once the rig exists.
      const reported = track.getSettings?.().deviceId ?? null;
      rig.deviceId = isAliasDeviceId(reported) ? null : reported;
      const onEnded = (): void => {
        if (rigs[channel] === rig) loseChannel(channel, "ended");
      };
      const onMute = (): void => {
        if (rig.mutedTimer) clearTimeout(rig.mutedTimer);
        rig.mutedTimer = setTimeout(() => {
          rig.mutedTimer = null;
          if (rigs[channel] !== rig || rig.muted) return;
          rig.muted = true;
          reportCaptureState();
        }, deps.liveness.mutedSilentMs);
      };
      const onUnmute = (): void => {
        if (rig.mutedTimer) clearTimeout(rig.mutedTimer);
        rig.mutedTimer = null;
        if (!rig.muted) return;
        rig.muted = false;
        reportCaptureState();
      };
      track.addEventListener?.("ended", onEnded);
      track.addEventListener?.("mute", onMute);
      track.addEventListener?.("unmute", onUnmute);
      rig.detach = () => {
        track.removeEventListener?.("ended", onEnded);
        track.removeEventListener?.("mute", onMute);
        track.removeEventListener?.("unmute", onUnmute);
        if (rig.mutedTimer) clearTimeout(rig.mutedTimer);
      };
    }

    rig.tap = deps.createTap(ctx, stream, (frame, contextTime) => {
      const now = deps.now();
      // A hole in this channel's audio ends with this frame: after a lost
      // input or a rebuild (`gapStart`), or after frames simply stopped
      // arriving for longer than a stall and then came back.
      const holeStart =
        rig.gapStart?.at ??
        (rig.lastFrameAt !== null && now - rig.lastFrameAt > deps.liveness.frameStallMs
          ? rig.lastFrameAt
          : null);
      if (holeStart !== null && rig.gapStart === null && rig.clockOriginMs !== null) {
        // Frames stopped on this same rig and came back. Sample positions do
        // not advance through a hole, so the clock origin is moved forward by
        // the hole's length: this frame is stamped when it was captured, not
        // as if it followed the last one directly. What was open is closed
        // first, on the old origin it was captured under.
        const expectedStartMs =
          rig.clockOriginMs + (rig.vad.lastFrameIndex() + 1) * FRAME_DURATION_MS;
        const shiftMs = now - FRAME_DURATION_MS - expectedStartMs;
        if (shiftMs > 0) {
          flushRig(rig);
          rig.clockOriginMs += shiftMs;
        }
      }
      if (holeStart !== null) {
        pendingGaps.push({
          channel,
          startMs: holeStart,
          endMs: now,
          reason: rig.gapStart?.reason ?? "context-stalled",
        });
        rig.gapStart = null;
        rig.lastFrameAt = now;
        reportCaptureState();
      }
      rig.lastFrameAt = now;
      // A muted microphone is fed silence in place of its audio: the frame
      // index keeps advancing, so the clock origin stays right and the words
      // after an unmute are stamped when they were said, and the voice
      // detector sees nothing to segment. The zeros are not read as a dead
      // microphone either — they are the mute, not the device.
      const muted = channel === "mic" && snapshot.micMuted;
      // Exact zeros: what a dead or disconnected microphone delivers. Quiet is
      // not silence — a real microphone always carries some noise.
      if (channel === "mic" && muted) {
        rig.zeroSince = null;
      } else if (channel === "mic") {
        if (isExactZero(frame)) {
          rig.zeroSince ??= now;
          if (!rig.digitalSilence && now - rig.zeroSince >= deps.liveness.digitalSilenceMs) {
            rig.digitalSilence = true;
            reportCaptureState();
          }
        } else {
          rig.zeroSince = null;
          if (rig.digitalSilence) {
            rig.digitalSilence = false;
            reportCaptureState();
          }
        }
      }
      // Anchored by this channel's *first* frame, at the context time that
      // frame carries: `startedAt = clockOriginMs + startSample / 16` then
      // holds for every later frame of this channel. A tap that could not
      // stamp its frame falls back to the context clock read here, on receipt
      // — late by the trip through the message port, but still the same
      // monotonic clock the other channel is anchored on.
      rig.clockOriginMs ??= contextEpochMs + (contextTime ?? ctx.currentTime) * 1000;
      const fed = muted ? silentFrame(frame.length) : frame;
      afterVadFrame(rig, fed, rig.vad.pushFrame(fed));
    });
    // A rig built while muted (a switch, a re-acquisition, a Resume) comes up muted.
    applyMicMute(rig);
    return rig;
  };

  const teardownRig = (rig: ChannelRig | undefined): void => {
    if (!rig) return;
    rig.detach();
    carrySequence(rig, snapshot.session?.engineRunId ?? null);
    rig.tap.disconnect();
    for (const track of rig.stream.getTracks()) track.stop();
    rig.analyser.disconnect();
  };

  /**
   * The device a microphone rig really captures. Chromium can report the
   * `default` alias as the track's device; pinning that would follow the OS
   * default — the one thing capture must not do (owner decision 2026-10-13).
   * The alias is resolved to the concrete input behind it, and when that
   * cannot be told, nothing is pinned rather than the alias.
   */
  const resolveMicPin = async (rig: ChannelRig): Promise<void> => {
    if (rig.deviceId !== null) return;
    const track = rig.stream.getAudioTracks?.()[0];
    if (!track) return;
    const settings = track.getSettings?.() ?? {};
    let inputs: AudioInput[] = [];
    try {
      inputs = await deps.listAudioInputs();
    } catch {
      // Unresolvable, handled below like any other miss.
    }
    rig.deviceId = resolveConcreteInput(
      { groupId: settings.groupId ?? null, label: track.label ?? null },
      inputs,
    );
    if (rig.deviceId === null) {
      log("warn", "capture.micPinUnresolved", {
        reportedDeviceId: settings.deviceId ?? null,
        inputs: inputs.length,
      });
    }
  };

  /**
   * Holes still open when the run ends: a lost input that never came back,
   * or a replacement rig that never delivered its first frame. Without this
   * they would end with the run and never reach the transcript (ADR-0037).
   */
  const recordUnclosedGaps = (): void => {
    const now = deps.now();
    for (const channel of CAPTURE_CHANNELS) {
      const entry = lost[channel];
      if (entry) {
        pendingGaps.push({ channel, startMs: entry.since, endMs: now, reason: "input-lost" });
      }
      const rig = rigs[channel];
      if (rig?.gapStart) {
        pendingGaps.push({
          channel,
          startMs: rig.gapStart.at,
          endMs: now,
          reason: rig.gapStart.reason,
        });
        rig.gapStart = null;
      }
    }
  };

  // --------------------------------------------------------------- liveness

  /** Closes a channel's open segment through its last frame and submits it. */
  const flushRig = (rig: ChannelRig): void => {
    const closed = rig.vad.flush(rig.vad.lastFrameIndex());
    if (closed) void submitTracked(rig, closed).catch(() => {});
    setSpeaking(rig.channel, rig.vad.isSpeaking());
  };

  const flushAll = (): void => {
    for (const channel of CAPTURE_CHANNELS) {
      const rig = rigs[channel];
      if (rig) flushRig(rig);
    }
  };

  /**
   * A wanted channel's input died: its open speech is kept (flushed and
   * submitted), the rig is released, and the channel is re-acquired with
   * backoff — on the same device, never on whatever the default is now.
   */
  const loseChannel = (channel: CaptureChannel, cause: string): void => {
    const rig = rigs[channel];
    if (!rig || lost[channel]) return;
    flushRig(rig);
    delete rigs[channel];
    teardownRig(rig);
    lost[channel] = { since: rig.lastFrameAt ?? deps.now(), attempt: 0, timer: null };
    log("warn", "capture.inputLost", { channel, cause });
    recompute();
    reportCaptureState();
    scheduleReacquire(channel);
  };

  const scheduleReacquire = (channel: CaptureChannel, immediately = false): void => {
    const entry = lost[channel];
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    const backoff = deps.liveness.reacquireBackoffMs;
    const delay = immediately
      ? 0
      : (backoff[Math.min(entry.attempt, backoff.length - 1)] ?? 10_000);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      void reacquire(channel);
    }, delay);
  };

  /** One attempt to bring a lost channel back on the run's own context. */
  const reacquire = async (channel: CaptureChannel): Promise<void> => {
    const entry = lost[channel];
    const ctx = context;
    const token = runToken;
    if (!entry || !ctx || !snapshot.isRunning) return;
    try {
      let stream: MediaStream;
      if (channel === "mic") {
        stream = await deps.acquireMic(pinnedMicId);
      } else {
        let sourceId: string | null = null;
        if (strategy === "desktop-capturer-legacy") {
          // The display it was captured from may be the one that was
          // unplugged: the primary display is the fallback, as windows do.
          const source =
            (await resolveApi().capture.getScreenSource(lastStart?.captureDisplayId ?? null)) ??
            (await resolveApi().capture.getScreenSource(null));
          sourceId = source?.id ?? null;
        }
        stream = await deps.acquireSystem(strategy, sourceId);
      }
      if (token !== runToken || lost[channel] !== entry || context !== ctx) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      const rig = await buildRig(
        ctx,
        channel,
        stream,
        runContextEpochMs,
        snapshot.session?.engineRunId ?? null,
      );
      rig.gapStart = { at: entry.since, reason: "input-lost" };
      delete lost[channel];
      rigs[channel] = rig;
      if (snapshot.errors[channel] !== null) {
        publish({ errors: { ...snapshot.errors, [channel]: null } });
      }
      recompute();
      reportCaptureState();
    } catch {
      if (lost[channel] !== entry) return;
      entry.attempt += 1;
      scheduleReacquire(channel);
    }
  };

  /** Devices changed: a vanished pinned microphone is lost; a returning one is picked up at once. */
  const onDevicesChanged = async (): Promise<void> => {
    if (!snapshot.isRunning || !wanted.mic || pinnedMicId === null) return;
    let inputs: AudioInput[];
    try {
      inputs = await deps.listAudioInputs();
    } catch {
      return;
    }
    const present = inputs.some((input) => input.deviceId === pinnedMicId);
    if (!present && rigs.mic) loseChannel("mic", "device-removed");
    else if (present && lost.mic) scheduleReacquire("mic", true);
  };

  /**
   * The context stopped rendering (sleep, an output device that went away)
   * or frames stopped arriving with no event at all. What is open is kept;
   * the context gets a chance to resume, and the run is rebuilt if it does
   * not.
   */
  const onStall = (): void => {
    flushAll();
    if (context && context.state !== "running") void context.resume?.().catch(() => {});
    if (rebuildTimer) return;
    rebuildTimer = setTimeout(() => {
      rebuildTimer = null;
      const stalled =
        (context !== null && context.state !== "running") ||
        CAPTURE_CHANNELS.some((channel) => isStalled(rigs[channel]));
      if (stalled) void rebuild();
    }, deps.liveness.resumeTimeoutMs);
  };

  const isStalled = (rig: ChannelRig | undefined): boolean =>
    rig !== undefined && deps.now() - (rig.lastFrameAt ?? rig.builtAt) > deps.liveness.frameStallMs;

  /**
   * Tears the run down and starts it again with the same options, session
   * and pinned microphone. Sequences continue (`sequenceCarry`), so main
   * accepts what the new rigs submit.
   */
  const rebuild = async (): Promise<void> => {
    const options = lastStart;
    if (!options || !snapshot.isRunning) return;
    flushAll();
    rebuildGapStarts = {};
    for (const channel of CAPTURE_CHANNELS) {
      // A rig still waiting to close an earlier hole carries that hole on.
      const rig = rigs[channel];
      const since = rig?.gapStart?.at ?? rig?.lastFrameAt ?? lost[channel]?.since;
      if (since !== undefined && since !== null) rebuildGapStarts[channel] = since;
    }
    teardown({ report: false });
    await startRun({ ...options, micDeviceId: pinnedMicId }, { rebuild: true });
  };

  const startLiveness = (): void => {
    watchdogTimer = setInterval(() => {
      if (CAPTURE_CHANNELS.some((channel) => isStalled(rigs[channel]))) onStall();
    }, deps.liveness.watchdogIntervalMs);
    unsubscribeDevices = deps.onDeviceChange(() => void onDevicesChanged());
    unsubscribePower =
      resolveApi().transcription.onPowerEvent?.((event) => {
        if (event === "suspend") flushAll();
        else void rebuild();
      }) ?? null;
    if (context) {
      context.onstatechange = () => {
        if (context && context.state !== "running") onStall();
      };
    }
  };

  // ------------------------------------------------------------------ flush

  /**
   * Answers main's flush requests for the run that is committing now. Returns
   * the unsubscribe `stop()` releases. Every committed run subscribes — a
   * replayed one included, since main blocks an Ask on this reply and has no
   * way to know which kind of run is on the other end.
   */
  const subscribeToFlushRequests = (): (() => void) =>
    resolveApi().transcription.onFlushRequest((request: FlushRequest) => {
      const current = snapshot.session;
      // Another window's run, or a stale request from a previous one: only
      // the owner of that exact run can answer for its audio.
      if (
        !current ||
        request.engineRunId !== current.engineRunId ||
        request.sessionId !== current.sessionId
      ) {
        return;
      }
      const reply = (lastSequenceByChannel: Record<CaptureChannel, number | null>): Promise<void> =>
        resolveApi().transcription.flushComplete({
          requestId: request.requestId,
          sessionId: current.sessionId,
          engineRunId: current.engineRunId,
          lastSequenceByChannel,
        });
      // Main is blocked on this `requestId`. A submission that fails is a
      // reason to report the last sequences actually acknowledged — never a
      // reason to leave the request unanswered.
      void engine
        .flush(request.cutoff)
        .then(reply, () =>
          reply({
            mic: rigs.mic?.lastSubmitted ?? null,
            system: rigs.system?.lastSubmitted ?? null,
          }),
        )
        .catch(() => {});
    });

  // ------------------------------------------------------------------ replay

  /**
   * A rig with no device behind it: the same VAD, sequence and audio-clock
   * bookkeeping `buildRig` sets up, but the stream, analyser and tap a live
   * channel owns are inert stubs. Replay opens nothing, so there is nothing
   * to meter (the level readings stay at 0) and nothing to release —
   * `teardownRig` still runs over it unchanged.
   *
   * Its clock origin is the run's, handed over here rather than anchored on a
   * first frame: replay has no `AudioContext` to measure against and needs
   * none, because `startReplay` builds and paces every replay rig together —
   * their frame 0 really is the same instant, which is exactly the thing a
   * live run cannot assume.
   */
  const buildReplayRig = (channel: CaptureChannel, clockOriginMs: number): ChannelRig => ({
    channel,
    stream: { getTracks: () => [] } as unknown as MediaStream,
    analyser: {
      disconnect: () => {},
      getFloatTimeDomainData: () => {},
    } as unknown as AnalyserNode,
    buffer: new Float32Array(ANALYSER_FFT_SIZE),
    tap: { disconnect: () => {} },
    vad: createVadChannel(channel),
    sequence: 0,
    lastSubmitted: null,
    lastPreviewAt: null,
    lastPreviewEndFrame: -1,
    pending: new Set(),
    clockOriginMs,
    // Replay paces itself and is never watched: a finite fixture going quiet
    // is the end of the test audio, not a dead input.
    lastFrameAt: null,
    builtAt: Number.POSITIVE_INFINITY,
    zeroSince: null,
    digitalSilence: false,
    muted: false,
    mutedTimer: null,
    deviceId: null,
    detach: () => {},
    gapStart: null,
  });

  /**
   * Replay mode — test and benchmark only, and reachable only when main is
   * running with `OVERLAY_REPLAY_WAV_MIC`/`OVERLAY_REPLAY_WAV_SYSTEM` set
   * (`src/main/transcription/replay-fixtures.ts`; without them
   * `getReplayFixtures()` returns `[]` and this is never entered).
   *
   * The fixture stands in for `getUserMedia` and for nothing else: the frames
   * go through the same VAD, the same `afterVadFrame`, the same IPC and the
   * same engine a live channel uses, and the speaking state is derived from
   * the VAD exactly as the live tap derives it. They are paced at the real
   * frame duration rather than pushed in a loop, so the pipeline downstream
   * sees a live channel's arrival pattern instead of a burst.
   */
  const startReplay = (fixtures: ReplayFixture[]): void => {
    refused = { mic: false, system: false };
    wanted = { mic: false, system: false };
    /** One origin for every replayed channel: they all start pacing right here. */
    const clockOriginMs = deps.now();

    for (const fixture of fixtures) {
      const rig = buildReplayRig(fixture.channel, clockOriginMs);
      const frames = chunkIntoFrames(
        pcm16ToFloat(fixture.pcm16),
        SEGMENT_SAMPLE_RATE,
        DEFAULT_VAD_CONFIG.frameDurationMs,
      );
      let index = 0;
      const timer = setInterval(() => {
        const frame = frames[index];
        index += 1;
        // The fixture is finite: the channel simply goes quiet at its end. It
        // is `stop()` that ends the run, exactly as with a live channel.
        if (!frame) {
          clearInterval(timer);
          return;
        }
        afterVadFrame(rig, frame, rig.vad.pushFrame(frame));
      }, DEFAULT_VAD_CONFIG.frameDurationMs);
      replayTimers.push(timer);
      rigs[fixture.channel] = rig;
      wanted[fixture.channel] = true;
    }

    unsubscribeFlush = subscribeToFlushRequests();
    publish({ isStarting: false, isRunning: true, errors: { mic: null, system: null } });
    recompute();
    reportCaptureState();
    startHeartbeat();
  };

  /**
   * Releases everything the run owns. `report: false` is the rebuild's
   * teardown: the run is about to start again, and a "not running" report in
   * between would read as a Pause.
   */
  const teardown = ({ report }: { report: boolean }): void => {
    // Cancels a start still waiting on a device: it will release whatever it
    // acquired instead of committing over this teardown.
    runToken += 1;
    // A rebuild carries its holes to the new rigs (`rebuildGapStarts`); any
    // other end of the run closes them here.
    if (report) recordUnclosedGaps();
    for (const timer of [meterTimer, heartbeatTimer, watchdogTimer]) {
      if (timer) clearInterval(timer);
    }
    meterTimer = null;
    heartbeatTimer = null;
    watchdogTimer = null;
    if (rebuildTimer) clearTimeout(rebuildTimer);
    rebuildTimer = null;
    for (const channel of CAPTURE_CHANNELS) {
      const entry = lost[channel];
      if (entry?.timer) clearTimeout(entry.timer);
      delete lost[channel];
    }
    for (const timer of replayTimers) clearInterval(timer);
    replayTimers = [];
    unsubscribeFlush?.();
    unsubscribeFlush = null;
    unsubscribePower?.();
    unsubscribePower = null;
    unsubscribeDevices?.();
    unsubscribeDevices = null;
    teardownRig(rigs.mic);
    teardownRig(rigs.system);
    delete rigs.mic;
    delete rigs.system;
    if (context) context.onstatechange = null;
    void context?.close();
    context = null;
    // Told to main while the run's identity is still known: once `session`
    // is cleared nothing can report for it, and main would keep showing
    // "speech in progress" for audio nobody is capturing.
    publish({ speakingChannels: [], isRunning: false, isStarting: false });
    if (report) reportCaptureState();
    publish({ micLevel: 0, systemLevel: 0, session: null });
    recompute();
  };

  /**
   * One start of the run. `rebuild` is the liveness rebuild of a run that was
   * already capturing (wake, a context that would not resume): there, a
   * channel that cannot be reached is lost and retried, never a reason to
   * stop — the session goes on and says which input is missing.
   */
  const startRun = async (
    options: StartCaptureOptions,
    { rebuild: isRebuild }: { rebuild: boolean },
  ): Promise<void> => {
    const { audioMode, captureDisplayId, session } = options;

    if (snapshot.isRunning || snapshot.isStarting) return;
    runToken += 1;
    const token = runToken;
    const superseded = (): boolean => token !== runToken;

    publish({ isStarting: true, errors: { mic: null, system: null }, session });

    const api = resolveApi();
    // Everything this run acquires stays local until it commits, so a
    // `stop()` (or a later `start()`) landing on one of the awaits below can
    // never be handed a half-built rig, and this run can never close the
    // newer run's context or steal its slot in `rigs`.
    const ownRigs: Partial<Record<CaptureChannel, ChannelRig>> = {};
    let ownContext: AudioContext | null = null;
    /**
     * Wall clock of this run's `AudioContext` at `currentTime === 0`, read
     * once as soon as the context exists. Every rig of the run anchors on it
     * plus the context time of its own first frame, which is what makes the
     * two channels' audio timestamps both comparable with each other and
     * absolute — see `ChannelRig.clockOriginMs`. Being a local of the run
     * being staged, it commits and is discarded with `ownRigs`.
     */
    let contextEpochMs = 0;
    /** Releases what this run acquired, touching no shared state. */
    const abandon = (): void => {
      teardownRig(ownRigs.mic);
      teardownRig(ownRigs.system);
      if (ownContext) void ownContext.close();
    };
    /**
     * Reports a failure that reached neither channel. Both are blamed
     * because neither was attempted, and naming one would be a fabrication.
     */
    const failShared = (error: unknown): void => {
      const message = describeAcquisitionError(error);
      publish({
        isStarting: false,
        isRunning: false,
        errors: { mic: message, system: message },
      });
      recompute();
      reportCaptureState();
    };

    // Replay mode, before any device is touched: `[]` in normal use, so
    // this is one IPC round trip and nothing else changes. See
    // `startReplay` for what it does when a fixture is configured.
    let fixtures: ReplayFixture[];
    try {
      fixtures = await api.transcription.getReplayFixtures();
    } catch (error) {
      // A misconfigured fixture (unreadable file, wrong sample rate) is a
      // real failure to report — never a silent fall-through to the
      // microphone, which would make a replay run quietly capture the room.
      if (superseded()) return;
      failShared(error);
      return;
    }
    if (superseded()) return;
    if (fixtures.length > 0) {
      startReplay(fixtures);
      return;
    }

    // Shared setup, before either channel is attempted: a failure here (no
    // audio context available, a worklet module that will not load) is not
    // channel-local, so it has no per-channel catch to land in. Guarded
    // because an escaping throw would leave `isStarting: true` published
    // for good — Start permanently disabled, with no Stop to recover
    // through — and surface as an unhandled rejection in the caller.
    try {
      strategy = await api.capture.getSystemAudioStrategy();
      ownContext = deps.createAudioContext();
      // Read here, next to the constructor: `currentTime` is ~0 at this
      // point, so the subtraction is the wall clock of the context's own
      // zero — the fixed point every frame's context time is relative to.
      contextEpochMs = deps.now() - ownContext.currentTime * 1000;
      await deps.loadWorklet(ownContext);
    } catch (error) {
      abandon();
      if (superseded()) return;
      failShared(error);
      return;
    }
    if (superseded()) return abandon();

    wanted = {
      mic: audioModeWantsChannel(audioMode, "mic"),
      system: audioModeWantsChannel(audioMode, "system"),
    };
    refused = { mic: false, system: false };
    const errors: CaptureErrors = { mic: null, system: null };

    const engineRunId = session?.engineRunId ?? null;
    // Asked for explicitly, or — on a Resume or rebuild within the same
    // engine run — the device the run was already on.
    const asked =
      options.micDeviceId ??
      (engineRunId !== null && pinnedForRun === engineRunId ? pinnedMicId : null);
    // An alias is never pinned, so it is never asked for by name either.
    const micDeviceId = isAliasDeviceId(asked) ? null : asked;
    if (wanted.mic) {
      try {
        ownRigs.mic = await buildRig(
          ownContext,
          "mic",
          await deps.acquireMic(micDeviceId),
          contextEpochMs,
          engineRunId,
        );
        if (micDeviceId === null) await resolveMicPin(ownRigs.mic);
      } catch (error) {
        errors.mic = describeAcquisitionError(error);
        refused.mic = isPermissionRefusal(error);
      }
    }
    if (superseded()) return abandon();

    if (wanted.system) {
      try {
        let sourceId: string | null = null;
        if (strategy === "desktop-capturer-legacy") {
          sourceId = (await api.capture.getScreenSource(captureDisplayId))?.id ?? null;
        }
        ownRigs.system = await buildRig(
          ownContext,
          "system",
          await deps.acquireSystem(strategy, sourceId),
          contextEpochMs,
          engineRunId,
        );
      } catch (error) {
        errors.system = describeAcquisitionError(error);
        refused.system = isPermissionRefusal(error);
      }
    }
    if (superseded()) return abandon();

    publish({ errors });
    // Re-read permission status after the attempt: a request may have just
    // resolved a not-determined prompt, or a denial is only known for real
    // once acquisition was actually tried.
    void engine.refreshPermissions();

    // Wanted channels this start could not reach for a reason other than a
    // refusal: they are lost, and re-acquired with backoff like any input
    // that died mid-run. A refusal is the person's to undo, not a retry's.
    const unreached = CAPTURE_CHANNELS.filter(
      (channel) => wanted[channel] && !ownRigs[channel] && !refused[channel],
    );

    // Nothing was captured on a first start: "running" would be a lie and
    // "Stop" a dead end. Stay stopped — the errors remain visible and Start is
    // the retry. A rebuild is different: the session was capturing, the
    // person did not stop it, and its inputs may come back (a dock still
    // waking up) — it stays running, says which input is lost, and retries.
    if (!ownRigs.mic && !ownRigs.system && !(isRebuild && unreached.length > 0)) {
      abandon();
      publish({ isStarting: false, isRunning: false });
      recompute();
      reportCaptureState();
      return;
    }

    // Commit: past this point the run owns the engine's shared state, and
    // `stop()` is what releases it.
    context = ownContext;
    runContextEpochMs = contextEpochMs;
    lastStart = options;
    // The device this run stays on: the one asked for, else the one the
    // system default resolved to at acquisition.
    pinnedMicId = micDeviceId ?? ownRigs.mic?.deviceId ?? null;
    pinnedForRun = engineRunId;
    for (const channel of unreached) {
      lost[channel] = {
        since: rebuildGapStarts[channel] ?? deps.now(),
        attempt: 0,
        timer: null,
      };
      log("warn", "capture.inputLost", {
        channel,
        cause: "acquisition-failed",
        rebuild: isRebuild,
      });
    }
    publish({ micDeviceId: pinnedMicId, captureDisplayId });
    if (ownRigs.mic) rigs.mic = ownRigs.mic;
    if (ownRigs.system) rigs.system = ownRigs.system;
    // A rebuild's new rigs close the hole the old ones left.
    for (const channel of CAPTURE_CHANNELS) {
      const since = rebuildGapStarts[channel];
      const rig = rigs[channel];
      if (since !== undefined && rig) rig.gapStart = { at: since, reason: "context-stalled" };
    }
    rebuildGapStarts = {};

    meterTimer = setInterval(() => {
      const read = (rig?: ChannelRig): number => {
        if (!rig) return 0;
        rig.analyser.getFloatTimeDomainData(rig.buffer);
        return computeMeterLevel(rig.buffer);
      };
      publish({
        micLevel: snapshot.micMuted ? 0 : read(rigs.mic),
        systemLevel: read(rigs.system),
      });
    }, deps.meterIntervalMs);

    unsubscribeFlush = subscribeToFlushRequests();

    publish({ isStarting: false, isRunning: true });
    startLiveness();
    recompute();
    reportCaptureState();
    startHeartbeat();
    for (const channel of unreached) scheduleReacquire(channel);
  };

  // ------------------------------------------------------------ the engine

  const engine: CaptureEngine = {
    getSnapshot: () => snapshot,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    // A grant/revoke made outside this window (System Settings) never notifies
    // this app on its own — Electron/macOS expose no such event
    // (Phase 4 entry: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status), so the binding re-checks on window
    // refocus. The system-audio strategy is read here too: it is the
    // `supported` input to `captureState`, and both were fetched together by
    // the hook this engine replaces.
    refreshPermissions: async () => {
      const api = resolveApi();
      const [status, nextStrategy] = await Promise.all([
        api.permissions.check(),
        api.capture.getSystemAudioStrategy(),
      ]);
      permissionStatus = status;
      strategy = nextStrategy;
      recompute();
    },

    start: (options) => startRun(options, { rebuild: false }),
    stop: async (options) => {
      // Closed and submitted while the run's session is still the snapshot's —
      // `submit` reads it synchronously — and before the taps go, so the
      // audio is already in the VAD and nothing arrives after the last frame.
      const submitted: Promise<void>[] = [];
      if (options?.flush) {
        for (const channel of CAPTURE_CHANNELS) {
          const rig = rigs[channel];
          if (!rig) continue;
          rig.tap.disconnect();
          const closed = rig.vad.flush(rig.vad.lastFrameIndex());
          if (closed) void submitTracked(rig, closed).catch(() => {});
          submitted.push(...rig.pending);
        }
      }
      teardown({ report: true });
      // A failed submission is main's to report; the stop itself still ends.
      await Promise.allSettled(submitted);
    },

    switchMic: async (deviceId) => {
      const ctx = context;
      const token = runToken;
      if (!snapshot.isRunning || !ctx || !wanted.mic) {
        pinnedMicId = deviceId;
        pinnedForRun = lastStart?.session?.engineRunId ?? null;
        publish({ micDeviceId: deviceId });
        return true;
      }
      // Opened first: a device that will not open leaves the current one alone.
      let stream: MediaStream;
      try {
        stream = await deps.acquireMic(deviceId);
      } catch (error) {
        log("warn", "capture.sourceSwitchFailed", {
          channel: "mic",
          cause: describeAcquisitionError(error),
        });
        return false;
      }
      if (token !== runToken || context !== ctx) {
        for (const track of stream.getTracks()) track.stop();
        return false;
      }
      const old = rigs.mic;
      if (old) {
        flushRig(old);
        delete rigs.mic;
        teardownRig(old);
      }
      const entry = lost.mic;
      if (entry?.timer) clearTimeout(entry.timer);
      delete lost.mic;
      const rig = await buildRig(
        ctx,
        "mic",
        stream,
        runContextEpochMs,
        snapshot.session?.engineRunId ?? null,
      );
      // The hole the lost microphone left closes with the new one's first frame.
      if (entry) rig.gapStart = { at: entry.since, reason: "input-lost" };
      if (isAliasDeviceId(deviceId)) await resolveMicPin(rig);
      rigs.mic = rig;
      pinnedMicId = isAliasDeviceId(deviceId) ? rig.deviceId : deviceId;
      // The old microphone's refusal or failure is not this one's: left in
      // place, `channelHealth` would keep reporting a working input as denied.
      refused.mic = false;
      publish({ micDeviceId: pinnedMicId, errors: { ...snapshot.errors, mic: null } });
      log("info", "capture.sourceSwitched", { channel: "mic" });
      recompute();
      reportCaptureState();
      return true;
    },

    switchDisplay: async (displayId) => {
      if (lastStart) lastStart = { ...lastStart, captureDisplayId: displayId };
      // Main captures screenshots; without this it keeps using the settings
      // display while the widget shows another one.
      await resolveApi().capture.setSessionDisplay(displayId);
      const ctx = context;
      const token = runToken;
      if (!snapshot.isRunning || !ctx || !wanted.system) {
        publish({ captureDisplayId: displayId });
        return true;
      }
      let stream: MediaStream;
      try {
        let sourceId: string | null = null;
        if (strategy === "desktop-capturer-legacy") {
          sourceId = (await resolveApi().capture.getScreenSource(displayId))?.id ?? null;
        }
        stream = await deps.acquireSystem(strategy, sourceId);
      } catch (error) {
        log("warn", "capture.sourceSwitchFailed", {
          channel: "system",
          cause: describeAcquisitionError(error),
        });
        return false;
      }
      if (token !== runToken || context !== ctx) {
        for (const track of stream.getTracks()) track.stop();
        return false;
      }
      const old = rigs.system;
      if (old) {
        flushRig(old);
        delete rigs.system;
        teardownRig(old);
      }
      const entry = lost.system;
      if (entry?.timer) clearTimeout(entry.timer);
      delete lost.system;
      const rig = await buildRig(
        ctx,
        "system",
        stream,
        runContextEpochMs,
        snapshot.session?.engineRunId ?? null,
      );
      if (entry) rig.gapStart = { at: entry.since, reason: "input-lost" };
      rigs.system = rig;
      refused.system = false;
      publish({ captureDisplayId: displayId, errors: { ...snapshot.errors, system: null } });
      log("info", "capture.sourceSwitched", { channel: "system" });
      recompute();
      reportCaptureState();
      return true;
    },

    setMicMuted: (muted) => {
      if (muted === snapshot.micMuted) return;
      // Closed and submitted on the audio heard so far, before the tracks go
      // quiet: the words said just before Mute are transcribed, not left in an
      // open segment that silence would close late (or a Stop would discard).
      if (muted && rigs.mic) flushRig(rigs.mic);
      publish({ micMuted: muted, ...(muted ? { micLevel: 0 } : {}) });
      applyMicMute(rigs.mic);
      if (rigs.mic) {
        rigs.mic.zeroSince = null;
        rigs.mic.digitalSilence = false;
      }
      log("info", muted ? "capture.micMuted" : "capture.micUnmuted");
      reportCaptureState();
    },

    setLiveCaptions: (enabled) => {
      liveCaptions = enabled;
    },

    onFrame: (listener) => {
      frameListeners.add(listener);
      return () => {
        frameListeners.delete(listener);
      };
    },

    markCutoff: () => ({
      atEpochMs: deps.now(),
      lastFrameIndexByChannel: {
        mic: rigs.mic?.vad.lastFrameIndex() ?? -1,
        system: rigs.system?.vad.lastFrameIndex() ?? -1,
      },
    }),

    flush: async (cutoff) => {
      const effective = cutoff ?? engine.markCutoff();
      // Resolved once, up front: a `stop()` arriving while the submissions are
      // in flight must not turn an accepted sequence into a `null` reply.
      const flushed: Partial<Record<CaptureChannel, ChannelRig>> = {
        mic: rigs.mic,
        system: rigs.system,
      };
      const waits: Promise<void>[] = [];
      for (const channel of CAPTURE_CHANNELS) {
        const rig = flushed[channel];
        if (!rig) continue;
        const closed = rig.vad.flush(effective.lastFrameIndexByChannel[channel] ?? -1);
        // The remainder (frames after the cutoff) stays open in the VAD, so
        // audio spoken after the Ask is never lost or attributed to it.
        if (closed) submitTracked(rig, closed);
        // `submitTracked` registers on the rig, so this snapshot covers both
        // what this flush just closed and anything the VAD closed on its own
        // moments earlier that main has not acknowledged yet.
        waits.push(...rig.pending);
        setSpeaking(channel, rig.vad.isSpeaking());
      }
      await Promise.all(waits);
      return {
        mic: flushed.mic?.lastSubmitted ?? null,
        system: flushed.system?.lastSubmitted ?? null,
      };
    },
  };

  return engine;
}

/** The one capture pipeline this renderer has. Lives outside React on purpose (spec §9). */
export const captureEngine: CaptureEngine = createCaptureEngine();
