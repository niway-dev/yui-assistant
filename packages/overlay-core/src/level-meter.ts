/**
 * Level metering with decay.
 *
 * New to this phase: Phase 4's renderer-side meter reads a live
 * `AnalyserNode` continuously, so it never needs a "the channel just went
 * quiet" state of its own — there is always a fresh reading. This package's
 * version has no such guarantee: a channel that simply stops being fed audio
 * (capture stopped, device unplugged, permission revoked mid-session) must
 * still read as *falling toward zero*, not frozen at its last value, when
 * nobody calls {@link pushLevelSample} for a while.
 *
 * Design: {@link pushLevelSample} records a real reading and its timestamp —
 * ground truth, applied directly. {@link readLevel} is the query a caller
 * makes on its own clock (e.g. a UI tick); if no fresh sample has arrived
 * recently, it returns a linearly decayed value approaching (and eventually
 * reaching exactly) zero, entirely from elapsed time — no polling loop or
 * timer owned by this module.
 */

export interface LevelMeterConfig {
  /**
   * How long, in milliseconds, a level takes to decay fully to zero once
   * sampling stops. Short enough to read as "this channel stopped" rather
   * than "frozen," long enough not to flicker between two real samples
   * arriving at a normal polling cadence (Phase 4's own meter polls at
   * 10 Hz / 100 ms intervals) — 400 ms is a small, reasoned multiple of that.
   */
  decayToZeroMs: number;
}

export const DEFAULT_LEVEL_METER_CONFIG: LevelMeterConfig = {
  decayToZeroMs: 400,
};

export interface LevelMeterState {
  level: number;
  lastUpdatedAtMs: number;
}

export function createLevelMeterState(): LevelMeterState {
  return { level: 0, lastUpdatedAtMs: 0 };
}

/** Records a fresh reading (e.g. this frame's RMS). Ground truth — applied directly, not blended with any prior decay. */
export function pushLevelSample(
  _state: LevelMeterState,
  level: number,
  nowMs: number,
): LevelMeterState {
  return { level: Math.max(0, level), lastUpdatedAtMs: nowMs };
}

/**
 * Reads the current level at `nowMs`. Decays linearly toward zero the longer
 * it has been since the last real sample, reaching exactly 0 once
 * `decayToZeroMs` has elapsed. `nowMs` before the last sample (a caller
 * error, e.g. a clock that went backwards) is clamped to "no time elapsed"
 * rather than producing a level above what was actually sampled.
 */
export function readLevel(
  state: LevelMeterState,
  nowMs: number,
  config: LevelMeterConfig = DEFAULT_LEVEL_METER_CONFIG,
): number {
  const elapsedMs = Math.max(0, nowMs - state.lastUpdatedAtMs);
  if (elapsedMs <= 0) return state.level;
  if (elapsedMs >= config.decayToZeroMs) return 0;
  const remainingFraction = 1 - elapsedMs / config.decayToZeroMs;
  return state.level * remainingFraction;
}
