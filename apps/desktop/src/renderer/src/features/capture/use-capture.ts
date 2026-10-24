import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { CaptureState } from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";
import { listAudioInputs, usableSavedMicrophone } from "./mic-capture";
import { captureEngine, type CaptureErrors, type CaptureSession } from "./capture-engine";

export type { CaptureErrors } from "./capture-engine";

export interface UseCaptureResult {
  /** `mic`/`system` channel status, computed the same way on every platform (`capture-state.ts`). */
  captureState: CaptureState;
  /** 0..1, published at the engine's meter interval. Only meaningful while the corresponding channel is `active`. */
  micLevel: number;
  systemLevel: number;
  isRunning: boolean;
  isStarting: boolean;
  /** The real error from the last acquisition attempt, per channel — never fabricated, cleared on the next attempt. */
  errors: CaptureErrors;
  /** The microphone is muted from the rail: its channel still reads `active`, its level is 0, nothing from it is transcribed. */
  micMuted: boolean;
  start: (session?: CaptureSession | null) => Promise<void>;
  stop: () => void;
}

/**
 * A thin `useSyncExternalStore` binding over the capture engine singleton
 * (spec §9). The pipeline — streams, worklet taps, VAD, segment submission —
 * lives in `capture-engine.ts`, outside React, so hiding a surface or
 * remounting a panel no longer tears capture down mid-conversation. The
 * widget's two meters are what render from it today
 * (`features/widget/widget.tsx`).
 *
 * Deliberately no unmount effect that stops capture: releasing the devices
 * when the component that happened to start them goes away is precisely the
 * defect §9 fixes. Capture ends when something asks it to end (`stop()`), not
 * when a tab is switched.
 */
export function useCapture(): UseCaptureResult {
  const { settings } = useSettings();
  const snapshot = useSyncExternalStore(
    captureEngine.subscribe,
    captureEngine.getSnapshot,
    captureEngine.getSnapshot,
  );

  // A grant/revoke made outside this window (System Settings) never notifies
  // this app on its own — Electron/macOS expose no such event
  // (Phase 4 entry: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status). Re-checking on refocus is the same
  // signal real-world apps rely on: the user leaving to change a permission
  // and coming back is exactly what "refocus" means here. This also covers
  // `SetupWizard` granting a permission while this hook's own initial
  // check already ran (both mount at the same time, see `app.tsx`). Note
  // mic/camera tend to reflect a grant live; Screen Recording specifically
  // can still need a full app relaunch on some macOS versions even after this
  // re-check reads "granted" — a real OS limitation `permissions.ts`'s own
  // doc comment already calls out.
  useEffect(() => {
    const refresh = (): void => {
      void captureEngine.refreshPermissions();
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  const start = useCallback(
    async (session: CaptureSession | null = null) => {
      // The default microphone chosen in setup is the *initial* pin; the
      // engine keeps the device for the run once it has one.
      let micDeviceId: string | null = null;
      if (settings.microphoneDeviceId !== null) {
        try {
          micDeviceId = usableSavedMicrophone(settings.microphoneDeviceId, await listAudioInputs());
        } catch {
          micDeviceId = null;
        }
      }
      await captureEngine.start({
        audioMode: settings.audioMode,
        captureDisplayId: settings.captureDisplayId,
        session,
        micDeviceId,
      });
    },
    [settings.audioMode, settings.captureDisplayId, settings.microphoneDeviceId],
  );

  return {
    captureState: snapshot.captureState,
    micLevel: snapshot.micLevel,
    systemLevel: snapshot.systemLevel,
    isRunning: snapshot.isRunning,
    isStarting: snapshot.isStarting,
    errors: snapshot.errors,
    micMuted: snapshot.micMuted,
    start,
    stop: captureEngine.stop,
  };
}
