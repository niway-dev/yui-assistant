/**
 * The real replay engine: both tracks of one part decoded on demand and
 * scheduled against one `AudioContext`, so they share a sample clock.
 *
 * - One anchor (`anchorCtx`, `anchorMs`) set on every play/seek/rate change
 *   and shared by both lanes; a block starts at
 *   `anchorCtx + (startMs - anchorMs) / 1000 / rate`.
 * - Graph: source -> lane `GainNode` -> master `GainNode` -> destination.
 *   Mute and solo ramp the lane gain with `setTargetAtTime`.
 * - `positionMs` is derived from `audioContext.currentTime`, never a timer.
 *   A ticker (default 50 ms interval) only tops up decoding, wraps loops and
 *   detects the end.
 * - Each lane keeps about `LOOKAHEAD_MS` decoded past the playhead and
 *   releases what has played, so decoded PCM in flight stays bounded
 *   (about 4 s per lane: < 1 MB at 48 kHz) whatever the call's length.
 */

import type {
  CallAudioManifest,
  CallAudioPart,
  CallAudioTrack,
  ReplayAudioSource,
  ReplayEngine,
  ReplayEngineSnapshot,
  ReplayEngineState,
  ReplayRate,
} from "@shared/types/call-audio";
import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  GainNodeLike,
} from "./audio-graph";
import {
  blockDurationMs,
  type DecodedBlock,
  type OpenReplayDecoder,
  type ReplayDecoder,
  type ReplayTrackDecoder,
} from "./decoder";
import {
  GAIN_TIME_CONSTANT_S,
  initialMixer,
  resolveTrackGains,
  withGain,
  withMuted,
  withSolo,
  type MixerState,
} from "./mixer";
import {
  blockEndMs,
  LOOKAHEAD_MS,
  needsDecode,
  planBlockStart,
  retainedBlocks,
  START_LEAD_S,
} from "./scheduler";
import {
  clampPositionMs,
  derivePositionMs,
  hasEnded,
  loopWrapTarget,
  normaliseLoop,
  prerollStartMs,
  type PlaybackAnchor,
} from "./timeline";

/** Starts a periodic callback; returns its stop function. */
export type StartTicker = (onTick: () => void) => () => void;

export interface CreateReplayEngineOptions {
  source: ReplayAudioSource;
  manifest: CallAudioManifest;
  partIndex: number;
  /** Defaults to `new AudioContext()`. */
  createAudioContext?: () => AudioContextLike;
  /** Defaults to the mediabunny decoder (loaded lazily, so the page's first paint does not wait for it). */
  openDecoder?: OpenReplayDecoder;
  /** Defaults to a 50 ms `setInterval`. */
  startTicker?: StartTicker;
}

const TICK_MS = 50;

const defaultTicker: StartTicker = (onTick) => {
  const id = setInterval(onTick, TICK_MS);
  return () => clearInterval(id);
};

const defaultOpenDecoder: OpenReplayDecoder = async (source) => {
  const { openMediabunnyDecoder } = await import("./mediabunny-decoder");
  return openMediabunnyDecoder(source);
};

/** A decoded block, already copied into an `AudioBuffer` (the Float32 copy is dropped). */
interface QueuedBlock {
  startMs: number;
  durationMs: number;
  buffer: AudioBufferLike;
}

interface Lane {
  track: CallAudioTrack;
  decoder: ReplayTrackDecoder;
  gain: GainNodeLike;
  iterator: AsyncGenerator<DecodedBlock, void, undefined> | null;
  done: boolean;
  queue: QueuedBlock[];
  decodedUntilMs: number;
  sources: Map<QueuedBlock, AudioBufferSourceNodeLike>;
  /** The fill running for `generation`, if any. */
  filling: { generation: number; promise: Promise<void> } | null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "The call audio could not be played.";
}

function partOf(manifest: CallAudioManifest, partIndex: number): CallAudioPart | null {
  return (
    manifest.parts.find((part) => part.index === partIndex) ?? manifest.parts[partIndex] ?? null
  );
}

