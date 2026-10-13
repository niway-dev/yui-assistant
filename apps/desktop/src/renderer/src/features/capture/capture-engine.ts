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
  type CaptureChannel,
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
import { acquireMicStream } from "./mic-capture";
import pcmTapWorkletUrl from "./pcm-tap.worklet?worker&url";
import { acquireSystemAudioStream } from "./system-audio-capture";

const ANALYSER_FFT_SIZE = 1024;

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
}

export interface StartCaptureOptions {
  audioMode: AudioMode;
  captureDisplayId: string | null;
  session: CaptureSession | null;
}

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
  acquireMic: () => Promise<MediaStream>;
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
  let snapshot: CaptureEngineSnapshot = {
    captureState: { mic: "available", system: "available" },
    micLevel: 0,
    systemLevel: 0,
    isRunning: false,
    isStarting: false,
    errors: { mic: null, system: null },
    speakingChannels: [],
    session: null,
  };
  let permissionStatus: PermissionStatus | null = null;
  let strategy: SystemAudioStrategy = "unavailable";
  let context: AudioContext | null = null;
  const rigs: Partial<Record<CaptureChannel, ChannelRig>> = {};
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
      if (rigs[channel]) return "live";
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
    });
  };

  const startHeartbeat = (): void => {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(reportCaptureState, deps.heartbeatMs);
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

  const submit = async (rig: ChannelRig, segment: VadSegment): Promise<void> => {
    const session = snapshot.session;
    // Without a session there is nowhere to submit to: frames still drive the
    // meters and the VAD, they are simply never sent.
    if (!session) return;

    const startSample = segment.startFrameIndex * FRAME_SAMPLES;
    const endSample = (segment.endFrameIndex + 1) * FRAME_SAMPLES;
    const samples = new Float32Array(segment.frames.length * FRAME_SAMPLES);
    segment.frames.forEach((frame, i) => samples.set(frame, i * FRAME_SAMPLES));

    // Audio times come from sample positions counted forward from this
    // channel's clock origin — never from a `Date.now()` taken when the
    // segment was *detected*, which is always late by the silence-confirmation
    // window. The origin was anchored by this rig's first frame, and a segment
    // exists only because frames arrived, so it is a number by the time any
    // submission happens; the fallback only keeps the arithmetic total.
    const clockOriginMs = rig.clockOriginMs ?? deps.now();
    const startedAt = Math.round(clockOriginMs + (startSample / SEGMENT_SAMPLE_RATE) * 1000);
    const closedAt = Math.round(clockOriginMs + (endSample / SEGMENT_SAMPLE_RATE) * 1000);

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
      closedAt,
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

  const buildRig = async (
    ctx: AudioContext,
    channel: CaptureChannel,
    stream: MediaStream,
    /** Wall clock of this run's `AudioContext` at `currentTime === 0` (`start()`). */
    contextEpochMs: number,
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
      sequence: 0,
      lastSubmitted: null,
      pending: new Set(),
      clockOriginMs: null,
    };

    rig.tap = deps.createTap(ctx, stream, (frame, contextTime) => {
      // Anchored by this channel's *first* frame, at the context time that
      // frame carries: `startedAt = clockOriginMs + startSample / 16` then
      // holds for every later frame of this channel. A tap that could not
      // stamp its frame falls back to the context clock read here, on receipt
      // — late by the trip through the message port, but still the same
      // monotonic clock the other channel is anchored on.
      rig.clockOriginMs ??= contextEpochMs + (contextTime ?? ctx.currentTime) * 1000;
      const closed = rig.vad.pushFrame(frame);
      // Spec §7's "open audio" is the VAD's own segment state — asked for, not
      // re-derived here, so the two can never disagree about an unconfirmed
      // onset or a mid-utterance max-length cut.
      setSpeaking(channel, rig.vad.isSpeaking());
      // A submission that fails is main's to report; it must not take the
      // audio path down with it. `flush()` still observes it via `rig.pending`.
      if (closed) void submitTracked(rig, closed).catch(() => {});
    });
    return rig;
  };

  const teardownRig = (rig: ChannelRig | undefined): void => {
    if (!rig) return;
    rig.tap.disconnect();
    for (const track of rig.stream.getTracks()) track.stop();
    rig.analyser.disconnect();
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
    pending: new Set(),
    clockOriginMs,
  });

  /**
   * Replay mode — test and benchmark only, and reachable only when main is
   * running with `OVERLAY_REPLAY_WAV_MIC`/`OVERLAY_REPLAY_WAV_SYSTEM` set
   * (`src/main/transcription/replay-fixtures.ts`; without them
   * `getReplayFixtures()` returns `[]` and this is never entered).
   *
   * The fixture stands in for `getUserMedia` and for nothing else: the frames
   * go through the same VAD, the same `submitTracked`, the same IPC and the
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
        const closed = rig.vad.pushFrame(frame);
        setSpeaking(rig.channel, rig.vad.isSpeaking());
        if (closed) void submitTracked(rig, closed).catch(() => {});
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
    // (`docs/progress.md`'s Phase 4 entry), so the binding re-checks on window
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

    start: async ({ audioMode, captureDisplayId, session }) => {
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

      if (wanted.mic) {
        try {
          ownRigs.mic = await buildRig(ownContext, "mic", await deps.acquireMic(), contextEpochMs);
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

      // Nothing was captured: "running" would be a lie and "Stop" a dead end.
      // Stay stopped — the errors remain visible and Start is the retry.
      if (!ownRigs.mic && !ownRigs.system) {
        abandon();
        publish({ isStarting: false, isRunning: false });
        recompute();
        reportCaptureState();
        return;
      }

      // Commit: past this point the run owns the engine's shared state, and
      // `stop()` is what releases it.
      context = ownContext;
      if (ownRigs.mic) rigs.mic = ownRigs.mic;
      if (ownRigs.system) rigs.system = ownRigs.system;

      meterTimer = setInterval(() => {
        const read = (rig?: ChannelRig): number => {
          if (!rig) return 0;
          rig.analyser.getFloatTimeDomainData(rig.buffer);
          return computeMeterLevel(rig.buffer);
        };
        publish({ micLevel: read(rigs.mic), systemLevel: read(rigs.system) });
      }, deps.meterIntervalMs);

      unsubscribeFlush = subscribeToFlushRequests();

      publish({ isStarting: false, isRunning: true });
      recompute();
      reportCaptureState();
      startHeartbeat();
    },

    stop: async (options) => {
      // Cancels a start still waiting on a device: it will release whatever it
      // acquired instead of committing over this teardown.
      runToken += 1;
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
      if (meterTimer) {
        clearInterval(meterTimer);
        meterTimer = null;
      }
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      for (const timer of replayTimers) clearInterval(timer);
      replayTimers = [];
      unsubscribeFlush?.();
      unsubscribeFlush = null;
      teardownRig(rigs.mic);
      teardownRig(rigs.system);
      delete rigs.mic;
      delete rigs.system;
      void context?.close();
      context = null;
      // Told to main while the run's identity is still known: once `session`
      // is cleared nothing can report for it, and main would keep showing
      // "speech in progress" for audio nobody is capturing.
      publish({ speakingChannels: [], isRunning: false, isStarting: false });
      reportCaptureState();
      publish({ micLevel: 0, systemLevel: 0, session: null });
      recompute();
      // A failed submission is main's to report; the stop itself still ends.
      await Promise.allSettled(submitted);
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
