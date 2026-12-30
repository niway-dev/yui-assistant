/**
 * Online speaker clustering per capture channel (ADR-0095, Stage A).
 *
 * Pure, deterministic and in-memory only: centroids live for one session and
 * are never persisted. Stage A assigns a final segment through `assign`
 * (mutating the clusters); live captions preview a speaker through
 * `previewAssign`, which is strictly read-only — it never spawns a cluster,
 * never updates a centroid and never touches the two-hit candidate buffer.
 *
 * `initialNextIndex` keeps continued sessions collision-free: a resumed call
 * passes `maxUsedVoiceNumber + 1` so new voices never reuse a `VoiceId` a
 * person already named in an earlier part.
 */

import type { Speaker, VoiceId } from "./session-context";
import { cosineSimilarity, l2Normalize } from "./speaker-embedding-port";

export interface ClustererConfig {
  /** Cosine similarity a segment needs to join an existing cluster. */
  matchThreshold: number;
  /** Cosine similarity required before a matched segment moves the centroid. */
  updateThreshold: number;
  /** Segments shorter than this are ignored entirely. */
  minMatchDurationMs: number;
  /** Minimum duration to spawn a brand-new cluster (or the first cluster). */
  minSpawnDurationMs: number;
  /** Minimum duration for a matched segment to update its centroid. */
  minUpdateDurationMs: number;
  /** Hard cap of live clusters per channel. */
  maxSpeakers: number;
  /** When true, outliers below `matchThreshold` need a second hit before spawning. */
  requireSecondHitToSpawn: boolean;
  /** Duration at which a very dissimilar outlier may spawn alone despite two-hit mode. */
  strongSingleHitDurationMs: number;
  /** Similarity below which that long single hit may spawn alone. */
  strongSingleHitMaxSim: number;
  /** Similarity to a pending candidate that confirms a two-hit spawn. */
  candidateMatchThreshold: number;
  /** Minimum caption duration before `previewAssign` may attribute a speaker. */
  previewMinDurationMs: number;
  /** Extra similarity above `matchThreshold` a preview needs. */
  previewThresholdDelta: number;
  /** Minimum gap between best and second-best similarity a preview needs with 2+ clusters. */
  previewMinMargin: number;
}

const THEM_CONFIG: ClustererConfig = {
  matchThreshold: 0.5,
  updateThreshold: 0.6,
  minMatchDurationMs: 400,
  minSpawnDurationMs: 800,
  minUpdateDurationMs: 1200,
  maxSpeakers: 12,
  requireSecondHitToSpawn: false,
  strongSingleHitDurationMs: 2000,
  strongSingleHitMaxSim: 0.3,
  candidateMatchThreshold: 0.55,
  previewMinDurationMs: 1200,
  previewThresholdDelta: 0.08,
  previewMinMargin: 0.08,
};

const ME_CONFIG: ClustererConfig = {
  ...THEM_CONFIG,
  matchThreshold: 0.4,
  updateThreshold: 0.55,
  requireSecondHitToSpawn: true,
};

/** Per-channel presets. Mic (`me`) uses looser thresholds plus two-hit spawn confirmation. */
export const DEFAULT_CLUSTERER_CONFIG: Readonly<Record<Speaker, ClustererConfig>> = {
  me: ME_CONFIG,
  them: THEM_CONFIG,
};

export interface OnlineSpeakerClustererOptions {
  /**
   * First number a newly spawned cluster may take (integer `>= 1`, default
   * `1`). Continued sessions pass the highest already-used voice number plus
   * one so a new voice never collides with an existing `VoiceId`.
   */
  initialNextIndex?: number;
  /** Partial overrides layered over the channel preset (mainly for calibration and tests). */
  config?: Partial<ClustererConfig>;
}

const SHORT_MATCH_MARGIN = 0.08;
const MAX_CENTROID_WEIGHT_MS = 5000;
const MAX_PENDING_CANDIDATES = 4;

interface VoiceCluster {
  voiceId: VoiceId;
  /** Unit-length centroid used for similarity comparisons. */
  centroid: Float32Array;
  /** Duration-weighted sum of member embeddings; the centroid is its L2 norm. */
  weightedSum: Float32Array;
  sampleCount: number;
  totalDurationMs: number;
}

interface PendingCandidate {
  unit: Float32Array;
  durationMs: number;
}

