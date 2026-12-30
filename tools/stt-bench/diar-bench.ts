/**
 * Scores a speaker-diarization run per capture channel (ADR-0096).
 *
 * Stage A clustering and Stage B refinement both label each speech segment
 * with a channel-scoped `voiceId`. Cluster numbers have no inherent meaning, so
 * accuracy is permutation-invariant: predicted clusters are matched one-to-one
 * to true speakers to maximize the number of matched segments. The mic and
 * system channels are scored independently because the system track routinely
 * has several remote speakers while the mic has only one; pooling them would
 * hide a mic false split behind a multi-speaker system.
 *
 * Run: `bun tools/stt-bench/diar-bench.ts <manifest.json>`
 *
 * Manifest shape:
 * {
 *   "calls": [{
 *     "name": "call-2026-12-30-en",
 *     "truth": [{ "channel": "mic", "trueSpeaker": "A" }],
 *     "predicted": [{ "channel": "mic", "predictedSpeaker": "me:1", "latencyMs": 38 }]
 *   }]
 * }
 */
import { readFileSync } from "node:fs";

export type CallChannel = "mic" | "system";

export interface SpeakerPair {
  trueSpeaker: string;
  /** Omitted or null means no attribution was produced for the segment. */
  predictedSpeaker?: string | null;
}

export interface TruthSegment {
  trueSpeaker: string;
}

export interface PredictedSegment {
  predictedSpeaker?: string | null;
  latencyMs?: number | null;
}

export interface CallTruthSegment extends TruthSegment {
  channel: CallChannel;
}

export interface CallPredictedSegment extends PredictedSegment {
  channel: CallChannel;
}

export interface ChannelDiarizationScore {
  segments: number;
  /** Permutation-invariant accuracy in `[0, 1]`; empty channel is `1`. */
  accuracy: number;
  trueSpeakerCount: number;
  predictedSpeakerCount: number;
  /** Nearest-rank percentiles over finite, non-negative latencies; `null` when none. */
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
}

export interface CallDiarizationScore {
  mic: ChannelDiarizationScore;
  system: ChannelDiarizationScore;
  falseSplitRate: number;
}

export interface DiarizationBenchCall {
  name: string;
  truth: CallTruthSegment[];
  predicted: CallPredictedSegment[];
}

export interface DiarizationBenchManifest {
  calls: DiarizationBenchCall[];
}

export interface DiarizationBenchResult {
  calls: number;
  channels: { mic: ChannelDiarizationScore; system: ChannelDiarizationScore };
  /** Fraction of single-speaker call-channel fixtures that were split into multiple voices. */
  falseSplitRate: number;
  perCall: Array<DiarizationBenchCall & { score: CallDiarizationScore }>;
}

function assignedSpeaker(predicted: string | null | undefined): predicted is string {
  return typeof predicted === "string" && predicted.length > 0;
}

/**
 * Maximizes the number of segments whose predicted cluster is matched one-to-one
 * to its true speaker, returning matched / total. Exact branch-and-bound up to
 * 12 distinct true and predicted speakers; greedy edge selection above 12 on
 * either side. Empty returns `1`.
 */
