/**
 * A resumed call's replay timeline (ADR-0083, spec "Playback engine" →
 * "Parts"): the call's parts played back to back as one concatenated
 * timeline, with a separator where each later part begins. The hours between
 * two parts are not on it.
 *
 * Inside a part, time is `t − part.startedAt` (the recorder stamps each part
 * on its own clock). On the concatenated timeline a part starts at its
 * `offsetMs`, the sum of the parts before it. A call with one part has one
 * timeline part at offset 0 starting at the call's `startedAt`, so every
 * mapping below is the identity there and phase 1 calls replay unchanged.
 */
import {
  CALL_AUDIO_TRACKS,
  PEAKS_PER_SECOND,
  callAudioTrackPosition,
  partAt,
  sessionParts,
  type CallAudioGap,
  type CallAudioPart,
  type CallAudioTrackInfo,
  type ContinuableCall,
} from "@shared/types";
import type { AskMarker, ReplaySegment } from "./replay-transcript";

const PEAK_WINDOW_MS = 1000 / PEAKS_PER_SECOND;

export interface TimelinePart {
  /** The call's own part index (0-based). */
  index: number;
  /** Epoch ms the part started. */
  startedAt: number;
  /** Where the part begins on the concatenated timeline. */
  offsetMs: number;
  durationMs: number;
}

export interface CallTimeline {
  parts: TimelinePart[];
  durationMs: number;
}

function concatenate(parts: readonly Omit<TimelinePart, "offsetMs">[]): CallTimeline {
  let offsetMs = 0;
  const placed = [...parts]
    .sort((a, b) => a.index - b.index)
    .map((part) => {
      const at = offsetMs;
      offsetMs += part.durationMs;
      return { ...part, offsetMs: at };
    });
  return { parts: placed, durationMs: offsetMs };
}

/** The timeline the audio plays: the recorded parts, in order. */
export function timelineFromAudio(parts: readonly CallAudioPart[]): CallTimeline {
  return concatenate(
    parts.map((part) => ({
      index: part.index,
      startedAt: part.startedAt,
      durationMs: part.durationMs ?? 0,
    })),
  );
}

/** The timeline of a call without audio: its parts by the wall clock, the open one up to `now`. */
export function timelineFromCall(call: ContinuableCall, now: number = Date.now()): CallTimeline {
  return concatenate(
    sessionParts(call).map((part) => ({
      index: part.index,
      startedAt: part.startedAt,
      durationMs: Math.max(0, (part.endedAt ?? now) - part.startedAt),
    })),
  );
}

/**
 * Where the epoch-ms instant `t` sits on the concatenated timeline. An instant
 * past the end of a part that is not the last (a transcript line landing
 * after its part's audio stopped) is held at that part's end, never pushed
 * into the next part.
 */
export function toTimelineMs(timeline: CallTimeline, t: number): number {
  const { index, offsetMs } = partAt(timeline.parts, t);
  const position = timeline.parts.findIndex((part) => part.index === index);
  const part = timeline.parts[position];
  if (!part) return Math.max(0, t);
  const last = position === timeline.parts.length - 1;
  return part.offsetMs + (last ? offsetMs : Math.min(offsetMs, part.durationMs));
}

/** The part playing at `positionMs` on the concatenated timeline, and how far into it. A boundary belongs to the part that starts there. */
export function timelinePartAt(
  timeline: CallTimeline,
  positionMs: number,
): { part: TimelinePart; position: number; localMs: number } | null {
  let position = -1;
  for (let i = 0; i < timeline.parts.length; i += 1) {
    if (timeline.parts[i]!.offsetMs <= positionMs) position = i;
  }
  if (position < 0) position = 0;
  const part = timeline.parts[position];
  if (!part) return null;
  return {
    part,
    position,
    localMs: Math.min(part.durationMs, Math.max(0, positionMs - part.offsetMs)),
  };
}

export interface PartSeparator {
  /** The call's part index (0-based): "Part {index + 1}". */
  index: number;
  atMs: number;
  /** Epoch ms the part resumed: the label's wall clock. */
  startedAt: number;
}

/** One separator per part after the first. Empty for a call with one part. */
export function partSeparators(timeline: CallTimeline): PartSeparator[] {
  return timeline.parts
    .slice(1)
    .map((part) => ({ index: part.index, atMs: part.offsetMs, startedAt: part.startedAt }));
}

/**
 * Segments built on the call's `startedAt` (`segmentsFromEvents`) moved onto
 * the concatenated timeline. A segment keeps its length, and its words move
 * with it. Unchanged for one part.
 */
