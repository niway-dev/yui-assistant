import { BrowserWindow, ipcMain } from "electron";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { IPC_CHANNELS, type ThreadNavigateAction } from "@shared/types";
import { captureScreenshot } from "../capture/screenshot-capture";
import { readScreenshotAsDataUrl, saveScreenshotPng } from "../thread/screenshot-store";
import type { SessionEventLog } from "../thread/session-event-log";

export interface RegisterThreadIpcOptions {
  eventLog: SessionEventLog;
  screenshotsRoot: string;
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
}

/**
 * The live session thread's IPC surface (`docs/execution-plan.md` Phase 7).
 * Composes three already-tested pieces — the live `desktopCapturer` call
 * (`captureScreenshot`), the pure-ish file store (`screenshot-store.ts`), and
 * the placeholder event log (`session-event-log.ts`) — into the one flow a
 * manual screenshot actually needs: capture -> save PNG -> build a `screen`
 * event with a *relative* `imageRef` -> append -> broadcast. Nothing here
 * ever hands a byte of image data to the event log — only the relative
 * reference `saveScreenshotPng` returns.
 */
export function registerThreadIpc(options: RegisterThreadIpcOptions): ThreadIpc {
  const broadcastEvent = (event: SessionEvent): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.threadEventAppended, event);
    }
  };

  const broadcastNavigate = (action: ThreadNavigateAction): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.threadNavigate, action);
    }
  };

  const captureAndAppend = async (): Promise<SessionEvent | null> => {
    const captured = await captureScreenshot(options.getCaptureDisplayId());
    if (!captured) return null;

    const t = Date.now();
    const saved = await saveScreenshotPng(options.screenshotsRoot, captured.pngBuffer, t);
    // The only place a `screen` event is ever constructed in this build:
    // `imageRef` is always `saved.imageRef` (a relative path built by
    // `screenshot-ref.ts`) — never the buffer, never a data URI. See
    // `event-log.test.ts`'s "screen events never carry base64 into the log".
    const event: SessionEvent = { t, kind: "screen", imageRef: saved.imageRef };

    await options.eventLog.append(event);
    broadcastEvent(event);
    return event;
  };

  ipcMain.handle(IPC_CHANNELS.threadGetEvents, () => options.eventLog.readAll());

  ipcMain.handle(IPC_CHANNELS.threadCaptureScreenshot, () => captureAndAppend());

  ipcMain.handle(IPC_CHANNELS.threadGetScreenshot, (_event, imageRef: unknown) => {
    if (typeof imageRef !== "string") {
      throw new Error("thread:get-screenshot expects a string imageRef");
    }
    return readScreenshotAsDataUrl(options.screenshotsRoot, imageRef);
  });

  return { captureScreenshot: captureAndAppend, navigate: broadcastNavigate };
}
