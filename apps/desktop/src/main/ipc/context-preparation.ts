import { randomBytes } from "node:crypto";
import type { AskContextPreparation } from "../ai/ask-session";
import type { AskPendingDecision } from "@shared/types/ask";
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

export function buildContextPreparation(
  transcription: ContextPreparationTranscription | undefined,
  decisions: Map<string, (decision: AskPendingDecision) => void>,
): AskContextPreparation | undefined {
  if (!transcription) return undefined;
  return {
    prepare: async (cutoff, signal) => {
      const sessionId = transcription.getCurrentSessionId();
      const engineRunId = transcription.service.currentRunId();
      // No session or no run: there is no capture to flush and nothing
      // outstanding, so the run is complete by definition.
      if (!sessionId || !engineRunId) return { pending: 0, reason: null };
      const startedAt = Date.now();
      const requestId = randomBytes(8).toString("hex");
      transcription.ipc.requestFlush({ requestId, sessionId, engineRunId, cutoff });
      const reply = await transcription.ipc.awaitFlushComplete(requestId, ASK_PREPARATION_LIMIT_MS);
      if (!reply) {
        return { pending: 1, reason: "The capture owner did not confirm the flush in time" };
      }
      // The limit covers the whole preparation, not each half of it: what
      // the flush already spent is not spent again on the barrier.
      const remaining = Math.max(0, ASK_PREPARATION_LIMIT_MS - (Date.now() - startedAt));
      const result = await transcription.service.waitForSettled(
        reply.lastSequenceByChannel,
        remaining,
        signal,
      );
      if (result.cancelled) {
        return { pending: result.pending, reason: "The session closed while preparing" };
      }
      return {
        pending: result.pending,
        reason:
          result.pending > 0
            ? `${result.pending} segment(s) of recent speech still transcribing`
            : null,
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
