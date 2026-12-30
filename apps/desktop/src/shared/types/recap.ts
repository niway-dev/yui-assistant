/**
 * The manual Recap feature (spec 2026-09-11 §7): one durable timeline event
 * summarising the spoken conversation so far, produced by chunking the
 * transcript through the reasoning provider and merging with any
 * predecessor recap. This module carries only the IPC-facing shapes; the
 * job itself is `../main/ai/recap-session.ts`.
 */
import type { FreeSessionsRefusal } from "./free-sessions";
import type { CaptureCutoff } from "./transcription";

/** The renderer's request to start a recap run. */
export interface RecapGenerateRequest {
  captureCutoff: CaptureCutoff | null;
}

/** What starting a recap run hands back immediately. */
export interface RecapStartResult {
  recapId: string;
  alreadyRunning: boolean;
}

/**
 * The recap job's own stream vocabulary — deliberately not
 * `ProviderStreamEvent`/`AskStreamEvent`: a recap run makes several provider
 * calls in a row, so "one chunk finished" (`progress`) and "the whole job
 * finished" (`done`) are both job-level facts a single provider call never
 * has a vocabulary for.
 */
export type RecapStreamEvent =
  | { type: "progress"; chunk: number; chunks: number }
  | { type: "context-incomplete"; pendingSegments: number; reason: string }
  | { type: "done" }
  | { type: "failed"; message: string }
  | { type: "refused"; code: FreeSessionsRefusal }
  | { type: "cancelled" };
