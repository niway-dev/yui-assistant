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

/** Every audio input the OS lists right now, with its name (empty before microphone permission). */
export async function listAudioInputs(): Promise<Array<{ deviceId: string; label: string }>> {
  const devices = (await navigator.mediaDevices?.enumerateDevices?.()) ?? [];
  return devices
    .filter(
      (d) => d.kind === "audioinput" && d.deviceId !== "default" && d.deviceId !== "communications",
    )
    .map((d) => ({ deviceId: d.deviceId, label: d.label }));
}

/** The ids of every audio input the OS lists right now. */
export async function listAudioInputIds(): Promise<string[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === "audioinput").map((d) => d.deviceId);
}

/** Subscribes to device additions, removals and default changes. Returns the unsubscribe. */
export function onAudioDeviceChange(listener: () => void): () => void {
  const devices = navigator.mediaDevices;
  if (!devices?.addEventListener) return () => {};
  devices.addEventListener("devicechange", listener);
  return () => devices.removeEventListener("devicechange", listener);
}
