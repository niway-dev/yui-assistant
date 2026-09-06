import { listSessions, readSessionEvents } from "@invisible-assistant/overlay-core/session-store";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { ipcMain } from "electron";
import { IPC_CHANNELS, type CurrentSession, type SessionSummary } from "@shared/types";
import type { SessionManager } from "../session/session-manager";

export interface RegisterSessionIpcOptions {
  sessionsRoot: string;
  sessionManager: SessionManager;
  /** Fired after the session folder exists — `bootstrap()` starts the transcription engine here. */
  onStarted?: (sessionId: string) => void;
  /** Awaited before the durable close — `bootstrap()` invalidates the transcription run here. Must be fast (spec §7). */
  onClosing?: (sessionId: string) => Promise<void>;
}

/**
 * Session lifecycle and the post-session digest loop's request/response IPC
 * surface (`docs/execution-plan.md` Phase 9). `start`/`close` delegate
 * straight to `SessionManager` — `close` returns whatever
 * `SessionManager.closeSession()` returns, which is already instant
 * regardless of digest latency (D24), so this handler needs no extra
 * unawaited-work plumbing of its own.
 *
 * The optional `onStarted`/`onClosing` hooks are the one seam another
 * subsystem hangs off the session lifecycle (Phase 11's transcription engine —
 * see `bootstrap()`). They are deliberately *not* a second `SessionManager`
 * responsibility: starting/stopping a Whisper child is an app-composition
 * concern, and keeping it here leaves `SessionManager` free of it.
 *
 * The `digest-started`/`digest-finished` *broadcast* channels are
 * deliberately **not** wired here: `SessionManager`'s `onDigestStarted`/
 * `onDigestFinished` callbacks are supplied at construction time in
 * `bootstrap()` (`src/main/index.ts`), before this function ever runs —
 * see that file's own comment for why the ordering makes that the simpler,
 * correct place for it, mirroring `registerOverlayWindow`'s own inline
 * `isQuitting`/`loadRenderer` callbacks in the same file.
 */
export function registerSessionIpc(options: RegisterSessionIpcOptions): void {
  const { sessionsRoot, sessionManager } = options;

  ipcMain.handle(IPC_CHANNELS.sessionGetCurrent, (): CurrentSession | null => {
    const sessionId = sessionManager.getCurrentSessionId();
    const profileSlug = sessionManager.getCurrentProfileSlug();
    return sessionId && profileSlug ? { sessionId, profileSlug } : null;
  });

  ipcMain.handle(
    IPC_CHANNELS.sessionStart,
    async (_event, rawProfileSlug: unknown): Promise<{ sessionId: string }> => {
      if (typeof rawProfileSlug !== "string" || rawProfileSlug.length === 0) {
        throw new Error("session:start expects a non-empty profile slug");
      }
      const result = await sessionManager.startSession(rawProfileSlug);
      options.onStarted?.(result.sessionId);
      return result;
    },
  );

  ipcMain.handle(IPC_CHANNELS.sessionClose, async (): Promise<{ sessionId: string } | null> => {
    const current = sessionManager.getCurrentSessionId();
    if (current) await options.onClosing?.(current);
    return sessionManager.closeSession();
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
    IPC_CHANNELS.sessionGenerateDigest,
    async (_event, rawSessionId: unknown): Promise<void> => {
      if (typeof rawSessionId !== "string" || rawSessionId.length === 0) {
        throw new Error("session:generate-digest expects a non-empty sessionId");
      }
      await sessionManager.generateDigest(rawSessionId);
    },
  );
}
