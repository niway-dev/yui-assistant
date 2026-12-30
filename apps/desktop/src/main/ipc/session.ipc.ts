import {
  isValidSessionId,
  listSessions,
  readSessionDigest,
  readSessionEvents,
  readSessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { BrowserWindow, ipcMain } from "electron";
import {
  IPC_CHANNELS,
  answeringTreeFor,
  isSelectionAllowed,
  isSessionSettings,
  llmCatalogEntry,
  recordableSessionSettings,
  sessionAnswers,
  sessionKindOf,
  type ContinueSessionResult,
  type CurrentSession,
  type DigestActionRefusal,
  type FreeSessionsRefusal,
  type PartEndReason,
  type RedigestFailedResult,
  type RefusedSession,
  type SessionSummary,
  type TranscriptionMode,
} from "@shared/types";
import type { FreeSessionsGate } from "../free-sessions/free-sessions-service";
import type { SessionManager } from "../session/session-manager";

export interface RegisterSessionIpcOptions {
  sessionsRoot: string;
  sessionManager: SessionManager;
  /** Fired after the session folder exists — `bootstrap()` starts the transcription engine here. */
  onStarted?: (sessionId: string) => void;
  /** Awaited before the durable close — `bootstrap()` invalidates the transcription run here. Must be fast (spec §7). */
  onClosing?: (sessionId: string) => Promise<void>;
  /** Fired after the durable close and the `session:changed` broadcast — `bootstrap()` stops the transcription engine here. */
  onClosed?: (sessionId: string) => void;
  /**
   * Whether an engine implements a transcription mode. A session refuses to
   * start on one that has none (`gemini-live`, owner decision 2026-10-13)
   * rather than starting and looking like it listens. Absent: every mode.
   */
  transcriptionModeAvailable?: (mode: TranscriptionMode) => boolean;
  /** The mode a session started without settings inherits — checked the same way. */
  defaultTranscriptionMode?: () => TranscriptionMode;
  /** Fired after every `session:changed` broadcast (start, continue, close) — `bootstrap()` re-arms the auto-close timer here (ADR-0083). */
  onChanged?: (session: CurrentSession | null) => void;
  /** Free-sessions policy for the manual History actions (ADR-0095); those checks never charge. Absent in tests. */
  freeSessions?: FreeSessionsGate;
}

/** What `registerSessionIpc` hands back to the composition root. */
export interface SessionIpc {
  /**
   * Closes the current part through the same path `session:close` takes
   * (`onClosing`, the durable close, the broadcast, `onClosed`), recording
   * why it ended. Auto-close (ADR-0083) is the caller. `null` when idle.
   */
  closeCurrent(endReason: PartEndReason): Promise<{ sessionId: string } | null>;
}

/**
 * Session lifecycle and the post-session digest loop's request/response IPC
 * surface (`docs/execution-plan.md` Phase 9). `start`/`close` delegate
 * straight to `SessionManager` — `close` returns whatever
 * `SessionManager.closeSession()` returns, which is already instant
 * regardless of digest latency (D24), so this handler needs no extra
 * unawaited-work plumbing of its own.
 *
 * The optional `onStarted`/`onClosing`/`onClosed` hooks are the one seam
 * another subsystem hangs off the session lifecycle (Phase 11's
 * transcription engine — see `bootstrap()`). They are deliberately *not* a
 * second `SessionManager` responsibility: starting/stopping a transcription
 * child is an app-composition concern, and keeping it here leaves `SessionManager`
 * free of it.
 *
 * The `digest-started`/`digest-finished` *broadcast* channels are
 * deliberately **not** wired here: `SessionManager`'s `onDigestStarted`/
 * `onDigestFinished` callbacks are supplied at construction time in
 * `bootstrap()` (`src/main/index.ts`), before this function ever runs —
 * see that file's own comment for why the ordering makes that the simpler,
 * correct place for it, mirroring `registerOverlayWindow`'s own inline
 * `isQuitting`/`loadRenderer` callbacks in the same file.
 *
 * `session:changed` (spec "Data flow") is broadcast to every window right
 * after a successful start (once `onStarted` has run) and right after a
 * close that actually closed something (with `null`, before `onClosed`
 * runs) — never for a `close` on an already-idle session, since nothing
 * changed. The second window's own `SessionProvider` (a later task) follows
 * the current session without a remount purely off this broadcast.
 */
export function registerSessionIpc(options: RegisterSessionIpcOptions): SessionIpc {
  const { sessionsRoot, sessionManager } = options;

  const broadcast = (channel: string, payload: unknown): void => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
  };
  const broadcastChanged = (): void => {
    const current = sessionManager.getCurrentSession();
    broadcast(IPC_CHANNELS.sessionChanged, current);
    options.onChanged?.(current);
  };

  const closeCurrent = async (endReason: PartEndReason): Promise<{ sessionId: string } | null> => {
    const current = sessionManager.getCurrentSessionId();
    if (current) await options.onClosing?.(current);
    const result = await sessionManager.closeSession(endReason);
    // Skip the broadcast (and `onClosed`) when there was nothing to close —
    // mirrors `onClosing`'s own "skip when idle" guard above; nothing
    // actually changed, so nothing should be announced as changed.
    if (result) {
      broadcastChanged();
      options.onClosed?.(result.sessionId);
    }
    return result;
  };

  ipcMain.handle(IPC_CHANNELS.sessionGetCurrent, (): CurrentSession | null =>
    sessionManager.getCurrentSession(),
  );

  ipcMain.handle(
    IPC_CHANNELS.sessionStart,
    async (
      _event,
      rawProfileSlug: unknown,
      rawSettings: unknown,
    ): Promise<{ sessionId: string }> => {
      if (typeof rawProfileSlug !== "string" || rawProfileSlug.length === 0) {
        throw new Error("session:start expects a non-empty profile slug");
      }
      if (rawSettings !== undefined && !isSessionSettings(rawSettings)) {
        throw new Error("session:start expects a SessionSettings object or nothing");
      }
      // The answering tree decides (ADR-0069): a tier that is coming soon or
      // switched off is refused here rather than recorded on a session whose
      // every Ask would then answer somewhere the person did not choose.
      if (rawSettings !== undefined) {
        const answers = sessionAnswers(rawSettings);
        if (!isSelectionAllowed(answeringTreeFor(answers), answers)) {
          throw new Error(
            `session:start refused: ${answers.tier} is not available right now — answers run on this Mac or with your own key`,
          );
        }
        // Untrusted input, same discipline `llm-models.ipc.ts` documents: an id
        // that does not resolve through `llmCatalogEntry` is rejected rather
        // than silently falling back to the catalog default while the stored
        // session record still claims the unknown id.
        if (llmCatalogEntry(answers.localModelId) === null) {
          throw new Error(
            `session:start expects the local model to be a known catalog id, got "${answers.localModelId}"`,
          );
        }
      }
      const transcriptionMode =
        rawSettings?.transcriptionMode ?? options.defaultTranscriptionMode?.() ?? null;
      if (
        transcriptionMode !== null &&
        options.transcriptionModeAvailable &&
        !options.transcriptionModeAvailable(transcriptionMode)
      ) {
        throw new Error(
          `session:start refused: the "${transcriptionMode}" transcription mode is not built yet — choose the local model`,
        );
      }
      // `transcriptionModelId` is no longer validated against a catalog:
      // ADR-0025 removed the only engine that offered a choice of checkpoint,
      // so there is no catalog to check against. `SessionSettings` still
      // carries the field because sessions recorded before then have one.
      // ADR-0088: a solo session hears the microphone only, whatever audio
      // mode the draft carried, so the rail's capture owner never opens the system stream.
      const settings =
        rawSettings === undefined
          ? undefined
          : sessionKindOf(rawSettings) === "solo"
            ? { ...rawSettings, audioMode: "microphone" as const }
            : rawSettings;
      const result = await sessionManager.startSession(
        rawProfileSlug,
        settings === undefined ? undefined : recordableSessionSettings(settings),
      );
      options.onStarted?.(result.sessionId);
      broadcastChanged();
      return result;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.sessionClose,
    (): Promise<{ sessionId: string } | null> => closeCurrent("ended"),
  );

  // Continuing a call (ADR-0083) is a start of its next part: the same
  // `onStarted` hook (transcription, rail, router) and the same broadcast.
  // The session keeps the settings it froze at its first start, so nothing
  // here re-validates them.
  ipcMain.handle(
    IPC_CHANNELS.sessionContinue,
    async (_event, rawSessionId: unknown): Promise<ContinueSessionResult> => {
      if (typeof rawSessionId !== "string" || rawSessionId.length === 0) {
        throw new Error("session:continue expects a non-empty sessionId");
      }
      const result = await sessionManager.continueSession(rawSessionId);
      if (result.ok) {
        options.onStarted?.(result.sessionId);
        broadcastChanged();
      }
      return result;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.sessionListHistory,
    (): Promise<SessionSummary[]> => listSessions(sessionsRoot),
  );

  ipcMain.handle(
    IPC_CHANNELS.sessionGetEvents,
    (_event, rawSessionId: unknown): Promise<SessionEvent[]> => {
      if (typeof rawSessionId !== "string" || rawSessionId.length === 0) {
        throw new Error("session:get-events expects a non-empty sessionId");
      }
      return readSessionEvents(sessionsRoot, rawSessionId);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.sessionGetDigest,
    (_event, rawSessionId: unknown): Promise<string | null> => {
      if (typeof rawSessionId !== "string" || rawSessionId.length === 0) {
        throw new Error("session:get-digest expects a non-empty sessionId");
      }
      return readSessionDigest(sessionsRoot, rawSessionId);
    },
  );

  const refusalFor = (sessionId: string, startedAt: number): FreeSessionsRefusal | null => {
    if (!options.freeSessions) return null;
    const check = options.freeSessions.check({ sessionId, startedAt });
    return check.ok ? null : check.code;
  };

  ipcMain.handle(
    IPC_CHANNELS.sessionGenerateDigest,
    async (_event, rawSessionId: unknown): Promise<DigestActionRefusal> => {
      // Checked before the id becomes a path in the metadata read below.
      if (typeof rawSessionId !== "string" || rawSessionId.length === 0) {
        throw new Error("session:generate-digest expects a non-empty sessionId");
      }
      if (!isValidSessionId(rawSessionId)) {
        throw new Error("session:generate-digest expects a valid sessionId");
      }
      const metadata = await readSessionMetadata(sessionsRoot, rawSessionId);
      if (metadata) {
        const refusal = refusalFor(rawSessionId, metadata.startedAt);
        if (refusal !== null) return { refused: refusal };
      }
      await sessionManager.generateDigest(rawSessionId);
      return {};
    },
  );

  ipcMain.handle(IPC_CHANNELS.sessionRedigestFailed, async (): Promise<RedigestFailedResult> => {
    const refused: RefusedSession[] = [];
    const sessionIds = await sessionManager.redigestFailedSessions((sessionId, startedAt) => {
      const refusal = refusalFor(sessionId, startedAt);
      if (refusal === null) return true;
      refused.push({ sessionId, code: refusal });
      return false;
    });
    return { sessionIds, refused };
  });

  ipcMain.handle(
    IPC_CHANNELS.sessionResummarize,
    async (_event, rawSessionIds: unknown): Promise<RedigestFailedResult> => {
      if (!Array.isArray(rawSessionIds) || rawSessionIds.length === 0) {
        throw new Error("session:resummarize expects a non-empty array of session ids");
      }
      if (!rawSessionIds.every((id) => isValidSessionId(id))) {
        throw new Error("session:resummarize expects valid session ids");
      }
      const refused: RefusedSession[] = [];
      const sessionIds = await sessionManager.resummarize(
        rawSessionIds as string[],
        (sessionId, startedAt) => {
          const refusal = refusalFor(sessionId, startedAt);
          if (refusal === null) return true;
          refused.push({ sessionId, code: refusal });
          return false;
        },
      );
      return { sessionIds, refused };
    },
  );

  return { closeCurrent };
}
