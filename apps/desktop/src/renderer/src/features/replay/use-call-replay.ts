import { useCallback, useEffect, useState } from "react";
import {
  callAudioAvailable,
  emptySessionReview,
  type CallAudioManifest,
  type CallAudioPart,
  type ReplayEngine,
  type SessionReview,
  type SessionReviewPatch,
} from "@shared/types";
import { createIpcAudioSource } from "./audio-source";
import { createEngine } from "./create-engine";
import { peaksByteLength } from "./lane-layout";
import { createMultiPartEngine } from "./multi-part-engine";
import { concatPeaks, timelineFromAudio } from "./part-timeline";

/** The part the replay plays: phase 1 writes exactly one. */
export function playablePart(manifest: CallAudioManifest | null): CallAudioPart | null {
  if (!callAudioAvailable(manifest)) return null;
  return manifest!.parts.find((part) => part.durationMs !== null && part.tracks.length > 0) ?? null;
}

/** Every part the replay can play, in order: a resumed call has several (ADR-0083). */
export function playableParts(manifest: CallAudioManifest | null): CallAudioPart[] {
  if (!callAudioAvailable(manifest)) return [];
  return manifest!.parts
    .filter((part) => part.durationMs !== null && part.tracks.length > 0)
    .sort((a, b) => a.index - b.index);
}

/** `undefined` while the manifest loads; `null` when the call never saved audio. */
export function useCallAudioManifest(sessionId: string): {
  manifest: CallAudioManifest | null | undefined;
  refresh: () => void;
} {
  const [manifest, setManifest] = useState<CallAudioManifest | null | undefined>(undefined);
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    void window.api.callAudio.getManifest(sessionId).then(
      (fetched) => {
        if (!cancelled) setManifest(fetched);
      },
      () => {
        if (!cancelled) setManifest(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sessionId, generation]);

  useEffect(
    () =>
      window.api.callAudio.onChanged((changed) => {
        if (changed === sessionId) refresh();
      }),
    [sessionId, refresh],
  );

  return { manifest, refresh };
}

/** The part's `peaks.bin`, read once. `null` while loading or when it could not be read. */
export function usePeaks(
  sessionId: string,
  part: CallAudioPart | null,
): { peaks: Int8Array | null; loading: boolean } {
  const [peaks, setPeaks] = useState<Int8Array | null>(null);
  const [loading, setLoading] = useState(false);
  const partIndex = part?.index ?? -1;
  const durationMs = part?.durationMs ?? 0;
  const trackCount = part?.tracks.length ?? 0;
  const peaksBytes = part?.peaksBytes ?? null;

  useEffect(() => {
    setPeaks(null);
    if (partIndex < 0 || trackCount === 0) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void window.api.callAudio
      .read({
        sessionId,
        partIndex,
        file: "peaks",
        offset: 0,
        length: peaksBytes ?? peaksByteLength(durationMs, trackCount),
      })
      .then(
        (bytes) => {
          if (cancelled) return;
          setPeaks(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
          setLoading(false);
        },
        () => {
          if (!cancelled) setLoading(false);
        },
      );
    return () => {
      cancelled = true;
    };
  }, [sessionId, partIndex, durationMs, trackCount, peaksBytes]);

  return { peaks, loading };
}

/** One engine per playable part, created through the `create-engine.ts` seam and disposed with the page. */
export function useEngineFor(
  sessionId: string,
  manifest: CallAudioManifest | null | undefined,
  part: CallAudioPart | null,
): ReplayEngine | null {
  const [engine, setEngine] = useState<ReplayEngine | null>(null);
  const partIndex = part?.index ?? -1;

  useEffect(() => {
    if (!manifest || partIndex < 0) {
      setEngine(null);
      return;
    }
    const created = createEngine({
      source: createIpcAudioSource(sessionId, part!),
      manifest,
      partIndex,
    });
    setEngine(created);
    void created.load().catch(() => {
      // The engine reports its own failure through `snapshot().error`.
    });
    return () => created.dispose();
    // A new manifest object for the same part (a relist) keeps the engine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, partIndex, manifest?.status]);

  return engine;
}

/** The call's `review.json` and a patch that keeps the page in step with what main stored. */
export function useSessionReview(sessionId: string): {
  review: SessionReview;
  patch: (change: Omit<SessionReviewPatch, "sessionId">) => Promise<void>;
} {
  const [review, setReview] = useState<SessionReview>(emptySessionReview);

  useEffect(() => {
    let cancelled = false;
    void window.api.sessionReview.get(sessionId).then(
      (fetched) => {
        if (!cancelled) setReview(fetched);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const patch = useCallback(
    async (change: Omit<SessionReviewPatch, "sessionId">) => {
      setReview(await window.api.sessionReview.patch({ sessionId, ...change }));
    },
    [sessionId],
  );

  return { review, patch };
}

function partsKey(parts: readonly CallAudioPart[]): string {
  return parts.map((part) => `${part.index}:${part.durationMs}`).join(",");
}

/**
 * The engine for every playable part: the part's own engine when there is
 * one (exactly `useEngineFor`), or one engine per part played back to back
 * (`multi-part-engine.ts`) for a resumed call. Disposed with the page.
 */
export function useCallEngine(
  sessionId: string,
  manifest: CallAudioManifest | null | undefined,
  parts: readonly CallAudioPart[],
): ReplayEngine | null {
  const [engine, setEngine] = useState<ReplayEngine | null>(null);
  const key = partsKey(parts);

  useEffect(() => {
    if (!manifest || parts.length === 0) {
      setEngine(null);
      return;
    }
    const engineFor = (part: CallAudioPart): ReplayEngine =>
      createEngine({
        source: createIpcAudioSource(sessionId, part),
        manifest,
        partIndex: part.index,
      });
    let created: ReplayEngine;
    if (parts.length === 1) created = engineFor(parts[0]!);
    else {
      const timeline = timelineFromAudio(parts);
      created = createMultiPartEngine(
        parts.map((part, i) => ({
          offsetMs: timeline.parts[i]!.offsetMs,
          durationMs: timeline.parts[i]!.durationMs,
          engine: engineFor(part),
        })),
      );
    }
    setEngine(created);
    void created.load().catch(() => {
      // The engine reports its own failure through `snapshot().error`.
    });
    return () => created.dispose();
    // A new manifest object for the same parts (a relist) keeps the engine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, key, manifest?.status]);

  return engine;
}

/** Every playable part's `peaks.bin`, read once and laid end to end (`concatPeaks`). */
export function usePartsPeaks(
  sessionId: string,
  parts: readonly CallAudioPart[],
): { peaks: Int8Array | null; loading: boolean } {
  const [peaks, setPeaks] = useState<Int8Array | null>(null);
  const [loading, setLoading] = useState(false);
  const key = partsKey(parts);

  useEffect(() => {
    setPeaks(null);
    if (parts.length === 0) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void Promise.all(
      parts.map((part) =>
        window.api.callAudio
          .read({
            sessionId,
            partIndex: part.index,
            file: "peaks",
            offset: 0,
            length: part.peaksBytes ?? peaksByteLength(part.durationMs ?? 0, part.tracks.length),
          })
          .then(
            (bytes) => new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
            () => null,
          ),
      ),
    ).then((read) => {
      if (cancelled) return;
      setPeaks(concatPeaks(parts, read));
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // `key` stands for `parts`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, key]);

  return { peaks, loading };
}
