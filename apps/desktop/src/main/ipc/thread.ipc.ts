import { BrowserWindow, ipcMain } from "electron";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { IPC_CHANNELS, type ThreadNavigateAction } from "@shared/types";
import { captureScreenshot, type CapturedScreenshot } from "../capture/screenshot-capture";
import { logError } from "../observability/log";
import type { SessionEventLog } from "../session/session-manager";
import { readScreenshotAsDataUrl, saveScreenshotPng } from "../thread/screenshot-store";

export interface RegisterThreadIpcOptions {
  eventLog: SessionEventLog;
  /**
   * A *live* getter, not a fixed path (`docs/execution-plan.md` Phase 9):
   * screenshots now live inside the current session's own folder
   * (`<sessionsRoot>/<sessionId>/screenshots/`), so this is re-resolved on
   * every call rather than captured once at `bootstrap()` time. `null` means
   * no session is currently active — capture is unavailable, the same way
   * "no screen source" already is, rather than a thrown error for an
   * ordinary, expected state.
   */
  getScreenshotsRoot: () => string | null;
  getCaptureDisplayId: () => string | null;
}

export interface ThreadIpc {
  /**
   * The same path `thread:capture-screenshot` uses internally, exposed so a
   * caller outside the renderer boundary (the `captureScreenshot` global
   * shortcut handler in `bootstrap()`) can trigger a capture too, with the
   * exact same broadcast — mirrors why `registerOverlayIpc` returns
   * `{ setClickThrough }` for the same reason.
   */
  captureScreenshot: () => Promise<SessionEvent | null>;
  /** The same broadcast path for the four navigation shortcut handlers — see `bootstrap()`. */
  navigate: (action: ThreadNavigateAction) => void;
  /**
   * Append one event and broadcast it — the same pair `captureScreenshot`
   * performs internally, exposed for the one other main-process producer of
   * session events: the transcription engine (`TranscriptionService`, Phase
   * 11), whose speech events reach the renderer through this existing
   * `thread:event-appended` broadcast rather than a channel of their own.
   */
  appendAndBroadcast: (event: SessionEvent) => Promise<void>;
}

/**
 * The live session thread's IPC surface (`docs/execution-plan.md` Phase 7,
 * rewired in Phase 9 onto a real per-session folder). Composes three
 * already-tested pieces — the live `desktopCapturer` call
 * (`captureScreenshot`), the pure-ish file store (`screenshot-store.ts`), and
 * the current session's own real event log (`eventLog`, backed by
 * `SessionManager` — see `src/main/index.ts`'s `bootstrap()`) — into the one
 * flow a manual screenshot actually needs: capture -> save PNG -> build a
 * `screen` event with a *relative* `imageRef` -> append -> broadcast.
 * Nothing here ever hands a byte of image data to the event log — only the
 * relative reference `saveScreenshotPng` returns.
 */
export function registerThreadIpc(options: RegisterThreadIpcOptions): ThreadIpc {
  const broadcastEvent = (event: SessionEvent): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.threadEventAppended, event);
    }
  };

  const broadcastScreenshotCaptured = (): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.threadScreenshotCaptured);
    }
  };

  const broadcastNavigate = (action: ThreadNavigateAction): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.threadNavigate, action);
    }
  };

  const appendAndBroadcast = async (event: SessionEvent): Promise<void> => {
    await options.eventLog.append(event);
    broadcastEvent(event);
  };

  /**
   * `captureScreenshot` itself doesn't throw for the ordinary "no source
   * available" case (it returns `null`, matching `getScreenSource`'s own
   * documented behaviour) — this only catches the unexpected case, a real
   * Electron/OS failure (e.g. a `desktopCapturer.getSources()` rejection),
   * logs it with the display it was aimed at, and rethrows unchanged so the
   * caller's existing behaviour (an ordinary rejected IPC invoke) is
   * untouched. `displayId` identifies *where*; the error's own message/stack
   * travels through `logError`'s sanctioned `err.message`/`err.stack`
   * channel, scrubbed and capped, rather than as a `message` field (which
   * `redactFields` would otherwise turn into a useless `messageChars` count).
   */
  const captureScreenshotLogged = async (): Promise<CapturedScreenshot | null> => {
    const displayId = options.getCaptureDisplayId();
    try {
      return await captureScreenshot(displayId);
    } catch (error) {
      logError("thread.ipc:capture.failed", error, { displayId });
      throw error;
    }
  };

  const captureAndAppend = async (): Promise<SessionEvent | null> => {
    const screenshotsRoot = options.getScreenshotsRoot();
    if (!screenshotsRoot) return null; // no active session — nothing to capture into

    const captured = await captureScreenshotLogged();
    if (!captured) return null;

    const t = Date.now();
    const saved = await saveScreenshotPng(screenshotsRoot, captured.pngBuffer, t);
    // The only place a `screen` event is ever constructed in this build:
    // `imageRef` is always `saved.imageRef` (a relative path built by
    // `screenshot-ref.ts`) — never the buffer, never a data URI. See
    // `event-log.test.ts`'s "screen events never carry base64 into the log".
    const event: SessionEvent = { t, kind: "screen", imageRef: saved.imageRef };

    await appendAndBroadcast(event);
    broadcastScreenshotCaptured();
    return event;
  };

  const captureForAsk = async (): Promise<{ imageRef: string } | null> => {
    const screenshotsRoot = options.getScreenshotsRoot();
    if (!screenshotsRoot) return null;
    const captured = await captureScreenshotLogged();
    if (!captured) return null;
    const saved = await saveScreenshotPng(screenshotsRoot, captured.pngBuffer, Date.now());
    broadcastScreenshotCaptured();
    return { imageRef: saved.imageRef };
  };

  ipcMain.handle(IPC_CHANNELS.threadGetEvents, () => options.eventLog.readAll());

  ipcMain.handle(IPC_CHANNELS.threadCaptureScreenshot, () => captureAndAppend());
  ipcMain.handle(IPC_CHANNELS.threadCaptureScreenshotForAsk, () => captureForAsk());

  ipcMain.handle(IPC_CHANNELS.threadGetScreenshot, (_event, imageRef: unknown) => {
    if (typeof imageRef !== "string") {
      throw new Error("thread:get-screenshot expects a string imageRef");
    }
    const screenshotsRoot = options.getScreenshotsRoot();
    if (!screenshotsRoot) return null;
    return readScreenshotAsDataUrl(screenshotsRoot, imageRef);
  });

  return { captureScreenshot: captureAndAppend, navigate: broadcastNavigate, appendAndBroadcast };
}
