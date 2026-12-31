import { Easing, interpolate, spring } from "remotion";

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

export const sec = (seconds: number): number => Math.round(seconds * FPS);

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 0 to 1 between two frames, eased in and out, clamped outside them. */
export const ramp = (frame: number, from: number, to: number): number =>
  interpolate(frame, [from, to], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });

/** 0 to 1 at a constant speed: typing, streaming, clocks. */
export const linear = (frame: number, from: number, to: number): number =>
  interpolate(frame, [from, to], [0, 1], clamp);

/** A soft entrance from `at`, with no overshoot. */
export const enter = (frame: number, at: number): number =>
  spring({ frame: frame - at, fps: FPS, config: { damping: 200 } });

export const mix = (from: number, to: number, t: number): number => from + (to - from) * t;

/** The first part of `text`, cut at a word so a caption never shows half a word. */
export function wordsUpTo(text: string, progress: number): string {
  const words = text.split(" ");
  return words.slice(0, Math.round(words.length * progress)).join(" ");
}
