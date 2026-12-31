import { describe, expect, it } from "vitest";
import { cosineSimilarity, l2Normalize } from "./speaker-embedding-port";
import {
  DEFAULT_CLUSTERER_CONFIG,
  OnlineSpeakerClusterer,
  type OnlineSpeakerClustererOptions,
} from "./speaker-clusterer";

/** Unit vector on one axis of a small space. */
function axis(dimensions: number, index: number): Float32Array {
  const vector = new Float32Array(dimensions);
  vector[index] = 1;
  return vector;
}

/**
 * Unit vector at cosine `sim` from `axis(2, 0)`, orthogonal to the second
 * axis sign chosen by `sign`.
 */
function atAngleFromFirst(sim: number, sign = 1): Float32Array {
  const orthogonal = Math.sqrt(Math.max(0, 1 - sim * sim));
  return new Float32Array([sim, sign * orthogonal]);
}

function unitVector(...components: number[]): Float32Array {
  return l2Normalize(new Float32Array(components));
}

function spawnThemOne(
  durationMs = 800,
  options: OnlineSpeakerClustererOptions = {},
): OnlineSpeakerClusterer {
  const clusterer = new OnlineSpeakerClusterer("them", options);
  clusterer.assign(axis(2, 0), durationMs);
  return clusterer;
}

describe("embedding primitives", () => {
  it("l2Normalize returns a new unit vector and never mutates its input", () => {
    const input = new Float32Array([3, 4]);
    const normalized = l2Normalize(input);
    expect(Array.from(input)).toEqual([3, 4]);
    expect(normalized[0]).toBeCloseTo(0.6, 6);
    expect(normalized[1]).toBeCloseTo(0.8, 6);
    expect(normalized).not.toBe(input);
    expect(Math.hypot(...normalized)).toBeCloseTo(1, 6);
  });

  it("l2Normalize returns a new zero array for a zero vector", () => {
    const input = new Float32Array([0, 0, 0]);
    const normalized = l2Normalize(input);
    expect(normalized).not.toBe(input);
    expect(Array.from(normalized)).toEqual([0, 0, 0]);
  });

  it("cosineSimilarity is 1 for identical, 0 for orthogonal, -1 for opposite", () => {
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([2, 0]))).toBeCloseTo(1, 6);
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([0, 5]))).toBeCloseTo(0, 6);
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([-3, 0]))).toBeCloseTo(
      -1,
      6,
    );
  });

  it("cosineSimilarity returns 0 on length mismatch or zero norm", () => {
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([1, 0, 0]))).toBe(0);
    expect(cosineSimilarity(new Float32Array([0, 0]), new Float32Array([1, 0]))).toBe(0);
    expect(cosineSimilarity(new Float32Array([]), new Float32Array([]))).toBe(0);
  });
});

describe("DEFAULT_CLUSTERER_CONFIG", () => {
  it("matches the planned them and me presets", () => {
    expect(DEFAULT_CLUSTERER_CONFIG.them).toEqual({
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
    });
    expect(DEFAULT_CLUSTERER_CONFIG.me).toEqual({
      ...DEFAULT_CLUSTERER_CONFIG.them,
      matchThreshold: 0.4,
      updateThreshold: 0.55,
      requireSecondHitToSpawn: true,
    });
  });
});

