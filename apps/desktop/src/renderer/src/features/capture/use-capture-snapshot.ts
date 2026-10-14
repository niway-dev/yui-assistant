import { useSyncExternalStore } from "react";
import { captureEngine, type CaptureEngineSnapshot } from "./capture-engine";

/** The capture engine's whole snapshot, for the parts `useCapture` does not expose (the pinned microphone, the picked display). */
export function useCaptureSnapshot(): CaptureEngineSnapshot {
  return useSyncExternalStore(
    captureEngine.subscribe,
    captureEngine.getSnapshot,
    captureEngine.getSnapshot,
  );
}
