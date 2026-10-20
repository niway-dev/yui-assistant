import type { SystemAudioStrategy } from "@shared/types";

/**
 * Which real, currently-documented Electron 44.1.1 capability this platform
 * has for system/call audio — verified directly against Electron's own docs
 * (`electronjs.org`, pinned to the `v44.1.1` tag), never assumed and never
 * modelled on `cheating-daddy-cris`'s bundled `SystemAudioDump` binary (out
 * of bounds per ADR-0002 rule 5). See the Phase 4 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status) and
 * its 2026-09-04 addendum (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#addendum-permissions-audit-2026-09-04--the-third-macos-permission-dev-mode-tcc-attribution-and-what-changed) for the full evidence; the short version:
 *
 * - **macOS (`desktop-capturer-legacy`)**: `desktopCapturer.getSources()` +
 *   the legacy `navigator.mediaDevices.getUserMedia({ audio: { mandatory: {
 *   chromeMediaSource: 'desktop' } }, video: { mandatory: { chromeMediaSource:
 *   'desktop', chromeMediaSourceId } } })` constraint form genuinely captures
 *   system audio on macOS 13+. No bundled native binary is needed any more.
 *   Which *backend* answers that form is a process-wide Chromium feature fixed
 *   at startup — see `resolveDisabledChromiumFeatures` below for why this app
 *   picks ScreenCaptureKit over Electron's CoreAudio Tap default.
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

/**
 * Chromium features this app turns off, per platform — decided as data (like
 * `platformOverlayActions`) so the decision is unit-tested on its own and
 * `src/main/index.ts` only has to apply it.
 *
 * macOS: `MacCatapLoopbackAudioForScreenShare` is disabled (ADR-0011). Since
 * Electron `v39.0.0-beta.4` the loopback behind the legacy constraint form
 * defaults to Apple's CoreAudio Tap API, which is gated by a **third** macOS
 * permission (System Audio Recording) that Electron 44.1.1 can neither check
 * (`systemPreferences.getMediaAccessStatus` accepts only `microphone`/`camera`/
 * `screen`) nor request — and which, when Electron runs from a terminal or
 * IDE, macOS attributes to that parent program (Electron's own docs: "that
 * parent program must contain the Info.plist key"). The result on this very
 * machine: both checkable permissions read `granted` while the real capture
 * failed with `NotAllowedError: Permission denied by system`, with no prompt
 * anyone could accept. Disabling the feature keeps Electron's documented
 * older path — ScreenCaptureKit's "Screen & System Audio Recording" — which
 * is gated by the Screen Recording permission this app already checks,
 * requests and shows. Verified by a separate-process probe on macOS 26.5.1 /
 * Electron 44.1.1: same identity, same grants — CoreAudio Tap → refused;
 * feature disabled → live `System Audio` loopback track, RMS 0.20 with speech
 * playing (Phase 4 addendum 2026-09-04: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#addendum-permissions-audit-2026-09-04--the-third-macos-permission-dev-mode-tcc-attribution-and-what-changed).
 */
export function resolveDisabledChromiumFeatures(platform: NodeJS.Platform): readonly string[] {
  if (platform === "darwin") return ["MacCatapLoopbackAudioForScreenShare"];
  return [];
}

/**
 * The value to hand `app.commandLine.appendSwitch("disable-features", …)` —
 * `appendSwitch` *replaces* an existing value for the same switch, so an
 * already-present list (from Electron itself or a developer's own flags) is
 * merged into, never clobbered. `null` means "append nothing at all", so a
 * platform with nothing to disable leaves the command line untouched.
 */
export function mergeDisableFeaturesSwitch(
  existing: string | undefined,
  features: readonly string[],
): string | null {
  if (features.length === 0) return null;
  const present = (existing ?? "").split(",").filter((feature) => feature.length > 0);
  const merged = [...present, ...features.filter((feature) => !present.includes(feature))];
  return merged.join(",");
}
