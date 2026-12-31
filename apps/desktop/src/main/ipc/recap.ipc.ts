import { randomBytes } from "node:crypto";
import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/types";
import type { AskPendingDecision } from "@shared/types/ask";
import type { RecapGenerateRequest, RecapStartResult, RecapStreamEvent } from "@shared/types/recap";
import type { CurrentSession } from "@shared/types/session";
import type { FreeSessionsSession } from "../free-sessions/free-sessions-service";
import { runRecap, type RecapSessionDeps } from "../ai/recap-session";
import { logError } from "../observability/log";
import {
  buildContextPreparation,
  type ContextPreparationTranscription,
} from "./context-preparation";

export interface RegisterRecapIpcOptions {
  /**
   * The job's own dependencies. Its `eventLog` is wrapped internally to
   * also broadcast `thread:event-appended` — exactly the reason
   * `ask.ipc.ts` wraps `askSessionDeps.eventLog` the same way (see that
   * module's own doc comment): a `recap` event appended through the raw log
   * would land in `events.jsonl` and never appear in the panel. A
   * `prepareContext` already set here (a test's own fake) is kept as-is;
   * otherwise one is built from `transcription` below, mirroring
   * `ask.ipc.ts` exactly via the shared `buildContextPreparation`.
   */
  recapDeps: RecapSessionDeps;
  getCurrentSession: () => CurrentSession | null;
  /**
   * Binds the session current when `recap:generate` runs to the run's own log
   * and free-sessions target, like Ask's `bindSessionLog` (ADR-0033 D5), so a
   * late recap cannot write to or charge the next call. Absent in tests: the
   * deps' own log and the current session are used.
   */
  bindSessionLog?: () => {
    eventLog: RecapSessionDeps["eventLog"];
    session?: FreeSessionsSession | null;
  };
  /** Absent when no transcription subsystem is wired: a recap then waits for nothing, same as Ask. */
  transcription?: ContextPreparationTranscription;
}

export interface RecapIpc {
  /** Aborts the in-flight recap, if any — session close is the only caller, mirroring `AskIpc.abortAll`. */
  abortAll(): void;
}

const VALID_DECISIONS = new Set<string>(["wait", "proceed", "cancel"]);

/**
 * The Recap IPC transport (spec 2026-09-11 §7): `recap:generate` starts
 * `runRecap` detached and returns `{ recapId, alreadyRunning }` immediately;
 * every event it yields is broadcast on `recap:event`, tagged with that id,
 * to every window — mirroring `ask.ipc.ts`'s own "one broadcast channel,
 * main owns delivery" shape.
 *
 * Single flight (this block's own load-bearing requirement): a recap is
 * several provider calls in a row, so starting a second one while the first
 * is still running would double the cost and race on the same durable log.
 * Exactly one recap may run at a time, tracked by a single mutable slot
 * rather than a map keyed by id — unlike Ask, which allows several
 * concurrent runs (one per `askId`), Recap allows exactly zero or one,
 * system-wide, so a second `recap:generate` call — from the same window or
 * a different one — returns the id already running instead of starting
 * another.
 */
export function registerRecapIpc(options: RegisterRecapIpcOptions): RecapIpc {
  const decisions = new Map<string, (decision: AskPendingDecision) => void>();
  let current: { recapId: string; controller: AbortController } | null = null;

  const broadcastEvent = (recapId: string, event: RecapStreamEvent): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.recapEvent, { recapId, event });
    }
  };

  /** Mirrors `ask.ipc.ts`'s own `eventLog` wrapper exactly — see its doc comment. */
  const wrapEventLog = (inner: RecapSessionDeps["eventLog"]): RecapSessionDeps["eventLog"] => ({
    readAll: () => inner.readAll(),
    append: async (event) => {
      await inner.append(event);
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send(IPC_CHANNELS.threadEventAppended, event);
      }
    },
  });

  const prepareContext =
    options.recapDeps.prepareContext ?? buildContextPreparation(options.transcription, decisions);

  const runAndBroadcast = async (
    profileSlug: string,
    cutoff: RecapGenerateRequest["captureCutoff"],
    recapId: string,
    controller: AbortController,
    session: FreeSessionsSession,
    innerEventLog: RecapSessionDeps["eventLog"],
  ): Promise<void> => {
    try {
      const deps: RecapSessionDeps = {
        ...options.recapDeps,
        eventLog: wrapEventLog(innerEventLog),
        session,
        prepareContext,
      };
      for await (const event of runRecap(profileSlug, cutoff, deps, recapId, controller.signal)) {
        broadcastEvent(recapId, event);
      }
    } catch (error) {
      // A defensive last resort, mirroring `ask.ipc.ts`'s own: `runRecap`
      // itself turns every expected failure into a yielded event.
      logError("recap.ipc:runAndBroadcast", error, { recapId });
      const message = error instanceof Error ? error.message : "An unknown error occurred.";
      broadcastEvent(recapId, { type: "failed", message });
    } finally {
      if (current?.recapId === recapId) current = null;
      decisions.delete(recapId);
    }
  };

  ipcMain.handle(IPC_CHANNELS.recapGenerate, (_event, request: unknown) => {
    const candidate = request as RecapGenerateRequest | null;
    if (current) {
      const result: RecapStartResult = { recapId: current.recapId, alreadyRunning: true };
      return result;
    }
    const session = options.getCurrentSession();
    if (!session) {
      throw new Error("recap:generate requires an active session");
    }
    // Bind the log and session identity now: a late recap must fail rather
    // than write to (or charge) a different call that became current later.
    const bound = options.bindSessionLog?.() ?? { eventLog: options.recapDeps.eventLog };
    const boundSession: FreeSessionsSession = bound.session ?? {
      sessionId: session.sessionId,
      startedAt: session.startedAt,
    };
    const recapId = randomBytes(8).toString("hex");
    const controller = new AbortController();
    current = { recapId, controller };
    void runAndBroadcast(
      session.profileSlug,
      candidate?.captureCutoff ?? null,
      recapId,
      controller,
      boundSession,
      bound.eventLog,
    );
    const result: RecapStartResult = { recapId, alreadyRunning: false };
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.recapResolvePending, (_event, payload: unknown) => {
    const candidate = payload as { recapId?: unknown; decision?: unknown } | null;
    if (
      typeof candidate?.recapId !== "string" ||
      typeof candidate.decision !== "string" ||
      !VALID_DECISIONS.has(candidate.decision)
    ) {
      throw new Error(
        "recap:resolve-pending expects { recapId: string, decision: 'wait' | 'proceed' | 'cancel' }",
      );
    }
    // A decision nobody is waiting for (a cancelled or already-finished
    // recap) is simply dropped — mirrors `ask.ipc.ts`'s own handler.
    decisions.get(candidate.recapId)?.(candidate.decision as AskPendingDecision);
  });

  return {
    abortAll: () => {
      current?.controller.abort("session-closed");
    },
  };
}
