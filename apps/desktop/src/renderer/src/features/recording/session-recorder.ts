import { useSyncExternalStore } from "react";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { logError } from "@renderer/lib/log";
import { sessionSavesCallAudio, type CurrentSession } from "@shared/types";
import { createCallRecorder, type CallRecorder, type CallRecorderOptions } from "./call-recorder";

/** What the rail shows: nothing, the red dot, or the dimmed dot. */
export type CallRecordingIndicator = "off" | "recording" | "paused";

/** How long End waits for the recording to finish before the session closes anyway. */
export const RECORDER_STOP_TIMEOUT_MS = 10_000;

/**
 * The session window's one call recorder, beside its one capture engine
 * (`useSessionCapture` drives both). A session records only when its own
 * frozen settings say so (`sessionSavesCallAudio`); with saving off nothing
 * is created and nothing reaches main.
 */
export interface SessionRecorder {
  /** Starts recording `session` if it saves audio; a no-op for the session already recording. Never rejects. */
  begin(session: CurrentSession): Promise<void>;
  pause(): void;
  resume(): void;
  /** Finishes the file and ends the part, bounded by `RECORDER_STOP_TIMEOUT_MS`. Never rejects. */
  end(): Promise<void>;
  indicator(): CallRecordingIndicator;
  subscribe(listener: () => void): () => void;
}

export function createSessionRecorder(
  create: (options: CallRecorderOptions) => CallRecorder,
  stopTimeoutMs = RECORDER_STOP_TIMEOUT_MS,
): SessionRecorder {
  let current: CallRecorder | null = null;
  /** Which part `current` records: a resumed call (ADR-0083) is the same session, a new part. */
  let currentPart = 0;
  let detach: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of listeners) listener();
  };

  const release = (recorder: CallRecorder): Promise<void> => {
    if (current === recorder) {
      detach?.();
      detach = null;
      current = null;
      notify();
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        logError("session-recorder:end", new Error("call audio did not finish in time"));
        resolve();
      }, stopTimeoutMs);
    });
    return Promise.race([recorder.stop(), timeout]).finally(() => clearTimeout(timer));
  };

  return {
    begin: async (session) => {
      const partIndex = session.partIndex ?? 0;
      if (current?.sessionId === session.sessionId && currentPart === partIndex) {
        await current.start();
        return;
      }
      if (current) void release(current);
      if (!sessionSavesCallAudio(session.settings)) return;
      // Each part has its own file and its own timeline origin: the part's start.
      const recorder = create({
        sessionId: session.sessionId,
        startedAt: session.partStartedAt ?? session.startedAt,
        audioMode: session.settings.audioMode,
        ...(session.partIndex !== undefined ? { partIndex: session.partIndex } : {}),
      });
      current = recorder;
      currentPart = partIndex;
      detach = recorder.subscribe(notify);
      notify();
      try {
        await recorder.start();
      } catch (error) {
        logError("session-recorder:begin", error);
      }
    },
    pause: () => current?.pause(),
    resume: () => current?.resume(),
    end: async () => {
      if (current) await release(current);
    },
    indicator: () => {
      const state = current?.getState();
      if (state === "recording") return "recording";
      if (state === "paused") return "paused";
      return "off";
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The rail window's recorder, fed by the one capture engine. */
export const sessionRecorder: SessionRecorder = createSessionRecorder((options) =>
  createCallRecorder(options, { onFrame: captureEngine.onFrame }),
);

/** The rail's "Saving audio" indicator state. */
export function useCallRecordingIndicator(
  recorder: SessionRecorder = sessionRecorder,
): CallRecordingIndicator {
  return useSyncExternalStore(recorder.subscribe, recorder.indicator, recorder.indicator);
}
