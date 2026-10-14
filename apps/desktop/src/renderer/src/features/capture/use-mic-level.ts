import { useEffect, useState } from "react";
import { computeMeterLevel } from "./level-meter";
import { acquireMicStream } from "./mic-capture";

export type MicLevelStatus = "idle" | "listening" | "unavailable";

export interface MicLevel {
  /** 0..1, the loudness of the last ~50 ms of the chosen microphone. */
  level: number;
  /** `unavailable` when the device could not be opened (no permission, unplugged). */
  status: MicLevelStatus;
}

const POLL_MS = 60;

/**
 * A live level from one microphone, for a screen that only needs to show that
 * sound is arriving (the setup wizard's Audio step). It opens its own short
 * stream and tears it down on change or unmount — it never touches the
 * capture engine, so it cannot start, pin or feed a call.
 *
 * `deviceId` is a concrete device id, or `null` for the system default.
 */
export function useMicLevel(deviceId: string | null, enabled = true): MicLevel {
  const [state, setState] = useState<MicLevel>({ level: 0, status: "idle" });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;

    void (async () => {
      try {
        stream = await acquireMicStream(deviceId);
        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        context.createMediaStreamSource(stream).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        setState({ level: 0, status: "listening" });
        timer = setInterval(() => {
          analyser.getFloatTimeDomainData(samples);
          setState({ level: computeMeterLevel(samples), status: "listening" });
        }, POLL_MS);
      } catch {
        if (!cancelled) setState({ level: 0, status: "unavailable" });
      }
    })();

    return () => {
      cancelled = true;
      if (timer !== null) clearInterval(timer);
      if (stream) for (const track of stream.getTracks()) track.stop();
      void context?.close().catch(() => {});
      setState({ level: 0, status: "idle" });
    };
  }, [deviceId, enabled]);

  return state;
}
