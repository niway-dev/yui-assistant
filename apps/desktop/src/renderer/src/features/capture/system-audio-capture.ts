import type { SystemAudioStrategy } from "@shared/types";

/**
 * Discards every video track on a stream, keeping only audio. Both real
 * acquisition paths below request a (minimal) video track alongside audio —
 * neither Chromium constraint form reliably grants desktop *audio* alone —
 * but this product never uses desktop video, so the track is stopped and
 * removed immediately rather than ever reaching a `<video>` element or being
 * held open.
 */
function discardVideoTracks(stream: MediaStream): MediaStream {
  for (const track of stream.getVideoTracks()) {
    track.stop();
    stream.removeTrack(track);
  }
  return stream;
}

/**
 * macOS's real path (`system-audio-strategy.ts`'s `"desktop-capturer-legacy"`):
 * the legacy, non-standard `chromeMediaSource` constraint form. Not
 * expressible in the standard `MediaTrackConstraints` type (hence the cast)
 * — this is Chromium's own long-standing desktop-capture extension to
 * `getUserMedia`, still the way to reach a specific `desktopCapturer` source
 * id. On macOS 13+, with the Screen Recording permission granted, this
 * captures *real* system audio through ScreenCaptureKit — the main process
 * opts out of Electron 44's default CoreAudio Tap backend precisely so this
 * stays gated by the one permission the app can check (ADR-0011; see
 * `system-audio-strategy.ts` for the evidence). No native binary, and
 * nothing modelled on `cheating-daddy-cris`'s `SystemAudioDump` (out of
 * bounds per ADR-0002).
 */
async function acquireViaDesktopCapturerLegacy(sourceId: string): Promise<MediaStream> {
  const constraints = {
    audio: {
      mandatory: {
        chromeMediaSource: "desktop",
      },
    },
    video: {
      mandatory: {
        chromeMediaSource: "desktop",
        chromeMediaSourceId: sourceId,
        maxWidth: 2,
        maxHeight: 2,
        maxFrameRate: 1,
      },
    },
    // Non-standard Chromium constraint shape — TypeScript's own
    // `MediaStreamConstraints` has no room for `mandatory`.
  } as unknown as MediaStreamConstraints;

  return discardVideoTracks(await navigator.mediaDevices.getUserMedia(constraints));
}

/**
 * Windows's real path (`"display-media-loopback"`): the *standard*
 * `getDisplayMedia`, relying on the main process's
 * `session.setDisplayMediaRequestHandler` (`src/main/capture/display-media-handler.ts`)
 * to resolve `audio: 'loopback'` for us — the exact string Electron
 * `v44.1.1`'s own pinned `docs/api/session.md` documents as
 * "currently only supported on Windows." Never attempted on any other
 * platform.
 */
async function acquireViaDisplayMediaLoopback(): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
  return discardVideoTracks(stream);
}

/**
 * Dispatches to the platform's real, documented acquisition path. `strategy`
 * is resolved once in the main process and handed across as data
 * (`system-audio-strategy.ts`) — this function never reads `process.platform`
 * itself, since the renderer has no `process` at all.
 */
export async function acquireSystemAudioStream(
  strategy: SystemAudioStrategy,
  sourceId: string | null,
): Promise<MediaStream> {
  if (strategy === "desktop-capturer-legacy") {
    if (!sourceId) throw new Error("No desktopCapturer screen source available for this display");
    return acquireViaDesktopCapturerLegacy(sourceId);
  }
  if (strategy === "display-media-loopback") {
    return acquireViaDisplayMediaLoopback();
  }
  throw new Error("System/call audio capture has no implementation on this platform");
}
