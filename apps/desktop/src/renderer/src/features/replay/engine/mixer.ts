/**
 * Pure mixer state for the replay's two lanes: per-track gain and mute, one
 * optional solo. The engine turns the resolved gains into `GainNode` ramps.
 */

import type { CallAudioTrack } from "@shared/types/call-audio";

export interface TrackMix {
  gain: number;
  muted: boolean;
}

export interface MixerState {
  tracks: Partial<Record<CallAudioTrack, TrackMix>>;
  solo: CallAudioTrack | null;
}

/** Time constant for gain changes; short enough to feel instant, long enough not to click. */
export const GAIN_TIME_CONSTANT_S = 0.01;

export function clampGain(gain: number): number {
  if (!Number.isFinite(gain)) return 1;
  return Math.min(Math.max(gain, 0), 1);
}

export function initialMixer(tracks: readonly CallAudioTrack[]): MixerState {
  const mix: Partial<Record<CallAudioTrack, TrackMix>> = {};
  for (const track of tracks) mix[track] = { gain: 1, muted: false };
  return { tracks: mix, solo: null };
}

/**
 * The gain each present track plays at. Mute always silences its own track;
 * a solo silences every other track (and a muted soloed track stays silent).
 */
export function resolveTrackGains(state: MixerState): Partial<Record<CallAudioTrack, number>> {
  const out: Partial<Record<CallAudioTrack, number>> = {};
  for (const [track, mix] of Object.entries(state.tracks) as [CallAudioTrack, TrackMix][]) {
    const soloedAway = state.solo !== null && state.solo !== track;
    out[track] = mix.muted || soloedAway ? 0 : clampGain(mix.gain);
  }
  return out;
}

export function withGain(state: MixerState, track: CallAudioTrack, gain: number): MixerState {
  const current = state.tracks[track];
  if (!current) return state;
  return { ...state, tracks: { ...state.tracks, [track]: { ...current, gain: clampGain(gain) } } };
}

export function withMuted(state: MixerState, track: CallAudioTrack, muted: boolean): MixerState {
  const current = state.tracks[track];
  if (!current) return state;
  return { ...state, tracks: { ...state.tracks, [track]: { ...current, muted } } };
}

/** Soloing a track that is not in the file is ignored. */
export function withSolo(state: MixerState, solo: CallAudioTrack | null): MixerState {
  if (solo !== null && !state.tracks[solo]) return state;
  return { ...state, solo };
}
