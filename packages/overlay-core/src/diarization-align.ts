/**
 * Stage B offline diarization alignment (ADR-0095): parse
 * `sherpa-onnx-offline-speaker-diarization` stdout, match offline clusters to
 * the live `VoiceId`s they overlap so user names survive refinement, and align
 * offline spans to speech events.
 *
 * Pure and deterministic. No Node or Electron import.
 */

import type { SessionEvent, SpeechEvent, Speaker, VoiceId } from "./session-context";
import { isVoiceId } from "./session-context";
import { speechSpeakerKey, voiceChannel, voiceNumber } from "./speakers";

/** One offline diarization span from stdout, in ms relative to the analysed track. */
export interface OfflineDiarizationSpan {
  startMs: number;
  endMs: number;
  /** `speaker_<N>` number, e.g. `speaker_00` → `0`. */
  clusterId: number;
}

/** Overlap in ms between one offline cluster and one live `VoiceId` on the same channel. */
export interface OfflineClusterOverlap {
  clusterId: number;
  /** Live `VoiceId` on the channel; omitted when the overlap has no usable live attribution. */
  voiceId?: VoiceId;
  overlapMs: number;
}

/** Learned alignment of one speech event to its dominant offline cluster. */
export interface AlignedOfflineEvent {
  /** `speechSpeakerKey(event)` — `<t>:<speaker>`, the `speakers.json.refined` key. */
  key: string;
  clusterId: number;
  voiceId: VoiceId;
  /** Overlap between the event's speech intervals and its dominant cluster, in ms. */
  overlapMs: number;
}

export interface OfflineAlignmentResult {
  /** Every offline cluster → the call-wide `VoiceId` it maps to. */
  clusterToVoiceId: ReadonlyMap<number, VoiceId>;
  /** Per-event alignments, in input event order. */
  alignments: readonly AlignedOfflineEvent[];
  /** `<t>:<speaker>` → assigned `VoiceId` for every aligned (non-echo, overlapping) event. */
  refined: Record<string, VoiceId>;
}

export interface AlignOfflineSpansInput {
  channel: Speaker;
  /** Epoch ms at which the analysed part's audio started. */
  partStartedAt: number;
  events: readonly SessionEvent[];
  spans: readonly OfflineDiarizationSpan[];
  /** Live `VoiceId`s known on the channel even if none of the events here carries them. */
  existingLiveVoiceIds?: readonly VoiceId[];
  /** `VoiceId`s that must never be allocated to an unmatched offline cluster. */
  reservedVoiceIds?: readonly VoiceId[];
}

const SHERPA_SPAN_PATTERN = /^\s*(\d+(?:\.\d+)?)\s+--\s+(\d+(?:\.\d+)?)\s+speaker_(\d+)\b/;
const FALLBACK_EVENT_DURATION_MS = 2000;

/** Parses `sherpa-onnx-offline-speaker-diarization` stdout into ms spans; drops empty/inverted spans. */
export function parseSherpaDiarizationOutput(stdout: string): OfflineDiarizationSpan[] {
  const spans: OfflineDiarizationSpan[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = SHERPA_SPAN_PATTERN.exec(line);
    if (!match) continue;
    const startMs = Math.round(Number(match[1]) * 1000);
    const endMs = Math.round(Number(match[2]) * 1000);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    spans.push({ startMs, endMs, clusterId: Number(match[3]) });
  }
  return spans;
}

function isChannelVoiceId(voiceId: unknown, channel: Speaker): voiceId is VoiceId {
  return isVoiceId(voiceId) && voiceChannel(voiceId) === channel;
}

/**
 * Greedy 1-to-1 match of offline clusters to live `VoiceId`s by overlap.
 * Candidate pairs with positive overlap on `channel` are taken in descending
 * overlap order (tie-break: lower `clusterId`, then lower `voiceNumber`).
 * Every remaining cluster takes the next free `${channel}:N`, starting above
 * the highest voice number used on the channel or reserved for it.
 */
