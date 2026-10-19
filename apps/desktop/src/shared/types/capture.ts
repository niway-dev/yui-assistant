/**
 * Permissions, audio capture preferences and capture status —
 * `docs/execution-plan.md` Phase 4, `09-reimplementation-reference.md` §2.
 *
 * No camera kind: this product has no video/camera feature anywhere in the
 * spec (unlike Kaipu's own `PermissionKind`, which includes `camera` for its
 * recording product) — see `docs/adr/0005-kaipu-reuse-approval.md` and this
 * phase's own scoping in the Phase 4 entry: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status
 */
export const PERMISSION_KINDS = ["microphone", "screen"] as const;
export type PermissionKind = (typeof PERMISSION_KINDS)[number];

export function isPermissionKind(value: unknown): value is PermissionKind {
  return typeof value === "string" && (PERMISSION_KINDS as readonly string[]).includes(value);
}

/**
 * Four states, not a boolean (Kaipu's own `PermissionStatus` is
 * `Record<PermissionKind, boolean>`) — this product's honest-status
 * requirement needs more than "granted or not": the spec's own settings
 * table names four UI states (Available/denied/unavailable/active) for each
 * channel, and collapsing "the OS asked and the user said no" into the same
 * `false` as "this platform never gates this kind at all" would blur exactly
 * the distinction the onboarding flow exists to show honestly.
 *
 * - `granted` — the OS confirms access, OR this platform does not gate the
 *   kind at all (nothing blocks capture either way — see `resolvePermissionState`).
 * - `denied` — the OS confirms access was refused.
 * - `not-determined` — macOS only: the user has never been asked. This is
 *   the one state where a native prompt can still appear (Electron's own
 *   `askForMediaAccess`/`desktopCapturer` nudge — see `src/main/permissions/`).
 * - `unavailable` — reserved for a kind this build genuinely cannot request
 *   at all (not currently produced by `permission-status.ts`; kept so the
 *   type has the same shape as `CaptureChannelState` below, which does use
 *   it for real, and so a future platform-specific gap has somewhere honest
 *   to report into without a breaking change).
 */
export const PERMISSION_STATES = ["granted", "denied", "not-determined", "unavailable"] as const;
export type PermissionState = (typeof PERMISSION_STATES)[number];

export type PermissionStatus = Record<PermissionKind, PermissionState>;

/** Audio channels this product captures — labelled by physical source (D6: `them`/`me` come from the channel, never diarisation). */
export const CAPTURE_CHANNELS = ["mic", "system"] as const;
export type CaptureChannel = (typeof CAPTURE_CHANNELS)[number];

/**
 * The state of one capture channel, computed the same way on every platform
 * (`docs/execution-plan.md` Phase 4: "this was inconsistent in the old
 * implementation and is a known defect to fix, not reproduce").
 *
 * - `unavailable` — this platform/build has no implementation path for the
 *   channel at all (e.g. system audio on Linux — see `system-audio-strategy.ts`).
 *   Never becomes `active`, regardless of preference or permission.
 * - `denied` — the OS permission this channel needs was refused. Never
 *   becomes `active` either: "a denied microphone must not make the UI
 *   claim that it is recording the microphone" (`09` §2), extended here to
 *   every channel.
 * - `available` — nothing is blocking the channel, but it is not currently
 *   being captured (not selected by the audio-mode preference, or capture
 *   simply hasn't started). Renders distinctly from `active` in the meter —
 *   see `src/renderer/src/features/capture/meter.tsx`.
 * - `active` — a real, live `MediaStream` track for this channel exists
 *   right now. The only state the two meters draw a moving bar for.
 */
export const CAPTURE_CHANNEL_STATES = ["unavailable", "denied", "available", "active"] as const;
export type CaptureChannelState = (typeof CAPTURE_CHANNEL_STATES)[number];

export interface CaptureState {
  mic: CaptureChannelState;
  system: CaptureChannelState;
}

/** `09-reimplementation-reference.md` §2: "audioMode is persisted as speaker_only, mic_only, or both." Renamed to plain English, camelCase to match this codebase's own convention (`ThemePreference`, `ShortcutAction`). */
export const AUDIO_MODES = ["system", "microphone", "both"] as const;
export type AudioMode = (typeof AUDIO_MODES)[number];

/**
 * Chromium lists the system default and the communications device a second
 * time under these ids. They follow whatever the OS default is *now*, so a
 * capture pinned to one would silently move with it — exactly what the owner
 * ruled out (2026-10-13).
 */
const ALIAS_DEVICE_IDS = new Set(["default", "communications", ""]);

export function isAliasDeviceId(deviceId: string | null | undefined): boolean {
  return deviceId === null || deviceId === undefined || ALIAS_DEVICE_IDS.has(deviceId);
}

export function isAudioMode(value: unknown): value is AudioMode {
  return typeof value === "string" && (AUDIO_MODES as readonly string[]).includes(value);
}

/** Whether the audio-mode preference wants this channel captured at all — pure, so `computeCaptureChannelState` never has to special-case each mode by name. */
export function audioModeWantsChannel(mode: AudioMode, channel: CaptureChannel): boolean {
  if (mode === "both") return true;
  if (mode === "system") return channel === "system";
  return channel === "mic";
}

/**
 * Which real, documented Electron capability this platform has for
 * system/call audio — resolved once in the main process (the renderer has no
 * `process.platform`, mirroring `resolveDefaultShortcuts`'s own reasoning)
 * and exposed as data so the renderer picks its acquisition code path
 * without reading the platform itself. See `src/main/capture/system-audio-strategy.ts`
 * for exactly what each value means and the Electron-docs evidence behind it.
 */
export const SYSTEM_AUDIO_STRATEGIES = [
  "desktop-capturer-legacy",
  "display-media-loopback",
  "unavailable",
] as const;
export type SystemAudioStrategy = (typeof SYSTEM_AUDIO_STRATEGIES)[number];

/** One physical display, for the "capture display" preference picker (`09` §3). `id` is `String(Display.id)` — matched against `desktopCapturer`'s `display_id` (itself a string) at the moment capture actually starts, never compared as a number. See `src/main/capture/displays.ts`. */
export interface CaptureDisplayOption {
  id: string;
  label: string;
  isPrimary: boolean;
  width: number;
  height: number;
  /** The platform's own name for the display (e.g. "Built-in Retina Display"); the rail and its menu show this, not `label`. */
  name: string;
  /** Physical pixels per logical pixel: with `width`/`height` it gives the resolution class. */
  scaleFactor: number;
  /** The laptop's own panel. */
  internal: boolean;
}
