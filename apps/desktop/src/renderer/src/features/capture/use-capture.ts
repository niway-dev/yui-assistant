import { useCallback, useEffect, useRef, useState } from "react";
import {
  audioModeWantsChannel,
  type CaptureState,
  type PermissionStatus,
  type SystemAudioStrategy,
} from "@shared/types";
import { useSettings } from "@renderer/app/settings-context";
import { computeCaptureChannelState } from "./capture-state";
import { computeMeterLevel } from "./level-meter";
import { acquireMicStream } from "./mic-capture";
import { acquireSystemAudioStream } from "./system-audio-capture";

/**
 * How often level readings are read from the analyser and pushed into React
 * state — not on every audio callback. `general-knowledge/desktop/media-pipeline.md`'s
 * own established pattern for this workspace's other Electron apps is "the
 * heavy pipeline lives outside React, throttled state into it"; 10 Hz is
 * plainly enough for a level meter a human is watching, and re-rendering
 * React at the audio hardware's own callback rate (hundreds of times a
 * second) would be pure waste for zero visible benefit.
 */
const METER_INTERVAL_MS = 100;
const ANALYSER_FFT_SIZE = 1024;

interface ChannelRig {
  stream: MediaStream;
  analyser: AnalyserNode;
  // `AnalyserNode.getFloatTimeDomainData` requires a plain-`ArrayBuffer`-backed
  // Float32Array specifically (TypeScript's DOM lib types, not just any
  // ArrayBufferLike) — spelled out explicitly rather than left to inference.
  buffer: Float32Array<ArrayBuffer>;
}

function buildRig(context: AudioContext, stream: MediaStream): ChannelRig {
  const analyser = context.createAnalyser();
  analyser.fftSize = ANALYSER_FFT_SIZE;
  context.createMediaStreamSource(stream).connect(analyser);
  return { stream, analyser, buffer: new Float32Array(analyser.fftSize) };
}

function teardownRig(rig: ChannelRig | null): void {
  if (!rig) return;
  for (const track of rig.stream.getTracks()) track.stop();
  rig.analyser.disconnect();
}

export interface CaptureErrors {
  mic: string | null;
  system: string | null;
}

export interface UseCaptureResult {
  /** `mic`/`system` channel status, computed the same way on every platform (`capture-state.ts`). */
  captureState: CaptureState;
  /** 0..1, published at `METER_INTERVAL_MS`. Only meaningful while the corresponding channel is `active`. */
  micLevel: number;
  systemLevel: number;
  isRunning: boolean;
  isStarting: boolean;
  /** The real error from the last acquisition attempt, per channel — never fabricated, cleared on the next attempt. */
  errors: CaptureErrors;
  start: () => Promise<void>;
  stop: () => void;
}

/**
 * The capture pipeline's one entry point for the renderer — device
 * acquisition, level metering and `captureState` all live here (or in the
 * pure modules it calls), never inside a component tree directly. A
 * component that mounts this hook (`capture-panel.tsx`) only ever reads its
 * published, throttled state.
 *
 * "Two independent channels, each with its own failure handling" (`09-reimplementation-reference.md`
 * §2) is structural here: `start()` attempts the microphone and system audio
 * acquisition independently, in an isolated try/catch each, so a failure on
 * one channel (e.g. a denied microphone) never prevents or masks the other
 * succeeding.
 */
