import { desktopCapturer, session } from "electron";
import { matchScreenSource } from "./display-sources";

/**
 * Windows-only real system-audio path (`system-audio-strategy.ts`'s
 * `"display-media-loopback"`): registers `session.setDisplayMediaRequestHandler`
 * so the renderer's *standard* `navigator.mediaDevices.getDisplayMedia({audio:true, video:true})`
 * call resolves to real loopback system audio. Per Electron `v44.1.1`'s own
 * pinned docs (`docs/api/session.md`), the `audio: 'loopback'` string
 * "currently only supported on Windows" — this is why macOS uses a
 * completely different renderer-side API (the legacy `chromeMediaSource`
 * constraints — `src/renderer/src/features/capture/system-audio.ts`) instead
 * of this handler. Never registered on macOS or any other platform; see
 * `bootstrap()`'s own platform check in `src/main/index.ts`.
 *
 * Passes the *real* `DesktopCapturerSource` object to `callback`, exactly as
 * Electron's own `desktop-capturer.md` example does (`callback({ video:
 * sources[0], audio: 'loopback' })`) — not a reconstructed subset — since
 * that is the one thing this file's implementation is not independently
 * verifiable against in this environment (no Windows hardware; recorded
 * since Phase 0) and matching the documented shape exactly minimises risk.
 */
export function registerDisplayMediaHandler(getPreferredDisplayId: () => string | null): void {
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    void desktopCapturer.getSources({ types: ["screen"] }).then((sources) => {
      const match = matchScreenSource(sources, getPreferredDisplayId());
      const source = sources.find((candidate) => candidate.id === match?.id);
      if (!source) {
        callback({});
        return;
      }
      callback({ video: source, audio: "loopback" });
    });
  });
}
