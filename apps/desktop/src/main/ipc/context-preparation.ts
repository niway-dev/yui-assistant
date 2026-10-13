import { randomBytes } from "node:crypto";
import type { AskContextPreparation } from "../ai/ask-session";
import type { AskPendingDecision } from "@shared/types/ask";
import type { CaptureChannel, CaptureCutoff, TranscriptionHealth } from "@shared/types";
import { ASK_PREPARATION_LIMIT_MS } from "../ai/ask-session";
import type { TranscriptionService } from "../transcription/transcription-service";
import type { TranscriptionIpc } from "./transcription.ipc";

/**
 * The cutoff barrier (spec §7): flush open capture through the frozen
 * cutoff and wait, bounded, for the engine to settle. Shared by every IPC
 * surface that runs one of `runAsk`/`runRecap` — both take the exact same
 * `AskContextPreparation` shape and both need it built from the same
 * transcription IPC and the caller's own per-run `decisions` map, so this
 * extraction (`ask.ipc.ts`'s original inline builder) is what keeps that
 * barrier's logic living in one place rather than copied between the two.
 */
export interface ContextPreparationTranscription {
  ipc: TranscriptionIpc;
  service: TranscriptionService;
  getCurrentSessionId: () => string | null;
}

/**
 * What `prepare` resolves with: the barrier's outcome plus the transcription
 * health snapshot taken after it (spec 2026-10-13 transcription reliability
 * §4.5, D8). Structurally a superset of what `AskContextPreparation.prepare`
 * promises, so every existing caller keeps working; what an Ask does with
 * `health` belongs to `2026-10-13-answer-stream-reliability.md`.
 */
export interface PreparedContext {
  pending: number;
  reason: string | null;
  /** `down` with `pending: 0` is distinguishable from a live, settled transcript. */
  health: TranscriptionHealth;
}

export type HealthAwareContextPreparation = Omit<AskContextPreparation, "prepare"> & {
  prepare(cutoff: CaptureCutoff | null, signal: AbortSignal): Promise<PreparedContext>;
};

/**
 * Whether a capture owner can be expected to answer a flush. Paused or with
 * every reported input dead, it cannot. A capture that has reported nothing
 * yet (every channel `off` outside a pause) is still asked, as it always was.
 */
function mayAnswerFlush(health: TranscriptionHealth): boolean {
  // Down: the run still exists (ADR-0036 keeps it for Retry), but nothing it
  // holds is going to be transcribed, and the capture may be bound to nothing.
  if (health.state === "paused" || health.state === "down") return false;
  const channels = Object.values(health.channels);
  if (channels.every((c) => c === "off")) return true;
  return channels.some((c) => c === "live");
}

export function buildContextPreparation(
  transcription: ContextPreparationTranscription | undefined,
  decisions: Map<string, (decision: AskPendingDecision) => void>,
): HealthAwareContextPreparation | undefined {
  if (!transcription) return undefined;
  const health = (): TranscriptionHealth => transcription.service.getState().health;
  return {
    prepare: async (cutoff, signal) => {
      const sessionId = transcription.getCurrentSessionId();
      const engineRunId = transcription.service.currentRunId();
      // No session or no run: nothing to flush and nothing outstanding — but
      // never "complete by definition". A session whose engine died has no
      // run either, and its health says so.
      if (!sessionId || !engineRunId) {
        const snapshot = health();
        return {
          pending: 0,
          reason: sessionId ? "Transcription is not running for this session" : null,
          health: snapshot,
        };
      }
      const startedAt = Date.now();
      // A dead or paused capture cannot answer a flush request: asking would
      // spend the whole limit waiting for a reply nobody sends. The audio it
      // already handed over is still waited for.
      let barrier: Record<CaptureChannel, number | null>;
      if (mayAnswerFlush(health())) {
        const requestId = randomBytes(8).toString("hex");
        transcription.ipc.requestFlush({ requestId, sessionId, engineRunId, cutoff });
        const reply = await transcription.ipc.awaitFlushComplete(
          requestId,
          ASK_PREPARATION_LIMIT_MS,
        );
        if (!reply) {
          return {
            pending: 1,
            reason: "The capture owner did not confirm the flush in time",
            health: health(),
          };
        }
        barrier = reply.lastSequenceByChannel;
      } else {
        barrier = transcription.service.outstandingBarrier();
      }
      // The limit covers the whole preparation, not each half of it: what
      // the flush already spent is not spent again on the barrier.
      const remaining = Math.max(0, ASK_PREPARATION_LIMIT_MS - (Date.now() - startedAt));
      const result = await transcription.service.waitForSettled(barrier, remaining, signal);
      if (result.cancelled) {
        return {
          pending: result.pending,
          reason: "The session closed while preparing",
          health: health(),
        };
      }
      return {
        pending: result.pending,
        reason:
          result.pending > 0
            ? `${result.pending} segment(s) of recent speech still transcribing`
            : null,
        health: health(),
      };
    },
    awaitDecision: (runId, signal) =>
      new Promise((resolve) => {
        // A signal aborted *before* this promise exists never fires its
        // listener, and the run would then wait for a decision nobody can
        // give — the close already happened. Cancel it here instead.
        if (signal.aborted) {
          resolve("cancel");
          return;
        }
        const onAbort = (): void => {
          decisions.delete(runId);
          resolve("cancel");
        };
        signal.addEventListener("abort", onAbort, { once: true });
        decisions.set(runId, (decision) => {
          signal.removeEventListener("abort", onAbort);
          decisions.delete(runId);
          resolve(decision);
        });
      }),
  };
}