interface ClusterRanking {
  bestIndex: number;
  bestSim: number;
  secondBestSim: number;
}

/** Validates and L2-normalizes an embedding; `null` for empty, zero-norm or non-finite input. */
function prepareEmbedding(embedding: Float32Array): Float32Array | null {
  if (embedding.length === 0) return null;
  let sumSquares = 0;
  for (let i = 0; i < embedding.length; i += 1) {
    const value = embedding[i]!;
    if (!Number.isFinite(value)) return null;
    sumSquares += value * value;
  }
  if (sumSquares === 0 || !Number.isFinite(sumSquares)) return null;
  const norm = Math.sqrt(sumSquares);
  const unit = new Float32Array(embedding.length);
  for (let i = 0; i < embedding.length; i += 1) {
    unit[i] = embedding[i]! / norm;
  }
  return unit;
}

function cappedWeight(durationMs: number): number {
  return Math.min(durationMs, MAX_CENTROID_WEIGHT_MS);
}

export class OnlineSpeakerClusterer {
  readonly channel: Speaker;
  readonly config: ClustererConfig;
  private readonly clusters: VoiceCluster[] = [];
  private readonly candidates: PendingCandidate[] = [];
  private nextIndex: number;

  constructor(channel: Speaker, options: OnlineSpeakerClustererOptions = {}) {
    const { initialNextIndex } = options;
    if (
      initialNextIndex !== undefined &&
      (!Number.isInteger(initialNextIndex) || initialNextIndex < 1)
    ) {
      throw new RangeError(`initialNextIndex must be an integer >= 1, got ${initialNextIndex}`);
    }
    this.channel = channel;
    this.config = { ...DEFAULT_CLUSTERER_CONFIG[channel], ...options.config };
    this.nextIndex = initialNextIndex ?? 1;
  }

  /** Number of live clusters on this channel. */
  clusterCount(): number {
    return this.clusters.length;
  }

  /** Current cluster `VoiceId`s in spawn order. */
  voiceIds(): readonly VoiceId[] {
    return this.clusters.map((cluster) => cluster.voiceId);
  }

  /**
   * Assigns a final segment to a cluster, spawning one when allowed. Mutates
   * centroids, the candidate buffer and `nextIndex`; callers use this only for
   * durable finals.
   */
  assign(embedding: Float32Array, durationMs: number): VoiceId | undefined {
    const unit = prepareEmbedding(embedding);
    if (!unit || !Number.isFinite(durationMs)) return undefined;

    if (this.clusters.length === 0) {
      if (durationMs >= this.config.minSpawnDurationMs) return this.spawn(unit, durationMs).voiceId;
      return undefined;
    }
    if (unit.length !== this.clusters[0]!.centroid.length) return undefined;
    if (durationMs < this.config.minMatchDurationMs) return undefined;

    const ranking = this.rankClusters(unit);
    const bestCluster = this.clusters[ranking.bestIndex]!;

    if (durationMs < this.config.minSpawnDurationMs) {
      if (ranking.bestSim >= this.config.matchThreshold + SHORT_MATCH_MARGIN) {
        this.touch(bestCluster, durationMs);
        return bestCluster.voiceId;
      }
      return undefined;
    }

    if (ranking.bestSim >= this.config.matchThreshold) {
      this.touch(bestCluster, durationMs);
      if (
        ranking.bestSim >= this.config.updateThreshold &&
        durationMs >= this.config.minUpdateDurationMs
      ) {
        this.addToCentroid(bestCluster, unit, durationMs);
      }
      return bestCluster.voiceId;
    }

    if (this.clusters.length >= this.config.maxSpeakers) {
      this.touch(bestCluster, durationMs);
      return bestCluster.voiceId;
    }

    if (
      !this.config.requireSecondHitToSpawn ||
      (durationMs >= this.config.strongSingleHitDurationMs &&
        ranking.bestSim < this.config.strongSingleHitMaxSim)
    ) {
      return this.spawn(unit, durationMs).voiceId;
    }

    const confirmedIndex = this.findCandidateMatch(unit);
    if (confirmedIndex >= 0) {
      const candidate = this.candidates.splice(confirmedIndex, 1)[0]!;
      return this.spawnFromCandidate(candidate, unit, durationMs).voiceId;
    }
    this.candidates.push({ unit, durationMs });
    while (this.candidates.length > MAX_PENDING_CANDIDATES) this.candidates.shift();
    return undefined;
  }