export function remapSegments(
  segments: readonly ReplaySegment[],
  callStartedAt: number,
  timeline: CallTimeline,
): readonly ReplaySegment[] {
  if (timeline.parts.length <= 1) return segments;
  return segments
    .map((segment) => {
      const startMs = toTimelineMs(timeline, callStartedAt + segment.startMs);
      // Its words (also `sessionMs`) move by the same amount, so the karaoke stays on them.
      const shift = startMs - segment.startMs;
      return {
        ...segment,
        startMs,
        endMs: segment.endMs + shift,
        ...(segment.words
          ? {
              words: segment.words.map((word) => ({
                ...word,
                startMs: word.startMs + shift,
                endMs: word.endMs + shift,
              })),
            }
          : {}),
      };
    })
    .sort((a, b) => a.startMs - b.startMs || a.track.localeCompare(b.track));
}

/** Ask markers moved the same way. Unchanged for one part. */
export function remapMarkers(
  markers: readonly AskMarker[],
  callStartedAt: number,
  timeline: CallTimeline,
): readonly AskMarker[] {
  if (timeline.parts.length <= 1) return markers;
  return markers.map((marker) => ({
    ...marker,
    atMs: toTimelineMs(timeline, callStartedAt + marker.atMs),
  }));
}

/**
 * The recorded parts as one part the lanes can draw: durations and sizes
 * summed, gaps moved by each part's offset, and the tracks any part recorded
 * (a track a part lacks is a `not-captured` gap over that part). The single
 * part itself when there is one.
 */
export function combinedPart(parts: readonly CallAudioPart[]): CallAudioPart | null {
  const first = parts[0];
  if (!first) return null;
  if (parts.length === 1) return first;
  const timeline = timelineFromAudio(parts);
  const tracks = unionTracks(parts);
  const gaps: CallAudioGap[] = [];
  const sum = (pick: (part: CallAudioPart) => number | null): number | null =>
    parts.every((part) => pick(part) !== null)
      ? parts.reduce((total, part) => total + (pick(part) ?? 0), 0)
      : null;
  for (const part of parts) {
    const placed = timeline.parts.find((entry) => entry.index === part.index)!;
    for (const gap of part.gaps) {
      gaps.push({
        ...gap,
        startMs: gap.startMs + placed.offsetMs,
        endMs: gap.endMs + placed.offsetMs,
      });
    }
    for (const info of tracks) {
      if (callAudioTrackPosition(part, info.track) >= 0) continue;
      gaps.push({
        track: info.track,
        startMs: placed.offsetMs,
        endMs: placed.offsetMs + placed.durationMs,
        reason: "not-captured",
      });
    }
  }
  return {
    index: first.index,
    startedAt: first.startedAt,
    durationMs: timeline.durationMs,
    tracks,
    gaps: gaps.sort((a, b) => a.startMs - b.startMs),
    bytes: sum((part) => part.bytes),
    audioBytes: sum((part) => part.audioBytes),
    peaksBytes: sum((part) => part.peaksBytes),
  };
}

function unionTracks(parts: readonly CallAudioPart[]): CallAudioTrackInfo[] {
  const tracks: CallAudioTrackInfo[] = [];
  for (const track of CALL_AUDIO_TRACKS) {
    for (const part of parts) {
      const info = part.tracks.find((entry) => entry.track === track);
      if (info) {
        tracks.push(info);
        break;
      }
    }
  }
  return tracks;
}

/**
 * Each part's `peaks.bin` laid end to end in the combined part's track
 * layout, so window `i` is `i × 20 ms` on the concatenated timeline. A part
 * whose peaks are missing or short is padded with silence to its length.
 */
export function concatPeaks(
  parts: readonly CallAudioPart[],
  peaks: readonly (Int8Array | null)[],
): Int8Array | null {
  if (parts.length === 0) return null;
  if (parts.length === 1) return peaks[0] ?? null;
  const tracks = unionTracks(parts);
  const rowsOf = (part: CallAudioPart): number =>
    Math.ceil(Math.max(0, part.durationMs ?? 0) / PEAK_WINDOW_MS);
  const total = parts.reduce((sum, part) => sum + rowsOf(part), 0);
  const out = new Int8Array(total * tracks.length);
  let row = 0;
  parts.forEach((part, i) => {
    const source = peaks[i];
    const rows = rowsOf(part);
    const count = part.tracks.length;
    if (source && count > 0) {
      const available = Math.min(rows, Math.floor(source.length / count));
      tracks.forEach((info, target) => {
        const from = callAudioTrackPosition(part, info.track);
        if (from < 0) return;
        for (let r = 0; r < available; r += 1) {
          out[(row + r) * tracks.length + target] = source[r * count + from] ?? 0;
        }
      });
    }
    row += rows;
  });
  return out;
}