export function matchOfflineClustersToLive(
  overlapMatrix: readonly OfflineClusterOverlap[],
  channel: Speaker,
  reservedVoiceIds: readonly VoiceId[] = [],
): Map<number, VoiceId> {
  const clusterIds = new Set<number>();
  const knownChannelVoices = new Set<VoiceId>();
  const candidates: Array<{ clusterId: number; voiceId: VoiceId; overlapMs: number }> = [];

  for (const entry of overlapMatrix) {
    clusterIds.add(entry.clusterId);
    if (!isChannelVoiceId(entry.voiceId, channel)) continue;
    knownChannelVoices.add(entry.voiceId);
    if (Number.isFinite(entry.overlapMs) && entry.overlapMs > 0) {
      candidates.push({
        clusterId: entry.clusterId,
        voiceId: entry.voiceId,
        overlapMs: entry.overlapMs,
      });
    }
  }

  candidates.sort(
    (a, b) =>
      b.overlapMs - a.overlapMs ||
      a.clusterId - b.clusterId ||
      voiceNumber(a.voiceId) - voiceNumber(b.voiceId),
  );

  let maxUsedNumber = 0;
  for (const voiceId of knownChannelVoices) {
    maxUsedNumber = Math.max(maxUsedNumber, voiceNumber(voiceId));
  }
  for (const voiceId of reservedVoiceIds) {
    if (!isChannelVoiceId(voiceId, channel)) continue;
    maxUsedNumber = Math.max(maxUsedNumber, voiceNumber(voiceId));
  }

  const result = new Map<number, VoiceId>();
  const usedVoices = new Set<VoiceId>();
  for (const candidate of candidates) {
    if (result.has(candidate.clusterId) || usedVoices.has(candidate.voiceId)) continue;
    result.set(candidate.clusterId, candidate.voiceId);
    usedVoices.add(candidate.voiceId);
  }

  let nextFree = maxUsedNumber + 1;
  const unmatched = [...clusterIds]
    .filter((clusterId) => !result.has(clusterId))
    .sort((a, b) => a - b);
  for (const clusterId of unmatched) {
    result.set(clusterId, `${channel}:${nextFree}` as VoiceId);
    nextFree += 1;
  }

  return result;
}

interface TimeInterval {
  startMs: number;
  endMs: number;
}

/** Speech intervals of an event relative to the part start: valid word spans, else the event duration. */
function eventIntervals(event: SpeechEvent, partStartedAt: number): TimeInterval[] {
  const base = event.t - partStartedAt;
  const wordIntervals: TimeInterval[] = [];
  for (const word of event.words ?? []) {
    if (!Number.isFinite(word.s) || !Number.isFinite(word.e) || !(word.e > word.s)) {
      continue;
    }
    wordIntervals.push({ startMs: base + word.s, endMs: base + word.e });
  }
  if (wordIntervals.length > 0) return wordIntervals;

  const durationMs =
    event.durationMs !== undefined && Number.isFinite(event.durationMs)
      ? event.durationMs
      : FALLBACK_EVENT_DURATION_MS;
  if (!Number.isFinite(base) || !(durationMs > 0)) return [];
  return [{ startMs: base, endMs: base + durationMs }];
}

function overlapMs(a: TimeInterval, b: TimeInterval): number {
  return Math.max(0, Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs));
}

function eventClusterOverlaps(
  intervals: readonly TimeInterval[],
  spansByCluster: ReadonlyMap<number, readonly OfflineDiarizationSpan[]>,
): Map<number, number> {
  const totals = new Map<number, number>();
  for (const [clusterId, spans] of spansByCluster) {
    let total = 0;
    for (const interval of intervals) {
      for (const span of spans) {
        total += overlapMs(interval, { startMs: span.startMs, endMs: span.endMs });
      }
    }
    totals.set(clusterId, total);
  }
  return totals;
}