export function useCapture(): UseCaptureResult {
  const { settings } = useSettings();

  const [permissionStatus, setPermissionStatus] = useState<PermissionStatus | null>(null);
  const [systemAudioStrategy, setSystemAudioStrategy] =
    useState<SystemAudioStrategy>("unavailable");
  const [isRunning, setIsRunning] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [micAcquired, setMicAcquired] = useState(false);
  const [systemAcquired, setSystemAcquired] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [systemLevel, setSystemLevel] = useState(0);
  const [errors, setErrors] = useState<CaptureErrors>({ mic: null, system: null });

  const audioContextRef = useRef<AudioContext | null>(null);
  const micRigRef = useRef<ChannelRig | null>(null);
  const systemRigRef = useRef<ChannelRig | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    void window.api.permissions.check().then(setPermissionStatus);
    void window.api.capture.getSystemAudioStrategy().then(setSystemAudioStrategy);
  }, []);

  const stop = useCallback((): void => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    teardownRig(micRigRef.current);
    teardownRig(systemRigRef.current);
    micRigRef.current = null;
    systemRigRef.current = null;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
    setMicAcquired(false);
    setSystemAcquired(false);
    setMicLevel(0);
    setSystemLevel(0);
    setIsRunning(false);
  }, []);

  // Release real devices on unmount — never leave a live microphone/system
  // audio stream open just because the component that started it went away.
  useEffect(() => stop, [stop]);

  const start = useCallback(async (): Promise<void> => {
    if (isRunning || isStarting) return;
    setIsStarting(true);
    setErrors({ mic: null, system: null });

    const context = new AudioContext();
    audioContextRef.current = context;

    const wantsMic = audioModeWantsChannel(settings.audioMode, "mic");
    const wantsSystem = audioModeWantsChannel(settings.audioMode, "system");

    let nextMicAcquired = false;
    let nextSystemAcquired = false;
    const nextErrors: CaptureErrors = { mic: null, system: null };

    if (wantsMic) {
      try {
        micRigRef.current = buildRig(context, await acquireMicStream());
        nextMicAcquired = true;
      } catch (error) {
        nextErrors.mic = error instanceof Error ? error.message : String(error);
      }
    }

    if (wantsSystem) {
      try {
        let sourceId: string | null = null;
        if (systemAudioStrategy === "desktop-capturer-legacy") {
          const source = await window.api.capture.getScreenSource(settings.captureDisplayId);
          sourceId = source?.id ?? null;
        }
        const stream = await acquireSystemAudioStream(systemAudioStrategy, sourceId);
        systemRigRef.current = buildRig(context, stream);
        nextSystemAcquired = true;
      } catch (error) {
        nextErrors.system = error instanceof Error ? error.message : String(error);
      }
    }

    setMicAcquired(nextMicAcquired);
    setSystemAcquired(nextSystemAcquired);
    setErrors(nextErrors);

    // Re-read permission status after the attempt: a request may have just
    // resolved a not-determined prompt, or a denial is only known for real
    // once acquisition was actually tried.
    void window.api.permissions.check().then(setPermissionStatus);

    intervalRef.current = setInterval(() => {
      const micRig = micRigRef.current;
      if (micRig) {
        micRig.analyser.getFloatTimeDomainData(micRig.buffer);
        setMicLevel(computeMeterLevel(micRig.buffer));
      }
      const systemRig = systemRigRef.current;
      if (systemRig) {
        systemRig.analyser.getFloatTimeDomainData(systemRig.buffer);
        setSystemLevel(computeMeterLevel(systemRig.buffer));
      }
    }, METER_INTERVAL_MS);

    setIsStarting(false);
    setIsRunning(true);
  }, [isRunning, isStarting, settings.audioMode, settings.captureDisplayId, systemAudioStrategy]);

  const wantsMic = audioModeWantsChannel(settings.audioMode, "mic");
  const wantsSystem = audioModeWantsChannel(settings.audioMode, "system");

  const captureState: CaptureState = {
    mic: computeCaptureChannelState({
      supported: true,
      permission: permissionStatus?.microphone ?? "not-determined",
      requested: isRunning && wantsMic,
      acquired: micAcquired,
    }),
    system: computeCaptureChannelState({
      supported: systemAudioStrategy !== "unavailable",
      permission: permissionStatus?.screen ?? "not-determined",
      requested: isRunning && wantsSystem,
      acquired: systemAcquired,
    }),
  };

  return { captureState, micLevel, systemLevel, isRunning, isStarting, errors, start, stop };
}
