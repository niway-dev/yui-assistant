/**
 * Test doubles for the replay engine: an `AudioContext` whose clock the test
 * advances by hand, a decoder that yields synthetic 1 s blocks, and a ticker
 * the test fires. Imported by tests only.
 */

import type { CallAudioManifest, CallAudioTrack } from "@shared/types/call-audio";
import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  GainNodeLike,
} from "./audio-graph";
import type { DecodedBlock, ReplayDecoder, ReplayTrackDecoder } from "./decoder";
import type { StartTicker } from "./replay-engine";

export class FakeParam implements AudioParamLike {
  targets: { target: number; startTime: number; timeConstant: number }[] = [];
  constructor(public value: number) {}
  setTargetAtTime(target: number, startTime: number, timeConstant: number): void {
    this.targets.push({ target, startTime, timeConstant });
    this.value = target;
  }
}

export class FakeNode implements AudioNodeLike {
  connectedTo: AudioNodeLike[] = [];
  disconnected = false;
  connect(destination: AudioNodeLike): void {
    this.connectedTo.push(destination);
  }
  disconnect(): void {
    this.disconnected = true;
  }
}

export class FakeGain extends FakeNode implements GainNodeLike {
  readonly gain = new FakeParam(1);
}

export class FakeBuffer implements AudioBufferLike {
  readonly data: Float32Array;
  constructor(
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.data = new Float32Array(length);
  }
  get duration(): number {
    return this.length / this.sampleRate;
  }
  copyToChannel(source: Float32Array<ArrayBuffer>): void {
    this.data.set(source);
  }
}

export class FakeBufferSource extends FakeNode implements AudioBufferSourceNodeLike {
  buffer: FakeBuffer | null = null;
  readonly playbackRate = new FakeParam(1);
  onended: ((event: Event) => unknown) | null = null;
  started: { when: number; offset: number; duration: number | null } | null = null;
  stopped = false;
  start(when = 0, offset = 0, duration?: number): void {
    this.started = { when, offset, duration: duration ?? null };
  }
  stop(): void {
    this.stopped = true;
  }
  /** Context time at which this source finishes playing. */
  endsAt(): number {
    if (!this.started || !this.buffer) return Infinity;
    const length = this.started.duration ?? this.buffer.duration - this.started.offset;
    return this.started.when + length / this.playbackRate.value;
  }
}

export class FakeAudioContext implements AudioContextLike {
  currentTime = 0;
  readonly destination = new FakeNode();
  readonly gains: FakeGain[] = [];
  readonly sources: FakeBufferSource[] = [];
  closed = false;
  resumed = 0;

  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
  createBufferSource(): FakeBufferSource {
    const source = new FakeBufferSource();
    this.sources.push(source);
    return source;
  }
  createBuffer(_channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(length, sampleRate);
  }
  resume(): Promise<void> {
    this.resumed += 1;
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }

  /** Moves the clock and fires `onended` for sources that finished. */
  advance(seconds: number): void {
    this.currentTime += seconds;
    for (const source of this.sources) {
      if (
        !source.stopped &&
        source.started &&
        source.endsAt() <= this.currentTime &&
        source.onended
      ) {
        const onended = source.onended;
        source.onended = null;
        onended(new Event("ended"));
      }
    }
  }

  /** Sources started and not stopped, i.e. what is (or will be) audible. */
  live(): FakeBufferSource[] {
    return this.sources.filter(
      (source) => source.started && !source.stopped && source.endsAt() > this.currentTime,
    );
  }
}

export interface FakeTrackOptions {
  durationMs: number;
  /** Samples per second of the synthetic PCM; small keeps tests fast. */
  sampleRate?: number;
  /** Throw from `next()` when the block starting at this `sessionMs` is requested. */
  failAtMs?: number;
}

export class FakeTrackDecoder implements ReplayTrackDecoder {
  readonly blockStarts: number[] = [];
  yielded = 0;
  returned = 0;
  constructor(private readonly options: FakeTrackOptions) {}

  keyframeAtOrBeforeMs(ms: number): Promise<number> {
    return Promise.resolve(Math.floor(ms / 20) * 20);
  }

  blocks(startMs: number): AsyncGenerator<DecodedBlock, void, undefined> {
    this.blockStarts.push(startMs);
    return this.generate(startMs);
  }

  private async *generate(startMs: number): AsyncGenerator<DecodedBlock, void, undefined> {
    const { durationMs, failAtMs } = this.options;
    const sampleRate = this.options.sampleRate ?? 1_000;
    try {
      for (let at = startMs; at < durationMs; at += 1_000) {
        if (failAtMs !== undefined && at >= failAtMs) throw new Error("Opus decode failed");
        const lengthMs = Math.min(1_000, durationMs - at);
        this.yielded += 1;
        yield {
          startMs: at,
          sampleRate,
          samples: new Float32Array((lengthMs / 1000) * sampleRate).fill(0.5),
        };
      }
    } finally {
      this.returned += 1;
    }
  }
}

export class FakeDecoder implements ReplayDecoder {
  disposed = false;
  constructor(
    readonly durationMs: number,
    readonly tracks: FakeTrackDecoder[],
  ) {}
  dispose(): void {
    this.disposed = true;
  }
}

export function manualTicker(): { start: StartTicker; tick: () => void; stopped: () => boolean } {
  let onTick: (() => void) | null = null;
  let stopped = false;
  return {
    start: (fn) => {
      onTick = fn;
      return () => {
        stopped = true;
        onTick = null;
      };
    },
    tick: () => onTick?.(),
    stopped: () => stopped,
  };
}

export function fakeManifest(
  durationMs: number | null,
  tracks: CallAudioTrack[] = ["me", "them"],
): CallAudioManifest {
  return {
    version: 1,
    status: "complete",
    codec: "opus",
    sampleRate: 16_000,
    bitrate: 32_000,
    peaksPerSecond: 50,
    parts: [
      {
        index: 0,
        startedAt: 1_000,
        durationMs,
        tracks: tracks.map((track) => ({
          track,
          source: track === "me" ? "mic" : "system",
          device: null,
        })),
        gaps: [],
        bytes: 1_000,
        audioBytes: 1_000,
        peaksBytes: 0,
      },
    ],
  };
}

/** Lets pending promise chains (decoder `next()`, `resume()`) settle. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}