/**
 * Aligns offline spans (ms from the part start) to speech events on
 * `channel`, ignoring echo-flagged events and events with zero overlap.
 *
 * Each event is attributed to the offline cluster with the greatest overlap
 * over its valid word intervals (falling back to its duration when it has no
 * valid word spans). Clusters then match the live `event.voiceId`s they
 * overlap most with, and unmatched clusters receive fresh channel-scoped IDs.
 */
export function alignOfflineSpansToEvents(input: AlignOfflineSpansInput): OfflineAlignmentResult {
  const { channel, partStartedAt, events, spans } = input;
  const spansByCluster = new Map<number, OfflineDiarizationSpan[]>();
  for (const span of spans) {
    if (
      !Number.isFinite(span.startMs) ||
      !Number.isFinite(span.endMs) ||
      !(span.endMs > span.startMs)
    ) {
      continue;
    }
    const list = spansByCluster.get(span.clusterId);
    if (list) list.push(span);
    else spansByCluster.set(span.clusterId, [span]);
  }

  const matrix = new Map<number, Map<VoiceId, number>>();
  const liveVoices = new Set<VoiceId>();
  for (const voiceId of input.existingLiveVoiceIds ?? []) {
    if (isChannelVoiceId(voiceId, channel)) liveVoices.add(voiceId);
  }

  const pendingAlignments: Array<{
    key: string;
    clusterId: number;
    overlapMs: number;
  }> = [];

  for (const event of events) {
    if (event.kind !== "speech" || event.speaker !== channel || event.echo === true) continue;
    const intervals = eventIntervals(event, partStartedAt);
    if (intervals.length === 0) continue;
    const overlaps = eventClusterOverlaps(intervals, spansByCluster);

    const liveVoiceId = isChannelVoiceId(event.voiceId, channel) ? event.voiceId : null;
    if (liveVoiceId !== null) {
      liveVoices.add(liveVoiceId);
      for (const [clusterId, value] of overlaps) {
        let row = matrix.get(clusterId);
        if (!row) {
          row = new Map<VoiceId, number>();
          matrix.set(clusterId, row);
        }
        row.set(liveVoiceId, (row.get(liveVoiceId) ?? 0) + value);
      }
    }

    let dominantClusterId: number | null = null;
    let dominantOverlap = 0;
    for (const clusterId of [...overlaps.keys()].sort((a, b) => a - b)) {
      const total = overlaps.get(clusterId)!;
      if (total > dominantOverlap) {
        dominantOverlap = total;
        dominantClusterId = clusterId;
      }
    }
    if (dominantClusterId === null) continue;
    pendingAlignments.push({
      key: speechSpeakerKey(event),
      clusterId: dominantClusterId,
      overlapMs: dominantOverlap,
    });
  }

  const overlapMatrix: OfflineClusterOverlap[] = [];
  for (const clusterId of [...spansByCluster.keys()].sort((a, b) => a - b)) {
    if (liveVoices.size === 0) {
      overlapMatrix.push({ clusterId, overlapMs: 0 });
      continue;
    }
    const row = matrix.get(clusterId);
    for (const voiceId of liveVoices) {
      overlapMatrix.push({
        clusterId,
        voiceId,
        overlapMs: row?.get(voiceId) ?? 0,
      });
    }
  }

  const clusterToVoiceId = matchOfflineClustersToLive(
    overlapMatrix,
    channel,
    input.reservedVoiceIds,
  );

  const refined: Record<string, VoiceId> = {};
  const alignments: AlignedOfflineEvent[] = [];
  for (const pending of pendingAlignments) {
    const voiceId = clusterToVoiceId.get(pending.clusterId);
    if (!voiceId) continue;
    refined[pending.key] = voiceId;
    alignments.push({
      key: pending.key,
      clusterId: pending.clusterId,
      voiceId,
      overlapMs: pending.overlapMs,
    });
  }

  return { clusterToVoiceId, alignments, refined };
}
