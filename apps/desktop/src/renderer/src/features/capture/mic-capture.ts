import { isAliasDeviceId } from "@shared/types";

/**
 * Microphone acquisition — a browser/Web API, not a main-process capability:
 * Electron's renderer is a Chromium context, and `getUserMedia` only exists
 * there (`docs/execution-plan.md` Phase 4). The OS permission prompt/gate is
 * still checked and requested through the main process
 * (`src/main/permissions/`) — this function only ever runs *after* that, and
 * lets `getUserMedia`'s own rejection (a real `DOMException`, e.g.
 * `NotAllowedError`/`NotFoundError`) surface to the caller rather than
 * swallowing it.
 *
 * `deviceId` pins the device: once a session has a microphone, capture stays
 * on it rather than following the system default (owner decision,
 * 2026-10-13) — `exact`, so a device that is gone fails instead of silently
 * falling back to another one. `null` takes the default, as before.
 */
export async function acquireMicStream(deviceId: string | null = null): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: deviceId ? { deviceId: { exact: deviceId } } : true,
    video: false,
  });
}

/** One concrete audio input: never Chromium's `default`/`communications` alias. */
export interface AudioInput {
  deviceId: string;
  label: string;
  /** Shared by the inputs and outputs of one physical device. */
  groupId: string;
}

export { isAliasDeviceId };

/**
 * Every concrete audio input the OS lists right now, with its name (empty
 * before microphone permission). The picker and the engine's device-presence
 * check both read this one list, so "listed" means the same thing to both.
 */
export async function listAudioInputs(): Promise<AudioInput[]> {
  const devices = (await navigator.mediaDevices?.enumerateDevices?.()) ?? [];
  return devices
    .filter((d) => d.kind === "audioinput" && !isAliasDeviceId(d.deviceId))
    .map((d) => ({ deviceId: d.deviceId, label: d.label, groupId: d.groupId }));
}

/**
 * The saved default microphone, if it is plugged in right now. `exact`
 * acquisition fails for a device that is gone, which would stop a call from
 * starting over a headset left at home — so a missing one means "take the
 * system default", as if nothing were saved.
 */
export function usableSavedMicrophone(
  savedDeviceId: string | null,
  inputs: readonly AudioInput[],
): string | null {
  if (savedDeviceId === null || isAliasDeviceId(savedDeviceId)) return null;
  return inputs.some((input) => input.deviceId === savedDeviceId) ? savedDeviceId : null;
}

const ALIAS_LABEL_PREFIX = /^(default|communications)\s*-\s*/i;

/**
 * The concrete input behind a track that reports an alias as its device:
 * the one input sharing its `groupId`, else the one whose label matches the
 * track's (minus Chromium's "Default - " prefix). `null` when neither singles
 * one out — the caller pins nothing rather than the alias.
 */
export function resolveConcreteInput(
  track: { groupId?: string | null; label?: string | null },
  inputs: readonly AudioInput[],
): string | null {
  if (track.groupId) {
    const byGroup = inputs.filter((input) => input.groupId === track.groupId);
    if (byGroup.length === 1) return byGroup[0]!.deviceId;
  }
  const label = (track.label ?? "").replace(ALIAS_LABEL_PREFIX, "").trim();
  if (label) {
    const byLabel = inputs.filter((input) => input.label.trim() === label);
    if (byLabel.length === 1) return byLabel[0]!.deviceId;
  }
  return null;
}

/** Subscribes to device additions, removals and default changes. Returns the unsubscribe. */
export function onAudioDeviceChange(listener: () => void): () => void {
  const devices = navigator.mediaDevices;
  if (!devices?.addEventListener) return () => {};
  devices.addEventListener("devicechange", listener);
  return () => devices.removeEventListener("devicechange", listener);
}