  /**
   * Preview-only match for a provisional live caption. Strictly read-only:
   * never spawns a cluster, never updates a centroid, never touches the
   * candidate buffer and never falls back to a nearest cluster under
   * `maxSpeakers`. Returns `null` unless the embedding clears the preview
   * threshold and (with two or more clusters) the margin over the runner-up.
   */
  previewAssign(embedding: Float32Array, durationMs: number): VoiceId | null {
    if (this.clusters.length === 0) return null;
    if (!Number.isFinite(durationMs) || durationMs < this.config.previewMinDurationMs) return null;
    const unit = prepareEmbedding(embedding);
    if (!unit) return null;
    if (unit.length !== this.clusters[0]!.centroid.length) return null;

    const ranking = this.rankClusters(unit);
    if (ranking.bestSim < this.config.matchThreshold + this.config.previewThresholdDelta) {
      return null;
    }
    if (
      this.clusters.length >= 2 &&
      ranking.bestSim - ranking.secondBestSim < this.config.previewMinMargin
    ) {
      return null;
    }
    return this.clusters[ranking.bestIndex]!.voiceId;
  }

  private rankClusters(unit: Float32Array): ClusterRanking {
    let bestIndex = 0;
    let bestSim = -Infinity;
    let secondBestSim = -Infinity;
    for (let i = 0; i < this.clusters.length; i += 1) {
      const sim = cosineSimilarity(unit, this.clusters[i]!.centroid);
      if (sim > bestSim) {
        secondBestSim = bestSim;
        bestSim = sim;
        bestIndex = i;
      } else if (sim > secondBestSim) {
        secondBestSim = sim;
      }
    }
    return { bestIndex, bestSim, secondBestSim };
  }

  private findCandidateMatch(unit: Float32Array): number {
    let bestIndex = -1;
    let bestSim = this.config.candidateMatchThreshold;
    for (let i = 0; i < this.candidates.length; i += 1) {
      const sim = cosineSimilarity(unit, this.candidates[i]!.unit);
      if (sim >= bestSim) {
        bestSim = sim;
        bestIndex = i;
      }
    }
    return bestIndex;
  }

  private touch(cluster: VoiceCluster, durationMs: number): void {
    cluster.sampleCount += 1;
    cluster.totalDurationMs += durationMs;
  }

  private addToCentroid(cluster: VoiceCluster, unit: Float32Array, durationMs: number): void {
    const weight = cappedWeight(durationMs);
    for (let i = 0; i < cluster.weightedSum.length; i += 1) {
      cluster.weightedSum[i] = cluster.weightedSum[i]! + unit[i]! * weight;
    }
    cluster.centroid = l2Normalize(cluster.weightedSum);
  }

  private spawn(unit: Float32Array, durationMs: number): VoiceCluster {
    const weight = cappedWeight(durationMs);
    const weightedSum = new Float32Array(unit.length);
    for (let i = 0; i < unit.length; i += 1) weightedSum[i] = unit[i]! * weight;
    const cluster: VoiceCluster = {
      voiceId: `${this.channel}:${this.nextIndex}`,
      centroid: l2Normalize(weightedSum),
      weightedSum,
      sampleCount: 1,
      totalDurationMs: durationMs,
    };
    this.nextIndex += 1;
    this.clusters.push(cluster);
    return cluster;
  }

  private spawnFromCandidate(
    candidate: PendingCandidate,
    confirmingUnit: Float32Array,
    confirmingDurationMs: number,
  ): VoiceCluster {
    const candidateWeight = cappedWeight(candidate.durationMs);
    const confirmingWeight = cappedWeight(confirmingDurationMs);
    const weightedSum = new Float32Array(candidate.unit.length);
    for (let i = 0; i < weightedSum.length; i += 1) {
      weightedSum[i] = candidate.unit[i]! * candidateWeight + confirmingUnit[i]! * confirmingWeight;
    }
    const cluster: VoiceCluster = {
      voiceId: `${this.channel}:${this.nextIndex}`,
      centroid: l2Normalize(weightedSum),
      weightedSum,
      sampleCount: 2,
      totalDurationMs: candidate.durationMs + confirmingDurationMs,
    };
    this.nextIndex += 1;
    this.clusters.push(cluster);
    return cluster;
  }
}
