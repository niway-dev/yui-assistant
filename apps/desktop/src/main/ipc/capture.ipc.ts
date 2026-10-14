import { ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/types";
import { getScreenSource, listDisplays } from "../capture/capture-devices";
import type { SessionDisplay } from "../capture/session-display";
import { resolveSystemAudioStrategy } from "../capture/system-audio-strategy";

/**
 * Exposes the capture display picker, `desktopCapturer` source lookup, and
 * the resolved system-audio strategy to the renderer — `docs/execution-plan.md`
 * Phase 4. `desktopCapturer.getSources` is main-process-only since Electron
 * 17 (`docs/breaking-changes.md`), so `capture:get-screen-source` is the
 * renderer's only way to reach it.
 */
export function registerCaptureIpc(sessionDisplay: SessionDisplay): void {
  ipcMain.handle(IPC_CHANNELS.captureListDisplays, () => listDisplays());

  ipcMain.handle(IPC_CHANNELS.captureGetScreenSource, async (_event, displayId: unknown) => {
    if (displayId !== undefined && displayId !== null && typeof displayId !== "string") {
      throw new Error("capture:get-screen-source expects a string display id, null, or undefined");
    }
    return getScreenSource(typeof displayId === "string" ? displayId : null);
  });

  ipcMain.handle(IPC_CHANNELS.captureGetSystemAudioStrategy, () =>
    resolveSystemAudioStrategy(process.platform),
  );

  ipcMain.handle(IPC_CHANNELS.captureSetSessionDisplay, (_event, displayId: unknown) => {
    if (displayId !== null && (typeof displayId !== "string" || displayId.trim().length === 0)) {
      throw new Error("capture:set-session-display expects a non-empty string display id or null");
    }
    sessionDisplay.set(displayId);
  });
}