export function createReplayEngine(options: CreateReplayEngineOptions): ReplayEngine {
  const part = partOf(options.manifest, options.partIndex);
  const createAudioContext = options.createAudioContext ?? (() => new AudioContext());
  const openDecoder = options.openDecoder ?? defaultOpenDecoder;
  const startTicker = options.startTicker ?? defaultTicker;

  const partTracks: CallAudioTrack[] = part ? part.tracks.map((info) => info.track) : [];

  let state: ReplayEngineState = "idle";
  let error: string | null = null;
  let durationMs = part?.durationMs ?? 0;
  let rate: ReplayRate = 1;
  let mixer: MixerState = initialMixer(partTracks);
  let loop: [number, number] | null = null;
  /** The playhead whenever it is not running off the clock (not playing, or seeking). */
  let heldMs = 0;
  let anchor: PlaybackAnchor | null = null;
  /** While a seek decodes, the playhead holds at its target even if the state stays `playing`. */
  let seeking = false;
  let generation = 0;
  let disposed = false;

  let ctx: AudioContextLike | null = null;
  let master: GainNodeLike | null = null;
  let decoder: ReplayDecoder | null = null;
  let lanes: Lane[] = [];
  let stopTicker: (() => void) | null = null;
  let loadPromise: Promise<void> | null = null;
  const listeners = new Set<(snapshot: ReplayEngineSnapshot) => void>();

  // ------------------------------------------------------------ reading

  /** Reads `state` through a call so TypeScript does not narrow it across an `await`. */
  function currentState(): ReplayEngineState {
    return state;
  }

  function positionMs(): number {
    if (state === "playing" && !seeking && anchor && ctx) {
      return derivePositionMs(anchor, ctx.currentTime, durationMs);
    }
    return heldMs;
  }

  function snapshot(): ReplayEngineSnapshot {
    const tracks: ReplayEngineSnapshot["tracks"] = {};
    for (const [track, mix] of Object.entries(mixer.tracks) as [
      CallAudioTrack,
      { gain: number; muted: boolean },
    ][]) {
      tracks[track] = { gain: mix.gain, muted: mix.muted };
    }
    return {
      state,
      positionMs: positionMs(),
      durationMs,
      rate,
      tracks,
      solo: mixer.solo,
      loop,
      error,
    };
  }

  function emit(): void {
    if (disposed) return;
    const snap = snapshot();
    for (const listener of listeners) listener(snap);
  }

  // ------------------------------------------------------------ graph

  function applyGains(): void {
    if (!ctx) return;
    const gains = resolveTrackGains(mixer);
    for (const lane of lanes) {
      lane.gain.gain.setTargetAtTime(gains[lane.track] ?? 0, ctx.currentTime, GAIN_TIME_CONSTANT_S);
    }
  }

  function stopSources(lane: Lane): void {
    for (const node of lane.sources.values()) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        // Never started or already stopped.
      }
      node.disconnect();
    }
    lane.sources.clear();
  }

  function stopAllSources(): void {
    for (const lane of lanes) stopSources(lane);
  }

  function stopAtMs(): number {
    return loop ? Math.min(loop[1], durationMs) : durationMs;
  }

  function scheduleBlock(lane: Lane, block: QueuedBlock): void {
    if (!ctx || !anchor || state !== "playing" || seeking || lane.sources.has(block)) return;
    const plan = planBlockStart(block, anchor, ctx.currentTime, stopAtMs());
    if (!plan) return;
    const node = ctx.createBufferSource();
    node.buffer = block.buffer;
    node.playbackRate.value = rate;
    node.connect(lane.gain);
    node.onended = () => {
      if (lane.sources.get(block) === node) {
        lane.sources.delete(block);
        node.disconnect();
      }
    };
    if (plan.durationS === null) node.start(plan.when, plan.offsetS);
    else node.start(plan.when, plan.offsetS, plan.durationS);
    lane.sources.set(block, node);
  }

  function scheduleQueued(): void {
    for (const lane of lanes) for (const block of lane.queue) scheduleBlock(lane, block);
  }

  function setAnchor(atMs: number): void {
    if (!ctx) return;
    anchor = { anchorCtx: ctx.currentTime + START_LEAD_S, anchorMs: atMs, rate };
  }

  // ------------------------------------------------------------ decoding

  function cancelIterator(lane: Lane): void {
    const iterator = lane.iterator;
    lane.iterator = null;
    if (iterator) void iterator.return(undefined).catch(() => {});
  }

  function resetLane(lane: Lane): void {
    stopSources(lane);
    cancelIterator(lane);
    lane.queue = [];
    lane.done = false;
    lane.filling = null;
  }

  function toQueued(block: DecodedBlock): QueuedBlock {
    if (!ctx) throw new Error("The audio output is closed.");
    const buffer = ctx.createBuffer(1, block.samples.length, block.sampleRate);
    buffer.copyToChannel(block.samples, 0);
    return { startMs: block.startMs, durationMs: blockDurationMs(block), buffer };
  }

  /** Decodes until the lane covers `untilMs`. Results of a stale generation are dropped. */
  async function fillLane(lane: Lane, untilMs: number, gen: number): Promise<void> {
    while (gen === generation && !lane.done && lane.iterator && lane.decodedUntilMs < untilMs) {
      const iterator = lane.iterator;
      const result = await iterator.next();
      if (gen !== generation || lane.iterator !== iterator) return;
      if (result.done) {
        lane.done = true;
        return;
      }
      const block = toQueued(result.value);
      lane.queue.push(block);
      lane.decodedUntilMs = blockEndMs(block);
      scheduleBlock(lane, block);
    }
  }

  function ensureFill(lane: Lane, untilMs: number): Promise<void> {
    const gen = generation;
    if (lane.filling && lane.filling.generation === gen) return lane.filling.promise;
    const promise = fillLane(lane, untilMs, gen)
      .catch((cause: unknown) => {
        if (gen === generation) fail(cause);
      })
      .finally(() => {
        if (lane.filling?.promise === promise) lane.filling = null;
      });
    lane.filling = { generation: gen, promise };
    return promise;
  }

  /** Restarts every lane's decoding at `targetMs` (with Opus pre-roll) and waits for the first block. */
  async function decodeFrom(targetMs: number): Promise<boolean> {
    generation += 1;
    const gen = generation;
    for (const lane of lanes) resetLane(lane);
    const prerollMs = prerollStartMs(targetMs);
    const starts = await Promise.all(
      lanes.map((lane) => lane.decoder.keyframeAtOrBeforeMs(prerollMs)),
    );
    if (gen !== generation) return false;
    lanes.forEach((lane, i) => {
      const startMs = Math.min(starts[i] ?? prerollMs, prerollMs);
      lane.iterator = lane.decoder.blocks(startMs);
      lane.decodedUntilMs = startMs;
    });
    // At least the block that contains the target, so play() can start at once.
    await Promise.all(lanes.map((lane) => ensureFill(lane, targetMs + 1)));
    return gen === generation && state !== "error";
  }

  function fail(cause: unknown): void {
    if (disposed) return;
    generation += 1;
    heldMs = positionMs();
    stopAllSources();
    seeking = false;
    state = "error";
    error = errorMessage(cause);
    emit();
  }

  // ------------------------------------------------------------ ticking

  function finishEnded(): void {
    stopAllSources();
    heldMs = durationMs;
    anchor = null;
    state = "ended";
    emit();
  }

  function tick(): void {
    if (disposed || state !== "playing" || seeking) return;
    const position = positionMs();
    const wrap = loopWrapTarget(position, loop);
    if (wrap !== null) {
      void seek(wrap);
      return;
    }
    if (
      hasEnded(position, durationMs) ||
      (lanes.every((lane) => lane.done) && lanes.every((l) => l.decodedUntilMs <= position))
    ) {
      finishEnded();
      return;
    }
    for (const lane of lanes) {
      lane.queue = retainedBlocks(lane.queue, position);
      if (needsDecode(lane.decodedUntilMs, position, LOOKAHEAD_MS))
        void ensureFill(lane, position + LOOKAHEAD_MS);
    }
    emit();
  }

  // ------------------------------------------------------------ commands

  async function doLoad(): Promise<void> {
    state = "loading";
    error = null;
    emit();
    try {
      if (!part) throw new Error(`The call has no audio part ${options.partIndex + 1}.`);
      if (partTracks.length === 0) throw new Error("The call audio has no tracks.");
      ctx = createAudioContext();
      master = ctx.createGain();
      master.connect(ctx.destination);
      const opened = await openDecoder(options.source);
      if (disposed) {
        opened.dispose();
        return;
      }
      decoder = opened;
      if (part.durationMs === null) durationMs = opened.durationMs;
      const audioCtx = ctx;
      const out = master;
      lanes = partTracks.flatMap((track, fileIndex): Lane[] => {
        // The part lists its tracks in file order (track 0 = me, track 1 = them when both exist).
        const trackDecoder = opened.tracks[fileIndex];
        if (!trackDecoder) return [];
        const gain = audioCtx.createGain();
        gain.connect(out);
        return [
          {
            track,
            decoder: trackDecoder,
            gain,
            iterator: null,
            done: false,
            queue: [],
            decodedUntilMs: 0,
            sources: new Map(),
            filling: null,
          },
        ];
      });
      if (lanes.length === 0) throw new Error("The audio file has none of the call's tracks.");
      // Drop mixer entries for tracks the file turned out not to carry.
      const present = new Set(lanes.map((lane) => lane.track));
      mixer = {
        tracks: Object.fromEntries(
          Object.entries(mixer.tracks).filter(([track]) => present.has(track as CallAudioTrack)),
        ),
        solo: mixer.solo !== null && present.has(mixer.solo) ? mixer.solo : null,
      };
      for (const lane of lanes) lane.gain.gain.value = resolveTrackGains(mixer)[lane.track] ?? 0;
      heldMs = clampPositionMs(heldMs, durationMs);
      loop = normaliseLoop(loop, durationMs);
      const ok = await decodeFrom(heldMs);
      if (!ok || disposed) return;
      stopTicker = startTicker(tick);
      state = "ready";
      emit();
    } catch (cause) {
      fail(cause);
    }
  }

  function load(): Promise<void> {
    if (disposed) return Promise.resolve();
    loadPromise ??= doLoad();
    return loadPromise;
  }

  async function play(): Promise<void> {
    if (disposed) return;
    if (state === "idle" || state === "loading") await load();
    if (disposed || state === "error" || state === "idle" || state === "loading") return;
    if (state === "playing") return;
    if (state === "ended") {
      heldMs = loop ? loop[0] : 0;
      const ok = await decodeFrom(heldMs);
      if (!ok || disposed) return;
    }
    await ctx?.resume();
    // `resume()` yields: a dispose, an error or another play() may have run meanwhile.
    const after = currentState();
    if (disposed || after === "error" || after === "playing" || after === "idle") return;
    state = "playing";
    seeking = false;
    setAnchor(heldMs);
    for (const lane of lanes) lane.queue = retainedBlocks(lane.queue, heldMs);
    scheduleQueued();
    for (const lane of lanes) void ensureFill(lane, heldMs + LOOKAHEAD_MS);
    emit();
  }

  function pause(): void {
    if (disposed || state !== "playing") return;
    heldMs = positionMs();
    stopAllSources();
    anchor = null;
    state = "paused";
    emit();
  }

  async function seek(targetMs: number): Promise<void> {
    if (disposed || state === "error") return;
    const target = clampPositionMs(targetMs, durationMs);
    if (state === "idle" || state === "loading" || !decoder) {
      heldMs = target;
      emit();
      return;
    }
    const wasPlaying = state === "playing";
    heldMs = target;
    seeking = true;
    anchor = null;
    if (state === "ended") state = "paused";
    emit();
    const gen = generation + 1;
    const ok = await decodeFrom(target);
    // A newer seek, a dispose or an error took over.
    if (!ok || disposed || gen !== generation) return;
    seeking = false;
    if (wasPlaying && state === "playing") {
      setAnchor(target);
      scheduleQueued();
      for (const lane of lanes) void ensureFill(lane, target + LOOKAHEAD_MS);
    }
    emit();
  }

  function setRate(next: ReplayRate): void {
    if (disposed || next === rate) return;
    if (state === "playing" && !seeking) {
      const position = positionMs();
      stopAllSources();
      rate = next;
      setAnchor(position);
      scheduleQueued();
    } else {
      rate = next;
    }
    emit();
  }

  function setMixer(next: MixerState): void {
    if (disposed || next === mixer) return;
    mixer = next;
    applyGains();
    emit();
  }

  function setLoop(range: [number, number] | null): void {
    if (disposed) return;
    loop = normaliseLoop(range, durationMs);
    // Re-plan the scheduled tails so the audio stops at the new loop end.
    if (state === "playing" && !seeking) {
      const position = positionMs();
      stopAllSources();
      setAnchor(position);
      scheduleQueued();
    }
    emit();
  }

  function dispose(): void {
    if (disposed) return;
    heldMs = positionMs();
    generation += 1;
    stopTicker?.();
    stopTicker = null;
    for (const lane of lanes) resetLane(lane);
    for (const lane of lanes) lane.gain.disconnect();
    master?.disconnect();
    decoder?.dispose();
    decoder = null;
    void ctx?.close().catch(() => {});
    ctx = null;
    anchor = null;
    state = "idle";
    disposed = true;
    listeners.clear();
  }

  return {
    snapshot,
    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load,
    play,
    pause,
    seek,
    setRate,
    setGain: (track, gain) => setMixer(withGain(mixer, track, gain)),
    setMuted: (track, muted) => setMixer(withMuted(mixer, track, muted)),
    setSolo: (track) => setMixer(withSolo(mixer, track)),
    setLoop,
    dispose,
  };
}
