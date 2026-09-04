/**
 * Microphone acquisition — a browser/Web API, not a main-process capability:
 * Electron's renderer is a Chromium context, and `getUserMedia` only exists
 * there (`docs/execution-plan.md` Phase 4). The OS permission prompt/gate is
 * still checked and requested through the main process
 * (`src/main/permissions/`) — this function only ever runs *after* that, and
 * lets `getUserMedia`'s own rejection (a real `DOMException`, e.g.
 * `NotAllowedError`/`NotFoundError`) surface to the caller rather than
 * swallowing it.
 */
export async function acquireMicStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
}