export function optimalPermutationAccuracy(pairs: readonly SpeakerPair[]): number {
  if (pairs.length === 0) return 1;
  const trueSpeakers: string[] = [];
  const predictedSpeakers: string[] = [];
  const trueIndex = new Map<string, number>();
  const predictedIndex = new Map<string, number>();
  const entries: Array<{ trueIndex: number; predictedIndex: number | null }> = [];

  for (const pair of pairs) {
    let ti = trueIndex.get(pair.trueSpeaker);
    if (ti === undefined) {
      ti = trueSpeakers.length;
      trueIndex.set(pair.trueSpeaker, ti);
      trueSpeakers.push(pair.trueSpeaker);
    }
    let pi: number | null = null;
    if (assignedSpeaker(pair.predictedSpeaker)) {
      const existing = predictedIndex.get(pair.predictedSpeaker);
      if (existing === undefined) {
        pi = predictedSpeakers.length;
        predictedIndex.set(pair.predictedSpeaker, pi);
        predictedSpeakers.push(pair.predictedSpeaker);
      } else {
        pi = existing;
      }
    }
    entries.push({ trueIndex: ti, predictedIndex: pi });
  }

  const trueCount = trueSpeakers.length;
  const predictedCount = predictedSpeakers.length;
  if (predictedCount === 0) return 0;

  const counts = Array.from({ length: trueCount }, () =>
    Array.from({ length: predictedCount }, () => 0),
  );
  for (const entry of entries) {
    if (entry.predictedIndex !== null) {
      counts[entry.trueIndex]![entry.predictedIndex] =
        counts[entry.trueIndex]![entry.predictedIndex]! + 1;
    }
  }

  let matched = 0;
  if (Math.max(trueCount, predictedCount) <= 12) {
    // Order true speakers by their most-used cluster so a strong solution is
    // found early and the remaining-row upper bound prunes the rest.
    const rows = Array.from({ length: trueCount }, (_, i) => i).sort((a, b) => {
      const maxA = Math.max(0, ...counts[a]!);
      const maxB = Math.max(0, ...counts[b]!);
      return maxB - maxA;
    });
    const rowMax = rows.map((row) => Math.max(0, ...counts[row]!));
    const suffixMax = Array.from({ length: trueCount + 1 }, () => 0);
    for (let i = trueCount - 1; i >= 0; i -= 1) {
      suffixMax[i] = suffixMax[i + 1]! + rowMax[i]!;
    }
    const used = Array.from({ length: predictedCount }, () => false);
    let best = 0;
    const search = (position: number, current: number): void => {
      if (current + (suffixMax[position] ?? 0) <= best) return;
      if (position === trueCount) {
        best = current;
        return;
      }
      const row = rows[position]!;
      for (let p = 0; p < predictedCount; p += 1) {
        const weight = counts[row]![p]!;
        if (used[p] || weight === 0) continue;
        used[p] = true;
        search(position + 1, current + weight);
        used[p] = false;
      }
      search(position + 1, current);
    };
    search(0, 0);
    matched = best;
  } else {
    const edges: Array<{ row: number; col: number; weight: number }> = [];
    for (let r = 0; r < trueCount; r += 1) {
      for (let c = 0; c < predictedCount; c += 1) {
        const weight = counts[r]![c]!;
        if (weight > 0) edges.push({ row: r, col: c, weight });
      }
    }
    edges.sort((a, b) => b.weight - a.weight);
    const usedRows = new Set<number>();
    const usedCols = new Set<number>();
    for (const edge of edges) {
      if (usedRows.has(edge.row) || usedCols.has(edge.col)) continue;
      usedRows.add(edge.row);
      usedCols.add(edge.col);
      matched += edge.weight;
    }
  }
  return matched / pairs.length;
}

/** Fraction of single-speaker fixtures split into more than one predicted voice. */
export function falseSplitRate(
  scores: readonly Pick<ChannelDiarizationScore, "trueSpeakerCount" | "predictedSpeakerCount">[],
): number {
  const singleSpeaker = scores.filter((score) => score.trueSpeakerCount === 1);
  if (singleSpeaker.length === 0) return 0;
  const split = singleSpeaker.filter((score) => score.predictedSpeakerCount > 1).length;
  return split / singleSpeaker.length;
}

function percentileNearestRank(sorted: readonly number[], fraction: number): number {
  const rank = Math.max(1, Math.ceil(fraction * sorted.length));
  return sorted[Math.min(sorted.length - 1, rank - 1)]!;
}

