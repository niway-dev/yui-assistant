/**
 * The manual Recap job (spec 2026-09-11 §7): freezes the conversation at a
 * cutoff, chunks it through `chunkTurns`, and calls the reasoning provider
 * once per chunk — each call carrying the running summary produced by the
 * previous one (or the predecessor recap's text, on the first chunk) — then
 * persists exactly one `recap` event.
 *
 * This is a loop over provider calls, not one call, so it is deliberately
 * conservative about partial progress: a failure on any chunk, a cancelled
 * signal, or a refused provider abandons the whole run and appends nothing.
 * A half-written recap would look complete when it is not, which is worse
 * than no recap at all. Every chunk call goes through `runProviderStream`
 * (`provider-stream.ts`) — the same cancellable, deadline-bound run loop
 * `runAsk`/`runExplain` use — so a stall on any one chunk fails within the
 * deadline instead of hanging with earlier chunks' work already spent.
 */

import { mergeTurns } from "@invisible-assistant/overlay-core/bounded-transcript";
import {
  RECAP_CHUNK_MAX_CHARS,
  RECAP_INSTRUCTIONS,
  chunkTurns,
  latestRecap,
  recapUserContent,
  renderChunk,
} from "@invisible-assistant/overlay-core/recap";
import { readProfileDocument } from "@invisible-assistant/overlay-core/profile";
import type { ProviderRequest } from "@invisible-assistant/overlay-core/provider-port";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import type { RecapStreamEvent } from "@shared/types/recap";
import type { CaptureCutoff } from "@shared/types/transcription";
import { logError } from "../observability/log";
import type { RecapProviderResolver } from "../session/session-manager";
import type { AskContextPreparation, AskSessionEventLog } from "./ask-session";
import { runProviderStream } from "./provider-stream";

export interface RecapSessionDeps {
  profilesRoot: string;
  eventLog: AskSessionEventLog;
  resolveProvider: RecapProviderResolver;
  /** Absent in tests that do not exercise the cutoff barrier. */
  prepareContext?: AskContextPreparation;
  /** Overrides the two `withDeadlines` timeouts per chunk call; defaults to the exported `ASK_*` constants (`provider-stream.ts`). */
  deadlines?: { firstChunkMs: number; overallMs: number };
  now?: () => number;
}

/**
 * Runs one Recap end to end, yielding `RecapStreamEvent`s as they occur.
 * `recapId` identifies this run to the renderer's pending-decision reply
 * (mirrors `askId`); `signal` is aborted when the session closes or the run
 * is cancelled explicitly.
 */
export async function* runRecap(
  profileSlug: string,
  cutoff: CaptureCutoff | null,
  deps: RecapSessionDeps,
  recapId: string,
  signal: AbortSignal,
): AsyncGenerator<RecapStreamEvent, void, unknown> {
  // Same barrier as an Ask (spec §7.1 step 1): a fixed wait, then the person
  // decides whether to proceed with what has arrived so far.
  if (cutoff && deps.prepareContext) {
    for (;;) {
      if (signal.aborted) {
        yield { type: "cancelled" };
        return;
      }
      const outcome = await deps.prepareContext.prepare(cutoff, signal);
      if (signal.aborted) {
        yield { type: "cancelled" };
        return;
      }
      if (outcome.pending === 0) break;
      yield {
        type: "context-incomplete",
        pendingSegments: outcome.pending,
        reason: outcome.reason ?? "Recent speech is still processing",
      };
      const decision = await deps.prepareContext.awaitDecision(recapId, signal);
      if (decision === "cancel" || signal.aborted) {
        yield { type: "cancelled" };
        return;
      }
      if (decision === "proceed") break;
    }
  }

  const events: SessionEvent[] = await deps.eventLog.readAll();
  const predecessor = latestRecap(events);
  // Coverage never rewinds behind a predecessor and never advances past what
  // is actually sent to the model: turns already covered by a predecessor
  // recap are excluded from the merge and from the next call entirely.
  const turns = mergeTurns(events, cutoff?.atEpochMs ?? null).filter(
    (turn) => !predecessor || turn.endMs > predecessor.coverageEndMs,
  );
  if (turns.length === 0) {
    yield { type: "failed", message: "Nothing to recap yet." };
    return;
  }

  const profileDoc = await readProfileDocument(deps.profilesRoot, profileSlug);
  if (!profileDoc) {
    yield { type: "failed", message: `No profile found at slug "${profileSlug}".` };
    return;
  }

  const result = await deps.resolveProvider({
    slug: profileSlug,
    confidential: profileDoc.confidential,
    model: profileDoc.model,
    notesTool: false,
  });
  if (!result.ok) {
    yield { type: "failed", message: result.reason };
    return;
  }

  const chunks = chunkTurns(turns, RECAP_CHUNK_MAX_CHARS);
  let running: string | null = predecessor?.text ?? null;

  for (let i = 0; i < chunks.length; i++) {
    // Checked once per chunk boundary, not only inside the call below: a
    // session closed between two chunks must stop the loop before the next
    // provider call is even made, not merely cancel the call in flight.
    if (signal.aborted) {
      yield { type: "cancelled" };
      return;
    }
    yield { type: "progress", chunk: i + 1, chunks: chunks.length };

    const providerRequest: ProviderRequest = {
      model: result.modelId,
      systemPrompt: RECAP_INSTRUCTIONS,
      messages: [{ role: "user", content: recapUserContent(running, renderChunk(chunks[i]!)) }],
    };

    let chunkText: string | null = null;
    let chunkError: string | null = null;
    let cancelled = false;

    for await (const event of runProviderStream({
      port: result.port,
      providerRequest,
      signal,
      deadlines: deps.deadlines,
      onNoProviderTerminal: (reason) => {
        if (reason === "no-terminal") {
          logError("recap-session:recap.failed", new Error("no-terminal"), {
            recapId,
            chunk: i + 1,
            phase: "no-terminal",
          });
        }
      },
    })) {
      if (event.type === "done") chunkText = event.text;
      else if (event.type === "error") chunkError = event.message;
      else if (event.type === "cancelled") cancelled = true;
    }

    if (cancelled || signal.aborted) {
      yield { type: "cancelled" };
      return;
    }
    if (chunkError !== null) {
      logError("recap-session:recap.failed", new Error(chunkError), {
        recapId,
        chunk: i + 1,
        phase: "provider",
      });
      yield { type: "failed", message: chunkError };
      return;
    }
    if (chunkText === null || chunkText.trim().length === 0) {
      yield { type: "failed", message: "The model returned an empty recap." };
      return;
    }
    running = chunkText.trim();
  }

  await deps.eventLog.append({
    t: (deps.now ?? Date.now)(),
    kind: "recap",
    recapId,
    coverageStartMs: predecessor ? predecessor.coverageStartMs : turns[0]!.startMs,
    coverageEndMs: turns[turns.length - 1]!.endMs,
    ...(predecessor ? { predecessorRecapId: predecessor.recapId } : {}),
    text: running!,
    modelId: result.modelId,
    chunks: chunks.length,
  });
  yield { type: "done" };
}