describe("OnlineSpeakerClusterer.assign", () => {
  it("rejects zero, empty and non-finite embeddings without consuming an index", () => {
    const clusterer = new OnlineSpeakerClusterer("them");
    expect(clusterer.assign(new Float32Array([0, 0]), 1000)).toBeUndefined();
    expect(clusterer.assign(new Float32Array([]), 1000)).toBeUndefined();
    expect(clusterer.assign(new Float32Array([Number.NaN, 1]), 1000)).toBeUndefined();
    expect(clusterer.assign(new Float32Array([Number.POSITIVE_INFINITY, 1]), 1000)).toBeUndefined();
    expect(clusterer.clusterCount()).toBe(0);
    expect(clusterer.assign(axis(2, 0), 1000)).toBe("them:1");
  });

  it("spawns the first cluster only at minSpawnDurationMs, for both them and me", () => {
    for (const channel of ["them", "me"] as const) {
      const early = new OnlineSpeakerClusterer(channel);
      expect(early.assign(axis(2, 0), 799)).toBeUndefined();
      expect(early.clusterCount()).toBe(0);

      const ready = new OnlineSpeakerClusterer(channel);
      expect(ready.assign(axis(2, 0), 800)).toBe(`${channel}:1`);
      expect(ready.clusterCount()).toBe(1);
      expect(ready.voiceIds()).toEqual([`${channel}:1`]);
    }
  });

  it("ignores segments shorter than minMatchDurationMs even when they match", () => {
    const clusterer = spawnThemOne();
    expect(clusterer.assign(axis(2, 0), 399)).toBeUndefined();
    expect(clusterer.clusterCount()).toBe(1);
  });

  it("matches 400-799 ms segments only with the extra 0.08 margin and never spawns", () => {
    const clusterer = spawnThemOne();
    // 0.57 clears matchThreshold (0.50) but not 0.50 + 0.08.
    expect(clusterer.assign(atAngleFromFirst(0.57), 500)).toBeUndefined();
    // 0.60 clears 0.58.
    expect(clusterer.assign(atAngleFromFirst(0.6), 500)).toBe("them:1");
    // Orthogonal outlier in the short band never spawns.
    expect(clusterer.assign(axis(2, 1), 700)).toBeUndefined();
    expect(clusterer.clusterCount()).toBe(1);
    expect(clusterer.voiceIds()).toEqual(["them:1"]);
  });

  it("spawns immediately below matchThreshold for them once the segment is long enough", () => {
    const clusterer = spawnThemOne();
    expect(clusterer.assign(new Float32Array([0.2, Math.sqrt(1 - 0.04)]), 800)).toBe("them:2");
    expect(clusterer.voiceIds()).toEqual(["them:1", "them:2"]);
  });

  it("assigns a matching segment and updates the centroid only when updateThreshold and minUpdateDurationMs are met", () => {
    const clusterer = spawnThemOne();
    // Closest probe to the initial centroid [1,0] at angle -25 degrees.
    const probe = atAngleFromFirst(0.9063, -1);
    expect(clusterer.assign(probe, 450)).toBe("them:1");

    // 1500 ms at 0.70 similarity (>= updateThreshold 0.60) with 5000 ms weight moves the centroid.
    expect(clusterer.assign(atAngleFromFirst(0.7, 1), 1500)).toBe("them:1");
    // The same probe no longer clears the short-match margin against the moved centroid.
    const afterUpdate = clusterer.assign(probe, 450);
    expect(afterUpdate).toBeUndefined();

    // Below updateThreshold keeps the centroid put: a fresh clusterer stays at [1,0].
    const noUpdateSim = spawnThemOne();
    expect(noUpdateSim.assign(atAngleFromFirst(0.55, 1), 5000)).toBe("them:1");
    expect(noUpdateSim.assign(atAngleFromFirst(0.9063, -1), 450)).toBe("them:1");

    // Below minUpdateDurationMs keeps the centroid put too.
    const tooShort = spawnThemOne();
    expect(tooShort.assign(atAngleFromFirst(0.9, 1), 1199)).toBe("them:1");
    expect(tooShort.assign(probe, 450)).toBe("them:1");
  });

  it("falls back to the nearest cluster at maxSpeakers without updating it", () => {
    const clusterer = new OnlineSpeakerClusterer("them", { config: { maxSpeakers: 2 } });
    expect(clusterer.assign(new Float32Array([1, 0, 0]), 1000)).toBe("them:1");
    expect(clusterer.assign(new Float32Array([0, 1, 0]), 1000)).toBe("them:2");
    // Third orthogonal direction is below matchThreshold both clusters.
    expect(clusterer.assign(new Float32Array([0, 0, 1]), 1200)).toBe("them:1");
    expect(clusterer.assign(new Float32Array([0, 0, 1]), 500)).toBeUndefined();
    expect(clusterer.clusterCount()).toBe(2);
  });

  it("requires a second hit to spawn on me, confirmed at candidateMatchThreshold", () => {
    const belowThreshold = new OnlineSpeakerClusterer("me");
    expect(belowThreshold.assign(axis(3, 0), 1000)).toBe("me:1");
    // Outlier below matchThreshold (0.40) is held, not spawned.
    expect(belowThreshold.assign(axis(3, 1), 1000)).toBeUndefined();
    expect(belowThreshold.clusterCount()).toBe(1);
    // 0.50 similarity to the candidate is below candidateMatchThreshold (0.55).
    expect(belowThreshold.assign(unitVector(0, 0.5, Math.sqrt(1 - 0.25)), 900)).toBeUndefined();
    expect(belowThreshold.clusterCount()).toBe(1);

    const atThreshold = new OnlineSpeakerClusterer("me");
    expect(atThreshold.assign(axis(3, 0), 1000)).toBe("me:1");
    expect(atThreshold.assign(axis(3, 1), 1000)).toBeUndefined();
    // 0.60 to the buffered candidate confirms me:2 (and stays far from me:1).
    expect(atThreshold.assign(unitVector(0, 0.6, 0.8), 900)).toBe("me:2");
    expect(atThreshold.clusterCount()).toBe(2);
  });

  it("spawns a strong single hit on me only when duration >= 2000 ms and similarity < 0.30", () => {
    const longOutlier = new OnlineSpeakerClusterer("me");
    expect(longOutlier.assign(axis(2, 0), 1000)).toBe("me:1");
    expect(longOutlier.assign(axis(2, 1), 1999)).toBeUndefined();
    expect(longOutlier.assign(axis(2, 1), 2000)).toBe("me:2");

    // 0.35 clears matchThreshold 0.40? No: 0.35 < 0.40 but >= strongSingleHitMaxSim 0.30 -> buffered.
    const borderline = new OnlineSpeakerClusterer("me");
    expect(borderline.assign(axis(2, 0), 1000)).toBe("me:1");
    expect(borderline.assign(unitVector(0.35, Math.sqrt(1 - 0.35 * 0.35)), 2500)).toBeUndefined();
    expect(borderline.clusterCount()).toBe(1);
  });

  it("keeps at most four pending candidates FIFO on me", () => {
    const clusterer = new OnlineSpeakerClusterer("me");
    expect(clusterer.assign(axis(7, 0), 1000)).toBe("me:1");
    for (let i = 1; i <= 4; i += 1) {
      expect(clusterer.assign(axis(7, i), 1000)).toBeUndefined();
    }
    // Pushing a fifth candidate evicts axis(7,1).
    expect(clusterer.assign(axis(7, 5), 1000)).toBeUndefined();
    // Re-sending the evicted candidate is buffered again (still no spawn)...
    expect(clusterer.assign(axis(7, 1), 1000)).toBeUndefined();
    expect(clusterer.clusterCount()).toBe(1);
    // ...and a second identical hit confirms it.
    expect(clusterer.assign(axis(7, 1), 1000)).toBe("me:2");
    expect(clusterer.clusterCount()).toBe(2);
  });
});

