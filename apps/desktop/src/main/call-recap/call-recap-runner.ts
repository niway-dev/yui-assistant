import {
  CALL_RECAP_MAX_ATTEMPTS,
  type CallRecapState,
} from "@invisible-assistant/overlay-core/call-recap";
import {
  CALL_RECAP_INTERRUPTED_MESSAGE,
  markCallRecapPending,
  runCallRecap,
  type CallRecapRunOutcome,
  type RunCallRecapDeps,
} from "@invisible-assistant/overlay-core/call-recap-run";
import { callRecapStateOf } from "@invisible-assistant/overlay-core/call-recap-store";
import {
  isValidSessionId,
  listSessions,
  readSessionMetadata,
  updateSessionMetadata,
  type SessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import { log } from "../observability/log";
import { loadCallRecapInput } from "./call-recap-input";
import type { CallRecapProviderResolver } from "./call-recap-provider";

type RunRecapFn = (sessionId: string, deps: RunCallRecapDeps) => Promise<CallRecapRunOutcome>;

export interface CallRecapRunnerDeps {
  sessionsRoot: string;
  profilesRoot: string;
  resolveProvider: CallRecapProviderResolver;
  /** A call whose digest is running gets its recap right after it, on the digest's runner. */
  isDigestRunning?: (sessionId: string) => boolean;
  onStarted?: (sessionId: string) => void;
  onFinished?: (sessionId: string, outcome: CallRecapRunOutcome) => void;
  /** Injectable for tests; defaults to `runCallRecap`. */
  runRecap?: RunRecapFn;
  /** Injectable for tests; defaults to reading `review.json`, `checklist.json` and the profile's notes. */
  loadInput?: RunCallRecapDeps["loadInput"];
  /** This Mac's Cloud Sync device id; another Mac's session is never resumed here. */
  getLocalDeviceId?: () => string | null;
}

/**
 * Runs call recaps (ADR-0082) one at a time, so a local model is never asked
 * for two recaps at once, and never two for the same call (single flight).
 *
 * Three ways in: right after a call's digest (`runAfterDigest`, awaited by
 * `SessionManager`'s detached digest run, so the recap follows the digest
 * on the same runner and a local model is not loaded twice in parallel),
 * a Regenerate click (`regenerate`), and the resume scan at launch and when
 * History opens (`ensurePending`). Each run's outcome is reported through
 * `onFinished`; nothing here throws at a caller.
 */
export class CallRecapRunner {
  private chain: Promise<void> = Promise.resolve();
  /** Queued or running, by session id, with the promise that settles when its run ends. */
  private readonly scheduled = new Map<string, Promise<void>>();
  private running: string | null = null;
  private readonly controllers = new Set<AbortController>();
  /** The running call's controller, so continuing that call (ADR-0083) can stop its recap. */
  private runningController: AbortController | null = null;
  /** Queued calls continued before their turn: they skip it (`cancel`). */
  private readonly cancelled = new Set<string>();
  private quitting = false;

  constructor(private readonly deps: CallRecapRunnerDeps) {}

  /** Queued or running in this process. */
  isScheduled(sessionId: string): boolean {
    return this.scheduled.has(sessionId);
  }

  isRunning(sessionId: string): boolean {
    return this.running === sessionId;
  }

  /** At close, before any model call: the mark a crash leaves for the next launch. */
  async markPendingAtClose(sessionId: string): Promise<void> {
    await markCallRecapPending(this.deps.sessionsRoot, sessionId, { resetAttempts: true });
  }

  /** The digest's runner calls this when the digest ends; resolves when the recap run ends. */
  runAfterDigest(sessionId: string): Promise<void> {
    return this.enqueue(sessionId);
  }

  /**
   * A new version with the current effective engine: a fresh cycle of
   * attempts (a deliberate click, like the digest's "Generate summary").
   * Refused while this call's recap is queued or running, and for a call
   * still open.
   */
  async regenerate(sessionId: string): Promise<{ started: boolean }> {
    if (this.quitting || this.scheduled.has(sessionId)) return { started: false };
    const metadata = await readSessionMetadata(this.deps.sessionsRoot, sessionId);
    if (!metadata || metadata.endedAt === null) return { started: false };
    if (this.scheduled.has(sessionId)) return { started: false };
    await markCallRecapPending(this.deps.sessionsRoot, sessionId, { resetAttempts: true });
    void this.enqueue(sessionId);
    return { started: true };
  }

  /**
   * Queues every closed call whose recap is `pending` below the cap, or
   * `generating` with nothing running (a run a quit or crash cut short).
   * One of those already at the cap is settled as `failed` instead, so it
   * does not read "Generating…" for ever. A call whose digest is running is
   * left to `runAfterDigest`. `sessionIds` narrows the scan.
   */
  async ensurePending(sessionIds?: readonly string[]): Promise<string[]> {
    if (this.quitting) return [];
    const wanted = sessionIds ? new Set(sessionIds.filter((id) => isValidSessionId(id))) : null;
    const sessions = await listSessions(this.deps.sessionsRoot);
    const localDeviceId = this.deps.getLocalDeviceId?.() ?? null;
    const queued: string[] = [];
    for (const summary of sessions) {
      if (wanted && !wanted.has(summary.sessionId)) continue;
      // A synced session owned by another Mac keeps its pending recap there.
      if (localDeviceId && summary.ownerDeviceId && summary.ownerDeviceId !== localDeviceId) {
        continue;
      }
      if (summary.endedAt === null || this.scheduled.has(summary.sessionId)) continue;
      const state = callRecapStateOf(summary);
      if (state.status !== "pending" && state.status !== "generating") continue;
      if (state.attempts >= CALL_RECAP_MAX_ATTEMPTS) {
        await this.settleAtCap(summary);
        continue;
      }
      if (this.deps.isDigestRunning?.(summary.sessionId)) continue;
      queued.push(summary.sessionId);
      void this.enqueue(summary.sessionId);
    }
    return queued;
  }

  /** App quit: stops the running provider call (its attempt is refunded) and anything queued. */
  abortAll(): void {
    this.quitting = true;
    for (const controller of this.controllers) controller.abort();
  }

  /**
   * Continuing a call (ADR-0083) reopens it: a recap running for its earlier
   * part is stopped (the attempt is refunded, the mark stays `pending`), and
   * one still queued skips when its turn comes because the call is open. The
   * next close marks it `pending` again and recaps every part.
   */
  cancel(sessionId: string): void {
    if (this.running === sessionId) this.runningController?.abort();
    else if (this.scheduled.has(sessionId)) this.cancelled.add(sessionId);
  }

  /** The state a renderer should see: `generating` only while this process runs or queued it. */
  viewState(state: CallRecapState, sessionId: string): CallRecapState {
    if (
      this.scheduled.has(sessionId) &&
      (state.status === "pending" || state.status === "generating")
    ) {
      return { ...state, status: "generating" };
    }
    if (state.status === "generating") return { ...state, status: "pending" };
    return state;
  }

  private enqueue(sessionId: string): Promise<void> {
    const existing = this.scheduled.get(sessionId);
    if (existing) {
      // Asked again after a cancel (the continued call closed before its
      // turn came): the queued turn runs after all.
      this.cancelled.delete(sessionId);
      return existing;
    }
    const done = this.chain.then(() => this.runOne(sessionId));
    this.chain = done.catch(() => {});
    this.scheduled.set(sessionId, done);
    return done;
  }

  private async runOne(sessionId: string): Promise<void> {
    if (this.quitting) {
      this.scheduled.delete(sessionId);
      return;
    }
    // A call continued while its recap waited is open again: its next close
    // re-marks the recap, so this turn leaves the mark as it is.
    if (this.cancelled.delete(sessionId)) {
      this.scheduled.delete(sessionId);
      return;
    }
    const controller = new AbortController();
    this.controllers.add(controller);
    this.runningController = controller;
    this.running = sessionId;
    this.deps.onStarted?.(sessionId);
    let outcome: CallRecapRunOutcome;
    try {
      const run = this.deps.runRecap ?? runCallRecap;
      outcome = await run(sessionId, {
        sessionsRoot: this.deps.sessionsRoot,
        profilesRoot: this.deps.profilesRoot,
        resolveProvider: this.deps.resolveProvider,
        loadInput:
          this.deps.loadInput ??
          ((id, metadata) =>
            loadCallRecapInput(
              { sessionsRoot: this.deps.sessionsRoot, profilesRoot: this.deps.profilesRoot },
              id,
              metadata,
            )),
        signal: controller.signal,
        onEvidenceDropped: (count) =>
          log("warn", "recap.evidence-dropped", { sessionId, dropped: count }),
      });
    } catch (error) {
      // A disk error writing the state or the file: reported, never thrown at a caller.
      outcome = { kind: "error", message: error instanceof Error ? error.message : String(error) };
    } finally {
      this.controllers.delete(controller);
      if (this.runningController === controller) this.runningController = null;
      this.running = null;
      this.scheduled.delete(sessionId);
    }
    log(outcome.kind === "error" ? "warn" : "info", "recap.finished", {
      sessionId,
      outcome: outcome.kind,
      ...(outcome.kind === "complete"
        ? { version: outcome.version, structured: outcome.structured }
        : {}),
    });
    this.deps.onFinished?.(sessionId, outcome);
  }

  private async settleAtCap(summary: SessionMetadata): Promise<void> {
    await updateSessionMetadata(this.deps.sessionsRoot, summary.sessionId, (current) => {
      const state = callRecapStateOf(current);
      if (
        (state.status !== "pending" && state.status !== "generating") ||
        state.attempts < CALL_RECAP_MAX_ATTEMPTS
      ) {
        return current;
      }
      return {
        ...current,
        recap: {
          ...state,
          status: "failed",
          lastError: state.lastError ?? CALL_RECAP_INTERRUPTED_MESSAGE,
        },
      };
    });
  }
}
