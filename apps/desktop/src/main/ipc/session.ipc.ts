import {
  isValidSessionId,
  listSessions,
  readSessionDigest,
  readSessionEvents,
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
  type CurrentSession,
  type RedigestFailedResult,
  type SessionSummary,
  type TranscriptionMode,
} from "@shared/types";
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
export function registerSessionIpc(options: RegisterSessionIpcOptions): void {
  const { sessionsRoot, sessionManager } = options;

  const broadcast = (channel: string, payload: unknown): void => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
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
      // `sessionAnswers` also reads a legacy `reasoningMode`, so an old
      // renderer's request is judged the same way.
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
      const result = await sessionManager.startSession(
        rawProfileSlug,
        rawSettings === undefined ? undefined : recordableSessionSettings(rawSettings),
      );
      options.onStarted?.(result.sessionId);
      broadcast(IPC_CHANNELS.sessionChanged, sessionManager.getCurrentSession());
      return result;
    },
  );

  ipcMain.handle(IPC_CHANNELS.sessionClose, async (): Promise<{ sessionId: string } | null> => {
    const current = sessionManager.getCurrentSessionId();
    if (current) await options.onClosing?.(current);
    const result = await sessionManager.closeSession();
    // Skip the broadcast (and `onClosed`) when there was nothing to close —
    // mirrors `onClosing`'s own "skip when idle" guard above; nothing
    // actually changed, so nothing should be announced as changed.
    if (result) {
      broadcast(IPC_CHANNELS.sessionChanged, null);
      options.onClosed?.(result.sessionId);
    }
    return result;
  });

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

  ipcMain.handle(
    IPC_CHANNELS.sessionGenerateDigest,
    async (_event, rawSessionId: unknown): Promise<void> => {
      if (typeof rawSessionId !== "string" || rawSessionId.length === 0) {
        throw new Error("session:generate-digest expects a non-empty sessionId");
      }
      await sessionManager.generateDigest(rawSessionId);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.sessionRedigestFailed,
    async (): Promise<RedigestFailedResult> => ({
      sessionIds: await sessionManager.redigestFailedSessions(),
    }),
  );

  ipcMain.handle(
    IPC_CHANNELS.sessionResummarize,
    async (_event, rawSessionIds: unknown): Promise<RedigestFailedResult> => {
      if (!Array.isArray(rawSessionIds) || rawSessionIds.length === 0) {
        throw new Error("session:resummarize expects a non-empty array of session ids");
      }
      if (!rawSessionIds.every((id) => isValidSessionId(id))) {
        throw new Error("session:resummarize expects valid session ids");
      }
      return { sessionIds: await sessionManager.resummarize(rawSessionIds as string[]) };
    },
  );
}
