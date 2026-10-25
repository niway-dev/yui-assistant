import type { CallAudioTrack, ReplayEngine, ReplayEngineSnapshot, ReplayRate } from "@shared/types";

export interface MockReplayEngineOptions {
  durationMs: number;
  tracks: readonly CallAudioTrack[];
  /**
   * How often the position advances while playing, in ms of wall time.
   * `null` = never on its own: a test drives it with `advance(ms)`.
   */
  tickMs?: number | null;
}

/** The mock's extra test handle: move the clock by hand. */
export interface MockReplayEngine extends ReplayEngine {
  /** Advances the playhead by `ms × rate` when playing, as `tickMs` would. */
  advance(ms: number): void;
  /** Every command received, in order, for assertions (`"seek:1000"`, `"play"`…). */
  readonly calls: readonly string[];
}

/**
 * A timer-driven stand-in for the real engine (`replay-engine.ts`, WP2): the
 * same `ReplayEngine` contract and snapshot shape, no audio. The Call replay
 * page's tests use it, and so does the page until the real engine is wired
 * in through `create-engine.ts`.
 */
export function createMockReplayEngine(options: MockReplayEngineOptions): MockReplayEngine {
  const { durationMs, tickMs = 100 } = options;
  const listeners = new Set<(snapshot: ReplayEngineSnapshot) => void>();
  const calls: string[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  let snapshot: ReplayEngineSnapshot = {
    state: "idle",
    positionMs: 0,
    durationMs,
    rate: 1,
    tracks: Object.fromEntries(
      options.tracks.map((track) => [track, { gain: 1, muted: false }]),
    ) as ReplayEngineSnapshot["tracks"],
    solo: null,
    loop: null,
    error: null,
  };

  const emit = (next: Partial<ReplayEngineSnapshot>): void => {
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) listener(snapshot);
  };

  const stopTimer = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };

  const advance = (ms: number): void => {
    if (snapshot.state !== "playing") return;
    let position = snapshot.positionMs + ms * snapshot.rate;
    if (snapshot.loop && position >= snapshot.loop[1]) position = snapshot.loop[0];
    if (position >= durationMs) {
      stopTimer();
      emit({ positionMs: durationMs, state: "ended" });
      return;
    }
    emit({ positionMs: position });
  };

  const clamp = (ms: number): number => Math.min(durationMs, Math.max(0, ms));

  return {
    calls,
    advance,
    snapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async load() {
      calls.push("load");
      emit({ state: "loading" });
      emit({ state: "ready" });
    },
    async play() {
      if (disposed) return;
      calls.push("play");
      const fromEnd = snapshot.positionMs >= durationMs;
      emit({ state: "playing", ...(fromEnd ? { positionMs: 0 } : {}) });
      stopTimer();
      if (tickMs !== null) timer = setInterval(() => advance(tickMs), tickMs);
    },
    pause() {
      calls.push("pause");
      stopTimer();
      if (snapshot.state === "playing") emit({ state: "paused" });
    },
    async seek(positionMs) {
      calls.push(`seek:${Math.round(positionMs)}`);
      const state = snapshot.state === "ended" ? "paused" : snapshot.state;
      emit({ positionMs: clamp(positionMs), state });
    },
    setRate(rate: ReplayRate) {
      calls.push(`rate:${rate}`);
      emit({ rate });
    },
    setGain(track, gain) {
      const current = snapshot.tracks[track];
      if (!current) return;
      calls.push(`gain:${track}:${gain}`);
      emit({ tracks: { ...snapshot.tracks, [track]: { ...current, gain } } });
    },
    setMuted(track, muted) {
      const current = snapshot.tracks[track];
      if (!current) return;
      calls.push(`muted:${track}:${muted}`);
      emit({ tracks: { ...snapshot.tracks, [track]: { ...current, muted } } });
    },
    setSolo(track) {
      calls.push(`solo:${track ?? "none"}`);
      emit({ solo: track });
    },
    setLoop(range) {
      calls.push(range ? `loop:${range[0]}-${range[1]}` : "loop:none");
      emit({ loop: range });
    },
    dispose() {
      disposed = true;
      stopTimer();
      listeners.clear();
    },
  };
}