describe("OnlineSpeakerClusterer initialNextIndex", () => {
  it("starts spawning at initialNextIndex and increments from there", () => {
    const clusterer = new OnlineSpeakerClusterer("them", { initialNextIndex: 5 });
    expect(clusterer.assign(axis(2, 0), 1000)).toBe("them:5");
    expect(clusterer.assign(axis(2, 1), 1000)).toBe("them:6");
    expect(clusterer.voiceIds()).toEqual(["them:5", "them:6"]);
  });

  it("never collides with earlier parts' voice IDs in a continued session", () => {
    const firstPart = new OnlineSpeakerClusterer("them");
    expect(firstPart.assign(axis(2, 0), 1000)).toBe("them:1");
    expect(firstPart.assign(axis(2, 1), 1000)).toBe("them:2");

    const secondPart = new OnlineSpeakerClusterer("them", { initialNextIndex: 3 });
    // A sustained voice similar to Ana's embedding starts a new cluster id here (Stage B reunites later).
    expect(secondPart.assign(axis(2, 0), 1000)).toBe("them:3");
    expect(secondPart.voiceIds()).not.toContain("them:1");
    expect(secondPart.voiceIds()).not.toContain("them:2");
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid initialNextIndex %p",
    (value) => {
      expect(() => new OnlineSpeakerClusterer("them", { initialNextIndex: value })).toThrow(
        RangeError,
      );
    },
  );
});

describe("OnlineSpeakerClusterer.previewAssign", () => {
  it("returns null with no clusters and never spawns one", () => {
    const clusterer = new OnlineSpeakerClusterer("them");
    expect(clusterer.previewAssign(axis(2, 0), 5000)).toBeNull();
    expect(clusterer.clusterCount()).toBe(0);
    expect(clusterer.assign(axis(2, 0), 1000)).toBe("them:1");
  });

  it("returns null below previewMinDurationMs or for invalid embeddings", () => {
    const clusterer = spawnThemOne();
    expect(clusterer.previewAssign(axis(2, 0), 1199)).toBeNull();
    expect(clusterer.previewAssign(axis(2, 0), Number.NaN)).toBeNull();
    expect(clusterer.previewAssign(new Float32Array([0, 0]), 2000)).toBeNull();
    expect(clusterer.previewAssign(new Float32Array([Number.NaN, 0]), 2000)).toBeNull();
    expect(clusterer.previewAssign(axis(2, 0), 1200)).toBe("them:1");
  });

  it("requires matchThreshold + previewThresholdDelta (0.58) against one cluster", () => {
    const clusterer = spawnThemOne();
    expect(clusterer.previewAssign(atAngleFromFirst(0.57), 2000)).toBeNull();
    expect(clusterer.previewAssign(atAngleFromFirst(0.59), 2000)).toBe("them:1");
  });

  it("requires previewMinMargin (0.08) over the runner-up when there are two or more clusters", () => {
    const clusterer = spawnThemOne();
    expect(clusterer.assign(axis(2, 1), 1000)).toBe("them:2");
    // 45 degrees: both ~0.707 >= 0.58, but margin is 0 -> no preview label.
    expect(clusterer.previewAssign(unitVector(1, 1), 2000)).toBeNull();
    // 15 degrees from them:1: sim1=0.966, sim2=0.259, margin 0.707 -> them:1.
    expect(clusterer.previewAssign(atAngleFromFirst(Math.cos((15 * Math.PI) / 180)), 2000)).toBe(
      "them:1",
    );
    // Just below the required margin: 42 degrees gives sim1-sim2 ~ 0.03 (< 0.08).
    expect(
      clusterer.previewAssign(atAngleFromFirst(Math.cos((42 * Math.PI) / 180)), 2000),
    ).toBeNull();
  });

  it("is strictly read-only: never spawns, never updates centroids and never touches candidates", () => {
    const them = spawnThemOne();
    // Orthogonal long outlier would spawn them:2 via assign, but preview must not.
    expect(them.previewAssign(axis(2, 1), 3000)).toBeNull();
    expect(them.clusterCount()).toBe(1);
    // A high-similarity, long, update-eligible preview must not move the centroid.
    const probe = atAngleFromFirst(0.9063, -1);
    expect(them.previewAssign(atAngleFromFirst(0.7, 1), 5000)).toBe("them:1");
    expect(them.assign(probe, 450)).toBe("them:1");
    // nextIndex was not consumed by the failed preview: the next spawn is still them:2.
    expect(them.assign(axis(2, 1), 1000)).toBe("them:2");

    const me = new OnlineSpeakerClusterer("me");
    expect(me.assign(axis(4, 0), 1000)).toBe("me:1");
    // Buffer candidate on axis 1.
    expect(me.assign(axis(4, 1), 1000)).toBeUndefined();
    // A preview of the candidate itself never matches a cluster (candidates are invisible to preview).
    expect(me.previewAssign(axis(4, 1), 2000)).toBeNull();
    // A preview of an unrelated outlier does not enter the candidate buffer.
    expect(me.previewAssign(axis(4, 2), 2000)).toBeNull();
    expect(me.assign(axis(4, 2), 1000)).toBeUndefined();
    // The original candidate is still buffered, so a second hit confirms me:2.
    expect(me.assign(axis(4, 1), 1000)).toBe("me:2");
    expect(me.clusterCount()).toBe(2);
  });
});