function latencyPercentiles(latencies: readonly (number | null | undefined)[]): {
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
} {
  const valid = latencies
    .filter(
      (latency): latency is number =>
        typeof latency === "number" && Number.isFinite(latency) && latency >= 0,
    )
    .sort((a, b) => a - b);
  return {
    p50LatencyMs: valid.length > 0 ? percentileNearestRank(valid, 0.5) : null,
    p95LatencyMs: valid.length > 0 ? percentileNearestRank(valid, 0.95) : null,
  };
}

export function scoreChannelDiarization(
  truth: readonly TruthSegment[],
  predicted: readonly PredictedSegment[],
): ChannelDiarizationScore {
  if (truth.length !== predicted.length) {
    throw new Error(
      `scoreChannelDiarization: truth has ${truth.length} segments but predicted has ${predicted.length}`,
    );
  }
  const trueSpeakers = new Set<string>();
  const predictedSpeakers = new Set<string>();
  const pairs: SpeakerPair[] = [];
  const latencies: number[] = [];
  for (let i = 0; i < truth.length; i += 1) {
    const expected = truth[i]!;
    const actual = predicted[i]!;
    trueSpeakers.add(expected.trueSpeaker);
    if (assignedSpeaker(actual.predictedSpeaker)) predictedSpeakers.add(actual.predictedSpeaker);
    pairs.push({
      trueSpeaker: expected.trueSpeaker,
      predictedSpeaker: actual.predictedSpeaker,
    });
    const latency = actual.latencyMs;
    if (typeof latency === "number" && Number.isFinite(latency) && latency >= 0) {
      latencies.push(latency);
    }
  }
  return {
    segments: truth.length,
    accuracy: optimalPermutationAccuracy(pairs),
    trueSpeakerCount: trueSpeakers.size,
    predictedSpeakerCount: predictedSpeakers.size,
    ...latencyPercentiles(latencies),
  };
}

