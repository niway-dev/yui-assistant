import { ipcMain } from "electron";
import { IPC_CHANNELS, isLogRecordInput, type AppSurface } from "@shared/types";
import { emitForwarded } from "../observability/log";

export interface RegisterLogIpcOptions {
  /**
   * Maps the sending window's `WebContents` to the surface it renders, so a
   * forwarded record's `origin` names the real window instead of trusting
   * whatever the renderer claims. `null` for a `WebContents` this app does
   * not own (should not happen, but a forwarded record from one is dropped
   * rather than guessed at).
   */
  getSurfaceForWebContents(webContents: Electron.WebContents): AppSurface | null;
}

/**
 * `log:record` (spec 2026-09-12 §3.4, ADR-0013): a renderer's own
 * `log`/`logError`/window-error record, forwarded so one process (main) owns
 * the one log file. Registered with `ipcMain.on`, not `handle` — the
 * renderer sends this fire-and-forget and never awaits a reply.
 *
 * A malformed payload, or one from a `WebContents` this app cannot map to a
 * known surface, is dropped silently after being counted — logging must
 * never throw back at its caller, and a renderer is untrusted input here
 * exactly as every other IPC payload is.
 */
export function registerLogIpc(options: RegisterLogIpcOptions): { droppedCount(): number } {
  let dropped = 0;

  // `bootstrap()` re-runs on macOS `activate` once every window has closed,
  // which calls this again with a closure over the new windows — replace the
  // previous listener (whose closure references windows that may be
  // destroyed) rather than stacking a second one alongside it.
  ipcMain.removeAllListeners(IPC_CHANNELS.logRecord);

  ipcMain.on(IPC_CHANNELS.logRecord, (event, payload: unknown) => {
    const surface = options.getSurfaceForWebContents(event.sender);
    if (surface === null || !isLogRecordInput(payload)) {
      dropped += 1;
      return;
    }
    emitForwarded({
      level: payload.level,
      event: payload.event,
      origin: surface,
      ...(payload.fields ? { fields: payload.fields } : {}),
      ...(payload.err ? { err: payload.err } : {}),
    });
  });

  return { droppedCount: () => dropped };
}
