/**
 * One `ReplayEngine` over a resumed call's parts (ADR-0083, spec "Playback
 * engine" → "Parts"): each part keeps its own engine (`create-engine.ts`,
 * one file, one clock), and this wrapper plays them back to back on one
 * concatenated timeline. The page cannot tell it from a single-part engine.
 *
 * - `positionMs` is global: the active part's offset plus its own position.
 * - `seek` maps a global position to (part, local ms); changing part pauses
 *   the old one and keeps playing in the new one if it was playing.
 * - When the active part ends and a later one exists, playback chains into
 *   it from its start. The time between parts is never played.
 * - Mixer commands (rate, gain, mute, solo) reach every part, so a part
 *   switch never changes what the person set.
 * - A loop (`setLoop`, global) is handed to the part it starts in; a segment
 *   never spans two parts.
 */
import type {
  CallAudioTrack,
  ReplayEngine,
  ReplayEngineSnapshot,
  ReplayEngineState,
  ReplayRate,
} from "@shared/types";

export interface ReplayEnginePart {
  /** Where the part begins on the concatenated timeline. */
  offsetMs: number;
  durationMs: number;
  engine: ReplayEngine;
}

export function createMultiPartEngine(parts: readonly ReplayEnginePart[]): ReplayEngine {
  if (parts.length === 0) throw new Error("multi-part-engine: needs at least one part");
  const listeners = new Set<(snapshot: ReplayEngineSnapshot) => void>();
  const totalMs = parts.reduce((sum, part) => sum + part.durationMs, 0);
  let active = 0;
  let loop: [number, number] | null = null;
  /** Set while chaining or switching parts, so the old part's `paused`/`ended` is not reported. */
  let switching = false;
  /** A switch that ends playing (chaining, or a seek while playing): reads as `playing` throughout. */
  let switchingPlays = false;
  let disposed = false;

  const lastIndex = parts.length - 1;
  const current = (): ReplayEnginePart => parts[active]!;

  const indexAt = (positionMs: number): number => {
    let found = 0;
    for (let i = 0; i < parts.length; i += 1) {
      if (parts[i]!.offsetMs <= positionMs) found = i;
    }
    return found;
  };

  const snapshot = (): ReplayEngineSnapshot => {
    const part = current();
    const child = part.engine.snapshot();
    const states = parts.map((entry) => entry.engine.snapshot().state);
    let state: ReplayEngineState;
    if (states.includes("error")) state = "error";
    else if (switchingPlays || (child.state === "ended" && active < lastIndex)) state = "playing";
    else if (child.state !== "playing" && states.some((v) => v === "loading" || v === "idle")) {
      state = states.every((v) => v === "idle") ? "idle" : "loading";
    } else state = child.state;
    const error =
      child.error ??
      parts.map((entry) => entry.engine.snapshot().error).find((value) => value) ??
      null;
    const localMs = child.state === "ended" ? part.durationMs : child.positionMs;
    return {
      ...child,
      state,
      positionMs: Math.min(totalMs, part.offsetMs + localMs),
      durationMs: totalMs,
      loop,
      error,
    };
  };

  const emit = (): void => {
    if (disposed) return;
    const next = snapshot();
    for (const listener of listeners) listener(next);
  };

  /** Moves playback to part `index` at `localMs`, playing there when `play` is set. */
  const switchTo = async (index: number, localMs: number, play: boolean): Promise<void> => {
    switching = true;
    switchingPlays = play;
    try {
      if (index !== active) {
        current().engine.pause();
        active = index;
      }
      await current().engine.seek(localMs);
      if (play) await current().engine.play();
    } finally {
      switching = false;
      switchingPlays = false;
    }
    emit();
  };

  const unsubscribers = parts.map((part, index) =>
    part.engine.subscribe((child) => {
      if (disposed || index !== active) return;
      if (child.state === "ended" && active < lastIndex && !switching) {
        void switchTo(active + 1, 0, true);
        return;
      }
      if (!switching) emit();
    }),
  );

  const each = (fn: (engine: ReplayEngine) => void): void => {
    for (const part of parts) fn(part.engine);
    emit();
  };

  return {
    snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async load() {
      await Promise.all(parts.map((part) => part.engine.load()));
      emit();
    },
    async play() {
      const child = current().engine.snapshot();
      // Play after the call ended starts it over from part 1.
      if (active === lastIndex && child.state === "ended" && parts.length > 1) {
        await switchTo(0, 0, true);
        return;
      }
      await current().engine.play();
    },
    pause() {
      current().engine.pause();
    },
    async seek(positionMs) {
      const clamped = Math.min(totalMs, Math.max(0, positionMs));
      const index = indexAt(clamped);
      const target = parts[index]!;
      const localMs = Math.min(target.durationMs, clamped - target.offsetMs);
      if (index === active) {
        await current().engine.seek(localMs);
        return;
      }
      const wasPlaying = current().engine.snapshot().state === "playing";
      // A loop belongs to the part it started in; a seek elsewhere drops it.
      if (loop) {
        current().engine.setLoop(null);
        loop = null;
      }
      await switchTo(index, localMs, wasPlaying);
    },
    setRate(rate: ReplayRate) {
      each((engine) => engine.setRate(rate));
    },
    setGain(track: CallAudioTrack, gain: number) {
      each((engine) => engine.setGain(track, gain));
    },
    setMuted(track: CallAudioTrack, muted: boolean) {
      each((engine) => engine.setMuted(track, muted));
    },
    setSolo(track: CallAudioTrack | null) {
      each((engine) => engine.setSolo(track));
    },
    setLoop(range) {
      loop = range;
      const index = range ? indexAt(range[0]) : -1;
      parts.forEach((part, i) => {
        if (i !== index || !range) {
          part.engine.setLoop(null);
          return;
        }
        const start = Math.max(0, range[0] - part.offsetMs);
        const end = Math.min(part.durationMs, range[1] - part.offsetMs);
        part.engine.setLoop([start, Math.max(start, end)]);
      });
      emit();
    },
    dispose() {
      disposed = true;
      for (const unsubscribe of unsubscribers) unsubscribe();
      for (const part of parts) part.engine.dispose();
      listeners.clear();
    },
  };
}