/** Splits a call by channel and scores each track independently. */
export function scoreCallDiarization(
  truth: readonly CallTruthSegment[],
  predicted: readonly CallPredictedSegment[],
): CallDiarizationScore {
  if (truth.length !== predicted.length) {
    throw new Error(
      `scoreCallDiarization: truth has ${truth.length} segments but predicted has ${predicted.length}`,
    );
  }
  const truthByChannel: Record<CallChannel, TruthSegment[]> = { mic: [], system: [] };
  const predictedByChannel: Record<CallChannel, PredictedSegment[]> = { mic: [], system: [] };
  for (let i = 0; i < truth.length; i += 1) {
    const expected = truth[i]!;
    const actual = predicted[i]!;
    if (expected.channel !== "mic" && expected.channel !== "system") {
      throw new Error(`scoreCallDiarization: unknown truth channel at index ${i}`);
    }
    if (actual.channel !== expected.channel) {
      throw new Error(
        `scoreCallDiarization: channel mismatch at index ${i} (truth ${expected.channel}, predicted ${actual.channel})`,
      );
    }
    truthByChannel[expected.channel].push({ trueSpeaker: expected.trueSpeaker });
    predictedByChannel[expected.channel].push({
      predictedSpeaker: actual.predictedSpeaker,
      latencyMs: actual.latencyMs,
    });
  }
  const mic = scoreChannelDiarization(truthByChannel.mic, predictedByChannel.mic);
  const system = scoreChannelDiarization(truthByChannel.system, predictedByChannel.system);
  return { mic, system, falseSplitRate: falseSplitRate([mic, system]) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseChannel(value: unknown, context: string): CallChannel {
  if (value !== "mic" && value !== "system") {
    throw new Error(`${context}: channel must be "mic" or "system"`);
  }
  return value;
}

function parseCall(raw: unknown, index: number): DiarizationBenchCall {
  const context = `calls[${index}]`;
  if (!isRecord(raw)) throw new Error(`${context} must be an object`);
  const name = typeof raw.name === "string" && raw.name.length > 0 ? raw.name : `call-${index + 1}`;
  if (!Array.isArray(raw.truth) || !Array.isArray(raw.predicted)) {
    throw new Error(`${context}: truth and predicted must be arrays`);
  }
  const truth = raw.truth.map((item, segmentIndex) => {
    const segmentContext = `${context}.truth[${segmentIndex}]`;
    if (!isRecord(item)) throw new Error(`${segmentContext} must be an object`);
    if (typeof item.trueSpeaker !== "string" || item.trueSpeaker.length === 0) {
      throw new Error(`${segmentContext}: trueSpeaker must be a non-empty string`);
    }
    return { channel: parseChannel(item.channel, segmentContext), trueSpeaker: item.trueSpeaker };
  });
  const predicted = raw.predicted.map((item, segmentIndex) => {
    const segmentContext = `${context}.predicted[${segmentIndex}]`;
    if (!isRecord(item)) throw new Error(`${segmentContext} must be an object`);
    const predictedSpeaker = item.predictedSpeaker;
    if (
      predictedSpeaker !== undefined &&
      predictedSpeaker !== null &&
      typeof predictedSpeaker !== "string"
    ) {
      throw new Error(`${segmentContext}: predictedSpeaker must be a string, null or undefined`);
    }
    const latencyMs = item.latencyMs;
    if (latencyMs !== undefined && latencyMs !== null && typeof latencyMs !== "number") {
      throw new Error(`${segmentContext}: latencyMs must be a number, null or undefined`);
    }
    return {
      channel: parseChannel(item.channel, segmentContext),
      predictedSpeaker,
      latencyMs,
    };
  });
  return { name, truth, predicted };
}

function aggregateChannelScore(
  calls: readonly (DiarizationBenchCall & { score: CallDiarizationScore })[],
  channel: CallChannel,
): ChannelDiarizationScore {
  const segments = calls.reduce((total, call) => total + call.score[channel].segments, 0);
  const accuracy =
    segments === 0
      ? 1
      : calls.reduce(
          (total, call) => total + call.score[channel].accuracy * call.score[channel].segments,
          0,
        ) / segments;
  const latencies = calls.flatMap((call) =>
    call.predicted
      .filter((segment) => segment.channel === channel)
      .map((segment) => segment.latencyMs),
  );
  return {
    segments,
    accuracy,
    trueSpeakerCount: calls.reduce(
      (total, call) => total + call.score[channel].trueSpeakerCount,
      0,
    ),
    predictedSpeakerCount: calls.reduce(
      (total, call) => total + call.score[channel].predictedSpeakerCount,
      0,
    ),
    ...latencyPercentiles(latencies),
  };
}

/** Validates and scores a parsed manifest. */
export function scoreManifest(raw: unknown): DiarizationBenchResult {
  if (!isRecord(raw) || !Array.isArray(raw.calls)) {
    throw new Error('manifest must be an object with a "calls" array');
  }
  const calls = raw.calls.map((call, index) => parseCall(call, index));
  const perCall = calls.map((call) => ({
    ...call,
    score: scoreCallDiarization(call.truth, call.predicted),
  }));
  const channelScores = perCall.flatMap((call) => [call.score.mic, call.score.system]);
  return {
    calls: calls.length,
    channels: {
      mic: aggregateChannelScore(perCall, "mic"),
      system: aggregateChannelScore(perCall, "system"),
    },
    falseSplitRate: falseSplitRate(channelScores),
    perCall,
  };
}

if (import.meta.main) {
  const manifestPath = process.argv[2];
  if (!manifestPath) {
    console.error("usage: bun tools/stt-bench/diar-bench.ts <manifest.json>");
    process.exit(2);
  }
  try {
    const raw: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
    console.log(JSON.stringify(scoreManifest(raw), null, 2));
  } catch (error) {
    console.error(
      `failed to score diarization manifest ${manifestPath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    process.exit(1);
  }
}
