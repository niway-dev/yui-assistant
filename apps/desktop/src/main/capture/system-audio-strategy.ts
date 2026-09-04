import type { SystemAudioStrategy } from "@shared/types";

/**
 * Which real, currently-documented Electron 44.1.1 capability this platform
 * has for system/call audio — verified directly against Electron's own docs
 * (`electronjs.org`, pinned to the `v44.1.1` tag), never assumed and never
 * modelled on `cheating-daddy-cris`'s bundled `SystemAudioDump` binary (out
 * of bounds per ADR-0002 rule 5). See `docs/progress.md`'s Phase 4 entry for
 * the full evidence; the short version:
 *
 * - **macOS (`desktop-capturer-legacy`)**: `desktopCapturer.getSources()` +
 *   the legacy `navigator.mediaDevices.getUserMedia({ audio: { mandatory: {
 *   chromeMediaSource: 'desktop' } }, video: { mandatory: { chromeMediaSource:
 *   'desktop', chromeMediaSourceId } } })` constraint form genuinely captures
 *   system audio on macOS 13+, via Apple's CoreAudio Tap API — Chromium made
 *   that the *default* desktop-audio path as of Electron `v39.0.0-beta.4`
 *   (`docs/api/desktop-capturer.md`, "macOS versions 14.2 or higher" /
 *   "macOS versions 12.7.6 or lower" sections). This is materially different
 *   from the old app's era: no bundled native binary is needed any more.
 *   Requires the `NSAudioCaptureUsageDescription` Info.plist key on macOS
 *   14.2+ (silently produces a dead/silent audio track without it — no error
 *   is thrown), and the OS's own Screen Recording permission.
 * - **Windows (`display-media-loopback`)**: `session.setDisplayMediaRequestHandler`'s
 *   callback accepts `audio: 'loopback'` — per the *exact same pinned docs*
 *   (`docs/api/session.md`), this string is "currently only supported on
 *   Windows." Not the macOS path at all; a different renderer-side API
 *   (`getDisplayMedia`, not the legacy `chromeMediaSource` constraints).
 * - **Everything else (`unavailable`)**: Electron's own docs, at this exact
 *   pin, document no system-audio capture path for Linux. Reported honestly
 *   as unavailable rather than guessed at or silently left "available" —
 *   the same "an unimplementable channel must not claim to be recording"
 *   principle `docs/execution-plan.md` Phase 4 states explicitly, matching
 *   how Phase 2 recorded macOS-only guarantees for `setHiddenInMissionControl`/
 *   `setSkipTaskbar` rather than assuming Linux parity.
 *
 * Takes `platform` as a parameter rather than reading `process.platform`
 * itself — the renderer has no `process` at all (sandboxed), so this must be
 * resolved in the main process and handed across as data, mirroring
 * `resolveDefaultShortcuts`'s own reasoning exactly.
 */
export function resolveSystemAudioStrategy(platform: NodeJS.Platform): SystemAudioStrategy {
  if (platform === "darwin") return "desktop-capturer-legacy";
  if (platform === "win32") return "display-media-loopback";
  return "unavailable";
}
